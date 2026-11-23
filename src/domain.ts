export const meals = ['Завтрак', 'Обед', 'Ужин', 'Перекус'] as const
export type Meal = (typeof meals)[number]
export type Ingredient = { name: string; qty: number; unit: string }
export type Recipe = {
  id: string
  title: string
  servings: number
  items: Ingredient[]
  steps: string
  source?: string
  meals?: Meal[]
}
export type Task = {
  id: string
  title: string
  owner: string
  weight: number
  repeat: 'once' | 'daily' | 'weekly' | 'biweekly' | 'monthly'
  priority: 'Обязательно' | 'Важно' | 'По возможности'
  date: string
  time: string
  soft: string
  assigned: string
  assignedManually?: boolean
  skip: number
  done: boolean
  preferred?: string[]
  capable?: string[]
  pinned?: boolean
  notes?: string
  importKey?: string
}
export type Slot = {
  id: string
  date: string
  meal: Meal
  recipe: Recipe
  servings: number
  batch: string
  yield: number
  cook: string
  mode: 'Готовить' | 'Разогреть' | 'Из морозилки'
  cooked: boolean
}
export type Work = { task: string; who: string; weight: number; when: string }
export type Extra = Ingredient & { id: string; checked: boolean }
export type Product = {
  id: string
  name: string
  price: number | null
  packs: number
  store: string
  weighted?: boolean
}
export type Home = {
  weightBias?: number
  store?: string
  products?: Record<string, Product>
  tasks: Task[]
  recipes: Recipe[]
  slots: Slot[]
  stock: Ingredient[]
  extra: Extra[]
  work: Work[]
  approved: string[]
  hidden: string[]
  tz: string
  quietStart: number
  quietEnd: number
  cartTransferred?: string
  cartConfirmed?: string
}
export const id = () => crypto.randomUUID()
const sample = (
  slug: string,
  title: string,
  servings: number,
  items: Ingredient[],
  steps: string,
): Recipe => ({
  id: slug,
  title,
  servings,
  items,
  steps,
  meals: slug === 'eggs' ? ['Завтрак'] : ['Обед', 'Ужин'],
})
export const basicRecipes = [
  sample(
    'eggs',
    'Яичница с зеленью',
    2,
    [
      { name: 'Яйца', qty: 4, unit: 'шт' },
      { name: 'Хлеб', qty: 2, unit: 'шт' },
    ],
    'Подсушить хлеб. Пожарить яйца, добавить зелень по вкусу.',
  ),
  sample(
    'rice',
    'Курица с рисом',
    4,
    [
      { name: 'Курица', qty: 600, unit: 'г' },
      { name: 'Рис', qty: 300, unit: 'г' },
    ],
    'Сварить рис. Нарезать курицу, обжарить и довести до готовности. Разложить по порциям.',
  ),
  sample(
    'buckwheat',
    'Гречка с грибами',
    4,
    [
      { name: 'Гречка', qty: 280, unit: 'г' },
      { name: 'Грибы', qty: 300, unit: 'г' },
    ],
    'Сварить гречку, обжарить грибы и смешать.',
  ),
  sample(
    'pasta',
    'Паста с томатами',
    2,
    [
      { name: 'Макароны', qty: 200, unit: 'г' },
      { name: 'Томаты', qty: 300, unit: 'г' },
    ],
    'Сварить пасту. Потушить томаты и соединить с пастой.',
  ),
]
export function initial(
  tz = Intl.DateTimeFormat().resolvedOptions().timeZone,
): Home {
  return {
    tasks: [],
    recipes: structuredClone(basicRecipes),
    slots: [],
    stock: [],
    extra: [],
    work: [],
    approved: [],
    hidden: [],
    tz,
    quietStart: 8,
    quietEnd: 22,
  }
}
export function today(tz: string, at = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at)
  const value = (type: string) => parts.find((p) => p.type === type)!.value
  return [value('year'), value('month'), value('day')].join('-')
}
export function plus(date: string, days: number) {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
export function monday(date: string) {
  return plus(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7))
}
export function nextDate(t: Task) {
  if (t.repeat === 'monthly') {
    const d = new Date(t.date + 'T12:00:00Z')
    const n = d.getUTCDate()
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + 1)
    const last = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
    ).getUTCDate()
    d.setUTCDate(Math.min(n, last))
    return d.toISOString().slice(0, 10)
  }
  return plus(
    t.date,
    t.repeat === 'daily' ? 1 : t.repeat === 'biweekly' ? 14 : 7,
  )
}
export function chooseOwner(
  h: Home,
  people: string[],
  capable: string[],
  wants: string[],
  fixed: string,
) {
  const possible = people.filter((p) => capable.includes(p))
  if (possible.includes(fixed)) return fixed
  const willing = possible.filter((p) => wants.includes(p))
  const load = (p: string) =>
    h.tasks
      .filter((t) => !t.done && (t.assigned || t.owner) === p)
      .reduce((s, t) => s + t.weight * (h.weightBias ?? 1) + 1, 0) +
    h.work
      .filter((w) => w.who === p && w.when >= plus(today(h.tz), -7))
      .reduce((s, w) => s + w.weight * (h.weightBias ?? 1) + 1, 0)
  return (
    (willing.length ? willing : possible).sort(
      (a, b) => load(a) - load(b) || a.localeCompare(b),
    )[0] || ''
  )
}
export function finish(h: Home, taskId: string, who: string, day: string) {
  const task = h.tasks.find((t) => t.id === taskId)
  if (!task || task.done || h.work.some((w) => w.task === task.id)) return
  task.done = true
  h.work.push({ task: task.id, who, weight: task.weight, when: day })
  if (task.repeat === 'once') return
  let date = nextDate(task)
  while (date <= day) date = nextDate({ ...task, date })
  h.tasks.push({
    ...task,
    id: id(),
    owner: task.pinned
      ? task.owner
      : chooseOwner(
          h,
          task.capable || [task.owner],
          task.capable || [task.owner],
          task.preferred || [],
          '',
        ),
    date,
    assigned: '',
    done: false,
    skip: 0,
    soft: task.soft
      ? plus(
          date,
          Math.round(
            (Date.parse(task.soft) - Date.parse(task.date)) / 86400000,
          ),
        )
      : '',
  })
}
export function rollover(t: Task) {
  if (t.repeat === 'once') return
  const before = t.date
  t.date = nextDate(t)
  if (t.soft)
    t.soft = plus(
      t.soft,
      Math.round((Date.parse(t.date) - Date.parse(before)) / 86400000),
    )
  t.skip++
  t.assigned = ''
}
export const key = (i: Pick<Ingredient, 'name' | 'unit'>) =>
  i.name.toLocaleLowerCase('ru').trim() + '|' + i.unit.trim().toLowerCase()
