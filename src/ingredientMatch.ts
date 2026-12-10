import { key, monday, plus, type Home, type Ingredient } from './domain.ts'

// These aliases are for suggestions. Stock and shopping still use the chosen name and unit.
const aliases = new Map<string, string>()
for (const family of [
  'картофель картофеля картошка картошки картофелина картофелины',
  'томат томаты томатов помидор помидоры помидоров',
  'салат салата',
  'лист листья листьев',
  'лук лука',
  'яйцо яйца яиц',
  'огурец огурцы огурцов',
  'морковь моркови морковка морковки',
  'гречка гречки греча гречи',
  'курица курицы',
  'яблоко яблоки яблок',
  'перец перцы перца перцев',
  'баклажан баклажаны баклажанов',
  'кабачок кабачки кабачков',
  'капуста капусты',
  'свекла свеклы',
]) {
  const words = family.split(' ')
  for (const word of words) aliases.set(word, words[0])
}

function words(name: string) {
  return (
    name
      .toLocaleLowerCase('ru')
      .replaceAll('ё', 'е')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  )
}
const prepositions = new Set(['из', 'с', 'со', 'и', 'в', 'для', 'на'])
function terms(tokens: string[]) {
  return tokens
    .filter((t) => !prepositions.has(t))
    .map((t) => aliases.get(t) ?? t)
}

type Identity = Pick<Ingredient, 'name' | 'unit'>
type Candidate = Identity & {
  menuDishes: Set<string>
  libraryDishes: Set<string>
  words: string[]
  terms: string[]
}

export function ingredientIndex(home: Home, day: string) {
  const candidates = new Map<string, Candidate>()
  function collect(items: Identity[], dish: string, inMenu: boolean) {
    for (const { name, unit } of items) {
      const id = key({ name, unit })
      const existing = candidates.get(id)
      if (existing) {
        if (inMenu) existing.menuDishes.add(dish)
        else if (!existing.menuDishes.has(dish))
          existing.libraryDishes.add(dish)
      } else {
        const tokens = words(name)
        candidates.set(id, {
          name,
          unit,
          menuDishes: new Set(inMenu ? [dish] : []),
          libraryDishes: new Set(inMenu ? [] : [dish]),
          words: tokens,
          terms: terms(tokens),
        })
      }
    }
  }
  const start = monday(day)
  const end = plus(start, 7)
  for (const slot of home.slots) {
    if (slot.date < start || slot.date >= end) continue
    const items =
      slot.cooked && slot.actualItems
        ? slot.actualItems
        : slot.recipe.items.filter((item) => !slot.omitted?.includes(key(item)))
    collect(items, slot.recipe.title, true)
  }
  for (const recipe of home.recipes) collect(recipe.items, recipe.title, false)
  return [...candidates.values()]
}

const collator = new Intl.Collator('ru', { numeric: true })
export function ingredientMatches(detected: string, index: Candidate[]) {
  const tokens = words(detected)
  const query = terms(tokens)
  if (!query.length) return []
  function rank(candidate: Candidate) {
    if (tokens.join(' ') === candidate.words.join(' ')) return 0
    if (!candidate.terms.length) return Infinity
    const containsQuery = query.every((term) => candidate.terms.includes(term))
    const containsCandidate = candidate.terms.every((term) =>
      query.includes(term),
    )
    if (containsQuery && containsCandidate) return 1
    return containsQuery || containsCandidate ? 2 : Infinity
  }
  return index
    .map((candidate) => ({ candidate, rank: rank(candidate) }))
    .filter((match) => Number.isFinite(match.rank))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(b.candidate.menuDishes.size > 0) -
          Number(a.candidate.menuDishes.size > 0) ||
        collator.compare(a.candidate.name, b.candidate.name) ||
        collator.compare(a.candidate.unit, b.candidate.unit),
    )
    .map((match) => match.candidate)
}
