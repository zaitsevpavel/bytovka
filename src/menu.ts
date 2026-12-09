import {
  availableRecipes,
  invalidateBatch,
  meals,
  monday,
  newSlot,
  plus,
  recipeMeals,
  removeSlots,
  replaceBatch,
  type Home,
  type Recipe,
  type Slot,
} from './domain.ts'

export function menuDays(slots: Slot[], week: string, today: string) {
  return Array.from({ length: 7 }, (_, index) => {
    const date = plus(week, index)
    const entries = slots
      .filter(
        (s) =>
          s.date === date &&
          (date >= today || (s.mode === 'Готовить' && !s.cooked)),
      )
      .sort((a, b) => meals.indexOf(a.meal) - meals.indexOf(b.meal))
    return { date, entries }
  }).filter((day) => day.date >= today || day.entries.length)
}

export function overdueBatch(slots: Slot[], serving: Slot, today: string) {
  if (serving.mode === 'Готовить' || serving.served || serving.date < today)
    return
  return slots.find(
    (s) =>
      s.batch === serving.batch &&
      s.mode === 'Готовить' &&
      !s.cooked &&
      s.date < today,
  )
}

export function relatedServings(h: Home, slot: Slot) {
  return slot.mode === 'Готовить'
    ? h.slots
        .filter((s) => s.id !== slot.id && s.batch === slot.batch)
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) ||
            meals.indexOf(a.meal) - meals.indexOf(b.meal),
        )
    : []
}

export function replacementOptions(h: Home, slot: Slot) {
  const others = relatedServings(h, slot)
  const week = monday(slot.date)
  const included = new Set(h.weekIncludedRecipes?.[week] ?? [])
  const linkedWeeks = new Set(others.map((s) => monday(s.date)))
  linkedWeeks.delete(week)
  const allowedInLinkedWeeks = [...linkedWeeks].map(
    (start) => new Set(availableRecipes(h, start).map((r) => r.id)),
  )
  const requiresBatch =
    slot.mode === 'Готовить' &&
    (others.length > 0 || !!slot.frozenYield || !!slot.prepYield)
  const recipes = availableRecipes(h, week).filter(
    (r) =>
      r.id !== slot.recipe.id &&
      (!requiresBatch || !r.fresh) &&
      allowedInLinkedWeeks.every((ids) => ids.has(r.id)),
  )
  const rank = (r: Recipe) =>
    (recipeMeals(r).includes(slot.meal) ? 0 : 2) + (included.has(r.id) ? 0 : 1)
  return recipes.sort((a, b) => rank(a) - rank(b))
}

export function replaceMeal(
  h: Home,
  slot: Slot,
  recipe: Recipe,
  today: string,
) {
  const current = h.slots.find((s) => s.id === slot.id)
  if (
    !current ||
    (current.mode === 'Готовить' ? current.cooked : current.served) ||
    !replacementOptions(h, current).some((r) => r.id === recipe.id)
  )
    throw Error('Этот приём уже изменился. Откройте меню заново.')
  const replacement = newSlot(
    current.date,
    current.meal,
    recipe,
    current.servings,
    current.cook,
  )
  if (current.mode === 'Готовить') {
    replacement.yield = recipe.fresh ? current.servings : current.yield
    replacement.sizeToMenu = current.sizeToMenu
    replaceBatch(h, current, replacement, today)
  } else {
    invalidateBatch(h, current, today)
    removeSlots(h, new Set([current.id]), replacement, today)
    replacement.id = current.id
    h.slots.push(replacement)
    invalidateBatch(h, replacement, today)
  }
}