export function ingredients(text: string): Ingredient[] {
  return text
    .trim()
    .split(/\n+/)
    .filter((s) => s.trim())
    .map((line) => {
      const m = line.trim().match(/^(.+?)\s+([0-9]+(?:[.,][0-9]+)?)\s+(\S+)$/)
      if (!m || Number(m[2].replace(',', '.')) <= 0)
        throw Error('Каждая строка в формате «Рис 300 г»')
      let unit = m[3].toLowerCase().replace(/\.$/, '')
      let qty = Number(m[2].replace(',', '.'))
      if (unit === 'кг') {
        unit = 'г'
        qty *= 1000
      }
      if (unit === 'л') {
        unit = 'мл'
        qty *= 1000
      }
      return { name: m[1].trim(), qty, unit }
    })
}
export const displayQty = (q: number) =>
  new Intl.NumberFormat('ru', { maximumFractionDigits: 2 }).format(q)
export function addStock(h: Home, item: Ingredient) {
  const existing = h.stock.find((i) => key(i) === key(item))
  if (existing) existing.qty += item.qty
  else h.stock.push({ ...item })
}
export function invalidate(h: Home, date: string) {
  h.approved = h.approved.filter((w) => w !== monday(date))
  h.hidden = []
  h.cartTransferred = ''
  h.cartConfirmed = ''
}
export function shopping(h: Home, from: string, days: number) {
  const until = plus(from, days),
    start = monday(from),
    sum = new Map<string, Ingredient>(),
    batches = new Set<string>()
  for (const slot of h.slots.filter(
    (s) =>
      s.date >= from && s.date < until && h.approved.includes(monday(s.date)),
  )) {
    if (batches.has(slot.batch)) continue
    batches.add(slot.batch)
    const group = h.slots.filter((s) => s.batch === slot.batch)
    const cook = group.find((s) => s.mode === 'Готовить') || group[0]
    if (cook.cooked || cook.date < start) continue
    for (const i of cook.recipe.items) {
      const k = key(i)
      const prev = sum.get(k)
      sum.set(k, {
        ...i,
        qty: (prev?.qty || 0) + (i.qty * cook.yield) / cook.recipe.servings,
      })
    }
  }
  for (const i of h.stock) {
    const v = sum.get(key(i))
    if (v) v.qty -= i.qty
  }
  return [...sum.values()].filter((i) => i.qty > 0.0001)
}
export function newSlot(
  date: string,
  meal: Meal,
  recipe: Recipe,
  people: number,
  person: string,
): Slot {
  return {
    id: id(),
    date,
    meal,
    recipe: structuredClone(recipe),
    servings: people,
    batch: id(),
    yield: people,
    cook: person,
    mode: 'Готовить',
    cooked: false,
  }
}
export function recipeMeals(recipe: Recipe): Meal[] {
  return recipe.meals ?? (recipe.id === 'eggs' ? ['Завтрак'] : ['Обед', 'Ужин'])
}
export function suggestMenu(
  home: Home,
  week: string,
  firstDay: string,
  selected: Meal[],
  people: string[],
  portions: number,
) {
  const created = new Set<string>()
  const turns = new Map<Meal, number>()
  let added = 0
  let cookTurn = 0
  for (let i = 0; i < 7; i++) {
    const date = plus(week, i)
    if (date < firstDay) continue
    for (const meal of meals) {
      if (
        !selected.includes(meal) ||
        home.slots.some((s) => s.date === date && s.meal === meal)
      )
        continue
      const reuse =
        (meal === 'Обед' || meal === 'Ужин') &&
        home.slots.find((s) => {
          if (
            s.mode !== 'Готовить' ||
            !recipeMeals(s.recipe).includes(meal) ||
            (s.meal !== 'Обед' && s.meal !== 'Ужин') ||
            s.date < plus(date, -1) ||
            s.date > date ||
            (s.date === date && meals.indexOf(s.meal) >= meals.indexOf(meal))
          )
            return false
          const used = home.slots
            .filter((p) => p.batch === s.batch)
            .reduce((n, p) => n + p.servings, 0)
          return (
            s.yield - used >= portions ||
            (created.has(s.batch) && used === s.servings)
          )
        })
      if (reuse) {
        const used = home.slots
          .filter((s) => s.batch === reuse.batch)
          .reduce((n, s) => n + s.servings, 0)
        reuse.yield = Math.max(reuse.yield, used + portions)
        home.slots.push({
          ...reuse,
          id: id(),
          meal,
          date,
          servings: portions,
          mode: 'Разогреть',
        })
      } else {
        const recipes = home.recipes.filter((r) =>
          recipeMeals(r).includes(meal),
        )
        if (!recipes.length) continue
        const n = turns.get(meal) ?? 0
        const slot = newSlot(
          date,
          meal,
          recipes[n % recipes.length],
          portions,
          people[cookTurn % people.length] || '',
        )
        turns.set(meal, n + 1)
        cookTurn++
        home.slots.push(slot)
        created.add(slot.batch)
      }
      added++
    }
  }
  if (added) invalidate(home, week)
  return added
}
export function cookBatch(
  h: Home,
  slot: Slot,
  person: string,
  day: string,
  other: string,
) {
  const root = h.slots.find(
    (s) => s.batch === slot.batch && s.mode === 'Готовить',
  )
  if (!root || root.cooked) return
  root.cooked = true
  for (const i of root.recipe.items) {
    const stock = h.stock.find((s) => key(s) === key(i))
    if (stock)
      stock.qty = Math.max(
        0,
        stock.qty - (i.qty * root.yield) / root.recipe.servings,
      )
  }
  h.tasks.push({
    id: id(),
    title: 'Убрать кухню после готовки',
    owner: other,
    weight: 1,
    repeat: 'once',
    priority: 'Обязательно',
    date: day,
    time: '22:00',
    soft: '',
    assigned: '',
    skip: 0,
    done: false,
  })
  root.cook = person
}
