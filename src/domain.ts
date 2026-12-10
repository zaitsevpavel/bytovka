import type { Delivery, PackageSize } from './purchase'
export const meals = [
  'Завтрак',
  'Обед',
  'Ужин',
  'Перекус',
  'Поздний ужин',
  'Напиток',
] as const
export type Meal = (typeof meals)[number]
export type Ingredient = {
  group?: string
  name: string
  qty: number
  unit: string
  optional?: boolean
  alternatives?: string[]
}
export type StockItem = Ingredient | { name: string; qty: null; unit: string }
export type Recipe = {
  description?: string
  image?: string
  ingredientNotes?: string
  id: string
  title: string
  servings: number
  items: Ingredient[]
  steps: string
  source?: string
  meals?: Meal[]
  frequency?: 'редко'
  fresh?: boolean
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
  series?: string
  nextCreated?: boolean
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
  mode: 'Готовить' | 'Разогреть' | 'Из морозилки' | 'Доготовить заготовку'
  cooked: boolean
  omitted?: string[]
  frozenYield?: number
  prepYield?: number
  prepStep?: string
  deductions?: Ingredient[]
  cleanupTask?: string
  plannedCook?: string
  actualItems?: Ingredient[]
  served?: boolean
  sizeToMenu?: boolean
}
export type Work = { task: string; who: string; weight: number; when: string }
export type Extra = Ingredient & { id: string; checked: boolean }
export type Product = {
  source?: 'auto' | 'manual' | 'ordered'
  id: string
  name: string
  price: number | null
  packs: number
  store: string
  weighted?: boolean
  autoPacks?: boolean
  packSize?: PackageSize
  query?: string
  alternatives?: string[]
}
export type Home = {
  deliveries?: Delivery[]
  cleanupAfterCooking?: boolean
  finishedStock?: (StockItem & { id: string })[]
  weightBias?: number
  store?: string
  products?: Record<string, Product>
  tasks: Task[]
  recipes: Recipe[]
  excludedRecipes?: string[]
  collectionImports?: Record<string, Recipe>
  collectionExisting?: string[]
  weekIncludedRecipes?: Record<string, string[]>
  weekExcludedRecipes?: Record<string, string[]>
  slots: Slot[]
  stock: StockItem[]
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
export function finish(
  h: Home,
  taskId: string,
  who: string,
  day: string,
  members?: string[],
) {
  const task = h.tasks.find((t) => t.id === taskId)
  if (!task || task.done || h.work.some((w) => w.task === task.id)) return
  task.done = true
  h.work.push({ task: task.id, who, weight: task.weight, when: day })
  if (task.repeat === 'once' || task.nextCreated) return
  task.series ??= task.id
  task.nextCreated = true
  let date = nextDate(task)
  while (date <= day) date = nextDate({ ...task, date })
  const people = members ?? task.capable ?? [task.owner]
  const solo = members?.length === 1
  h.tasks.push({
    ...task,
    nextCreated: false,
    id: id(),
    owner: solo
      ? members[0]
      : task.pinned
        ? task.owner
        : chooseOwner(
            h,
            people,
            task.capable ?? people,
            task.preferred || [],
            '',
          ),
    capable: solo ? undefined : task.capable,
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
export function reopenTask(h: Home, taskId: string) {
  const task = h.tasks.find((t) => t.id === taskId)
  if (!task?.done) return
  // Older recurring completions already scheduled their next occurrence without a series ID.
  if (!task.series && task.repeat !== 'once') task.repeat = 'once'
  task.done = false
  h.work = h.work.filter((w) => w.task !== taskId)
}

export function removeTask(h: Home, taskId: string, skipOnce = false) {
  const task = h.tasks.find((t) => t.id === taskId)
  if (!task || task.done) return
  if (skipOnce) {
    if (task.repeat === 'once') return
    if (task.nextCreated) h.tasks = h.tasks.filter((t) => t.id !== taskId)
    else rollover(task)
    return
  }
  h.tasks = h.tasks.filter(
    (t) =>
      t.done ||
      (t.id !== taskId &&
        (task.repeat === 'once' || !task.series || t.series !== task.series)),
  )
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
      const normalized = line
        .replace(/¼/g, '1/4')
        .replace(/½/g, '1/2')
        .replace(/¾/g, '3/4')
      const m = normalized
        .trim()
        .match(
          /^(.+?)\s+(\d+(?:[.,]\d+|\/\d+)?)\s+(ст\.?\s*л\.?|ч\.?\s*л\.?|\S+)$/i,
        )
      const [n, d = 1] = (m?.[2] ?? '').replace(',', '.').split('/').map(Number)
      let qty = n / d
      if (!m || !Number.isFinite(qty) || qty <= 0)
        throw Error('Каждая строка в формате «Рис 300 г»')
      let unit = m[3].toLowerCase().replace(/\.$/, '')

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
const stockName = (name: string) => name.trim().toLocaleLowerCase('ru')
export function compatibleStock(
  a: Pick<StockItem, 'name' | 'unit'>,
  b: Pick<StockItem, 'name' | 'unit'>,
) {
  return (
    stockName(a.name) === stockName(b.name) &&
    (!a.unit || !b.unit || key(a) === key(b))
  )
}
export function hasUnmeasuredStock(
  home: Home,
  item: Pick<Ingredient, 'name' | 'unit'>,
) {
  return home.stock.some(
    (row) => row.qty === null && compatibleStock(row, item),
  )
}
export function stockAmount(item: StockItem) {
  return item.qty === null
    ? 'Есть · количество не указано' + (item.unit ? ' (' + item.unit + ')' : '')
    : displayQty(item.qty) + ' ' + item.unit
}
export function addStock(h: Home, item: StockItem) {
  if (item.qty === null) {
    if (
      h.stock.some(
        (row) =>
          compatibleStock(row, item) &&
          (row.qty === null ? Boolean(row.unit) || !item.unit : row.qty > 0),
      )
    )
      return
    h.stock = h.stock.filter((row) => !compatibleStock(row, item))
    h.stock.push({ ...item })
    return
  }
  h.stock = h.stock.filter(
    (row) => row.qty !== null || !compatibleStock(row, item),
  )
  const existing = h.stock.find((row) => key(row) === key(item))
  if (existing && existing.qty !== null) existing.qty += item.qty
  else h.stock.push({ ...item })
}
export function confirmStock(h: Home, item: StockItem) {
  if (item.qty !== null)
    h.stock = h.stock.filter((row) => key(row) !== key(item))
  addStock(h, item)
}
export function invalidate(h: Home, date: string) {
  h.approved = h.approved.filter((w) => w !== monday(date))
  h.hidden = []
  h.cartTransferred = ''
  h.cartConfirmed = ''
}
export function availableRecipes(h: Home, week: string) {
  const excluded = new Set([
    ...(h.excludedRecipes ?? []).filter(
      (id) => !h.weekIncludedRecipes?.[monday(week)]?.includes(id),
    ),
    ...(h.weekExcludedRecipes?.[monday(week)] ?? []),
  ])
  return h.recipes.filter((r) => !excluded.has(r.id))
}

export function changeWeekRecipe(
  h: Home,
  week: string,
  recipeId: string,
  exclude: boolean,
  from: string,
) {
  const start = monday(week)
  const excluded = (h.weekExcludedRecipes?.[start] ?? []).filter(
    (id) => id !== recipeId,
  )
  if (exclude) {
    const removed = h.slots.filter(
      (s) =>
        s.recipe.id === recipeId &&
        s.date >= start &&
        s.date >= from &&
        s.date < plus(start, 7) &&
        !(s.mode === 'Готовить' ? s.cooked : s.served),
    )
    const ids = new Set(removed.map((s) => s.id))
    if (
      removed.some(
        (s) =>
          s.mode === 'Готовить' &&
          h.slots.some((p) => p.batch === s.batch && !ids.has(p.id)),
      )
    ) {
      throw Error(
        'Эта готовка нужна для другого дня за пределами выбранной недели. Сначала перенесите связанные порции.',
      )
    }
    for (const s of removed) invalidateBatch(h, s, from)
    removeSlots(h, ids, undefined, from)
    excluded.push(recipeId)
  }
  const included = (h.weekIncludedRecipes?.[start] ?? []).filter(
    (id) => id !== recipeId,
  )
  if (!exclude && h.excludedRecipes?.includes(recipeId)) included.push(recipeId)
  h.weekIncludedRecipes = { ...h.weekIncludedRecipes, [start]: included }
  h.weekExcludedRecipes = { ...h.weekExcludedRecipes, [start]: excluded }
}

export function weekDraftIds(h: Home, week: string, today: string) {
  const ids = new Set<string>()
  if (h.approved.includes(week)) return ids
  const end = plus(week, 7)
  const retainedBatches = new Set<string>()
  const approvedCooks = new Set(
    h.slots
      .filter(
        (s) =>
          s.mode === 'Готовить' &&
          !s.cooked &&
          h.approved.includes(monday(s.date)),
      )
      .map((s) => s.batch),
  )
  for (const s of h.slots) {
    const finished = s.mode === 'Готовить' ? s.cooked : s.served
    if (
      s.date >= week &&
      s.date >= today &&
      s.date < end &&
      !finished &&
      !approvedCooks.has(s.batch)
    ) {
      ids.add(s.id)
    } else {
      retainedBatches.add(s.batch)
    }
  }
  // Keep the cook when a serving outside the reset still needs its batch.
  for (const s of h.slots) {
    if (s.mode === 'Готовить' && retainedBatches.has(s.batch)) ids.delete(s.id)
  }
  return ids
}

export function resetWeekDraft(h: Home, week: string, today: string) {
  removeSlots(h, weekDraftIds(h, week, today), undefined, today)
}

export function removeSlots(
  h: Home,
  ids: Set<string>,
  replacement?: Slot,
  from?: string,
) {
  for (const root of h.slots.filter(
    (s) =>
      s.mode === 'Готовить' &&
      s.sizeToMenu &&
      !s.cooked &&
      !ids.has(s.id) &&
      (!from || s.date >= from),
  )) {
    const released = h.slots
      .filter(
        (s) =>
          s.batch === root.batch && s.mode === 'Разогреть' && ids.has(s.id),
      )
      .reduce((n, s) => n + s.servings, 0)
    const reused =
      replacement?.batch === root.batch && replacement.mode === 'Разогреть'
        ? replacement.servings
        : 0
    root.yield -= Math.max(0, released - reused)
  }
  h.slots = h.slots.filter((s) => !ids.has(s.id))
}

export function replaceBatch(
  h: Home,
  previous: Slot,
  slot: Slot,
  from?: string,
) {
  const others = h.slots.filter(
    (s) => s.batch === previous.batch && s.id !== previous.id,
  )
  if (previous.cooked || slot.mode !== 'Готовить')
    throw Error('Для смены партии сначала перенесите связанные порции.')
  if (
    others.some(
      (s) =>
        s.date < slot.date ||
        (s.date === slot.date &&
          meals.indexOf(s.meal) < meals.indexOf(slot.meal)),
    )
  )
    throw Error('Связанный приём пищи запланирован раньше новой даты готовки.')
  if (
    others.some(
      (s) => !availableRecipes(h, s.date).some((r) => r.id === slot.recipe.id),
    )
  )
    throw Error('Это блюдо исключено из одной из связанных недель.')
  const previousBalance = batchBalance(h.slots, previous)
  const needed =
    previousBalance.freshUsed -
    previous.servings +
    slot.servings +
    previousBalance.frozenTotal +
    previousBalance.prepTotal
  if (slot.yield < needed)
    throw Error(
      'Для всех связанных приёмов и заморозки нужно порций: ' + needed,
    )
  invalidateBatch(h, previous, from)
  slot.id = previous.id
  slot.batch = previous.batch
  slot.frozenYield = previousBalance.frozenTotal
  slot.prepYield = previousBalance.prepTotal
  slot.prepStep = previous.prepStep
  const keptItems = new Set(slot.recipe.items.map(key))
  const newItems = new Set(
    slot.recipe.items
      .filter((i) => !previous.recipe.items.some((p) => key(p) === key(i)))
      .map(key),
  )
  for (const other of others) {
    // Preserve the serving's own choices for ingredients shared by both recipes.
    other.omitted = [
      ...(other.omitted ?? []).filter((k) => keptItems.has(k)),
      ...(slot.omitted ?? []).filter((k) => newItems.has(k)),
    ]
    other.recipe = structuredClone(slot.recipe)
    other.yield = slot.yield
  }
  h.slots[h.slots.findIndex((s) => s.id === previous.id)] = slot
  invalidateBatch(h, slot, from)
}

export function invalidateBatch(h: Home, slot: Slot, from?: string) {
  const root = h.slots.find(
    (s) => s.batch === slot.batch && s.mode === 'Готовить',
  )
  if (root?.cooked) {
    invalidate(h, slot.date)
    return
  }
  for (const date of new Set(
    h.slots.filter((s) => s.batch === slot.batch).map((s) => s.date),
  ))
    if (!from || date >= monday(from)) invalidate(h, date)
  invalidate(h, slot.date)
}

export function batchBalance(slots: Slot[], root: Slot, exceptId?: string) {
  const group = slots.filter((s) => s.batch === root.batch && s.id !== exceptId)
  const frozenUsed = group
    .filter((s) => s.mode === 'Из морозилки')
    .reduce((n, s) => n + s.servings, 0)
  const prepUsed = group
    .filter((s) => s.mode === 'Доготовить заготовку')
    .reduce((n, s) => n + s.servings, 0)
  const prepTotal = root.prepYield ?? 0
  const freshUsed = group
    .filter((s) => s.mode === 'Готовить' || s.mode === 'Разогреть')
    .reduce((n, s) => n + s.servings, 0)
  // Older batches record only their scheduled frozen servings.
  const frozenTotal =
    root.frozenYield ??
    slots
      .filter((s) => s.batch === root.batch && s.mode === 'Из морозилки')
      .reduce((n, s) => n + s.servings, 0)
  return {
    fresh: root.yield - frozenTotal - prepTotal - freshUsed,
    frozen: frozenTotal - frozenUsed,
    prep: prepTotal - prepUsed,
    prepTotal,
    prepUsed,
    frozenTotal,
    frozenUsed,
    freshUsed,
  }
}

export function setFreezer(
  h: Home,
  root: Slot,
  ready: number,
  prep: number,
  step: string,
  from: string,
) {
  const b = batchBalance(h.slots, root)
  if (
    ![ready, prep].every(Number.isInteger) ||
    ready < b.frozenUsed ||
    prep < b.prepUsed ||
    ready + prep > root.yield - b.freshUsed
  )
    throw Error(
      'Для заморозки доступны только порции, ещё не занятые в другом приёме пищи.',
    )
  if (prep > 0 && !step.trim())
    throw Error('Укажите, как доготовить замороженную заготовку.')
  root.frozenYield = ready
  root.prepYield = prep
  root.prepStep = prep > 0 ? step.trim() : undefined
  for (const row of h.slots.filter(
    (s) =>
      s.batch === root.batch &&
      s.mode === 'Доготовить заготовку' &&
      s.date >= from &&
      !s.served,
  ))
    row.prepStep = root.prepStep
}

export function finishServing(h: Home, id: string) {
  const slot = h.slots.find((s) => s.id === id)
  if (!slot || slot.mode === 'Готовить' || slot.served) return
  if (
    !h.slots.some(
      (root) =>
        root.batch === slot.batch && root.mode === 'Готовить' && root.cooked,
    )
  )
    throw Error('Сначала отметьте готовку исходной партии.')
  slot.served = true
}

export function portionItems(slot: Slot) {
  return slot.recipe.items
    .filter((i) => !slot.omitted?.includes(key(i)))
    .map((i) => ({ ...i, qty: (i.qty * slot.servings) / slot.recipe.servings }))
}

export function batchItems(slots: Slot[], root: Slot) {
  if (root.cooked && root.actualItems) return root.actualItems
  const group = slots.filter((s) => s.batch === root.batch)
  const unallocated = Math.max(
    0,
    root.yield - group.reduce((n, s) => n + s.servings, 0),
  )
  return root.recipe.items
    .map((i) => {
      const included = (slot: Slot) => !slot.omitted?.includes(key(i))
      const servings = group.reduce(
        (n, slot) => n + (included(slot) ? slot.servings : 0),
        included(root) ? unallocated : 0,
      )
      return { ...i, qty: (i.qty * servings) / root.recipe.servings }
    })
    .filter((i) => i.qty > 0)
}
export function shopping(h: Home, from: string, days: number) {
  const until = plus(from, days)
  const sum = new Map<string, Ingredient>()
  for (const cook of h.slots.filter(
    (s) =>
      s.mode === 'Готовить' &&
      !s.cooked &&
      s.date >= from &&
      s.date < until &&
      h.approved.includes(monday(s.date)),
  )) {
    for (const i of batchItems(h.slots, cook)) {
      const k = key(i)
      const prev = sum.get(k)
      sum.set(k, {
        ...i,
        qty: (prev?.qty || 0) + i.qty,
      })
    }
  }
  for (const i of h.stock) {
    const v = sum.get(key(i))
    if (v && i.qty !== null) v.qty -= i.qty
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
    omitted: recipe.items.filter((i) => i.optional).map(key),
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
  batchDays = 3,
  adapt: (recipe: Recipe) => Recipe = (r) => r,
) {
  const created = new Set<string>()
  const eligible = availableRecipes(home, week)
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
      const recipes = eligible.filter((r) => recipeMeals(r).includes(meal))
      if (!recipes.length) continue
      const reuse =
        (meal === 'Обед' || meal === 'Ужин') &&
        home.slots.find((s) => {
          if (
            s.mode !== 'Готовить' ||
            s.meal !== meal ||
            s.recipe.fresh ||
            s.date >= date ||
            s.date < plus(date, 1 - batchDays) ||
            !recipes.some((r) => r.id === s.recipe.id)
          )
            return false
          // Cooked portions retain the ingredient choices of their original batch.
          if (
            JSON.stringify(adapt(s.recipe).items) !==
            JSON.stringify(s.recipe.items)
          )
            return false
          return (
            created.has(s.batch) ||
            batchBalance(home.slots, s).fresh >= portions
          )
        })
      if (!reuse && (meal === 'Обед' || meal === 'Ужин')) {
        const frozen = home.slots.find((s) => {
          if (
            s.mode !== 'Готовить' ||
            !s.cooked ||
            s.date > date ||
            !recipes.some((r) => r.id === s.recipe.id) ||
            JSON.stringify(adapt(s.recipe).items) !==
              JSON.stringify(s.recipe.items)
          )
            return false
          const b = batchBalance(home.slots, s)
          return b.frozen >= portions || b.prep >= portions
        })
        if (frozen) {
          const ready = batchBalance(home.slots, frozen).frozen >= portions
          home.slots.push({
            ...frozen,
            id: id(),
            date,
            meal,
            servings: portions,
            served: false,
            mode: ready ? 'Из морозилки' : 'Доготовить заготовку',
          })
          added++
          continue
        }
      }
      if (reuse) {
        const free = batchBalance(home.slots, reuse).fresh
        if (free < portions) reuse.yield += portions - free
        home.slots.push({
          ...reuse,
          id: id(),
          meal,
          date,
          servings: portions,
          mode: 'Разогреть',
        })
      } else {
        const regular = recipes.filter((r) => !r.frequency)
        const rare = recipes.filter((r) => r.frequency === 'редко')
        const n =
          turns.get(meal) ??
          home.slots.filter(
            (s) => s.date < date && s.meal === meal && s.mode === 'Готовить',
          ).length
        const hasBoth = regular.length > 0 && rare.length > 0
        const rareTurn = hasBoth && n % 5 === 4
        const pool = rareTurn || !regular.length ? rare : regular
        const turn = rareTurn
          ? Math.floor(n / 5)
          : hasBoth
            ? n - Math.floor(n / 5)
            : n
        const first = pool[turn % pool.length]
        const lunch =
          meal === 'Ужин' &&
          home.slots.find((s) => s.date === date && s.meal === 'Обед')
        const recipe =
          lunch && first.id === lunch.recipe.id && pool.length > 1
            ? pool[(turn + 1) % pool.length]
            : first
        const slot = newSlot(
          date,
          meal,
          adapt(recipe),
          portions,
          people[cookTurn % people.length] || '',
        )
        slot.sizeToMenu = true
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
  root.actualItems = batchItems(h.slots, root)
  root.cooked = true
  root.plannedCook = root.cook
  root.cook = person
  root.deductions = []
  for (const item of root.actualItems) {
    const stock = h.stock.find((s) => key(s) === key(item))
    if (!stock || stock.qty === null || stock.qty <= 0) continue
    const used = Math.min(stock.qty, item.qty)
    stock.qty -= used
    root.deductions.push({ name: stock.name, unit: stock.unit, qty: used })
  }
  if (!h.cleanupAfterCooking || h.tasks.some((t) => t.id === root.cleanupTask))
    return
  root.cleanupTask = id()
  h.tasks.push({
    id: root.cleanupTask,
    title: 'Убрать кухню и помыть посуду',
    owner: other || person,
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
}

export function undoCooking(h: Home, slotId: string) {
  const root = h.slots.find((s) => s.id === slotId && s.mode === 'Готовить')
  if (!root?.cooked) return
  for (const item of root.deductions ?? []) addStock(h, item)
  for (const serving of h.slots)
    if (serving.batch === root.batch && serving.served) serving.served = false
  const cleanup = h.tasks.find((t) => t.id === root.cleanupTask)
  if (cleanup && !cleanup.done) {
    h.tasks = h.tasks.filter((t) => t.id !== cleanup.id)
    delete root.cleanupTask
  }
  root.cooked = false
  root.cook = root.plannedCook ?? root.cook
  delete root.plannedCook
  delete root.deductions
  delete root.actualItems
}
