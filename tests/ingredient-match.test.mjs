import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  confirmStock,
  hasUnmeasuredStock,
  initial,
  key,
  newSlot,
  shopping,
  stockAmount,
} from '../src/domain.ts'
import { ingredientIndex, ingredientMatches } from '../src/ingredientMatch.ts'

const day = '2026-12-10'
const item = (name, unit = 'г') => ({ name, unit, qty: 700 })
const recipe = (title, items) => ({
  id: title,
  title,
  servings: 1,
  items,
  steps: '',
})
function fixture() {
  const home = initial('UTC')
  const baked = recipe('Картофель в духовке', [item('Молодой картофель')])
  const salad = recipe('Закуска', [
    item('Картофель'),
    item('Картофель', 'шт'),
    item('Листья салата'),
  ])
  home.recipes = [salad, baked, recipe('Суп', [item('Молодой картофель')])]
  home.slots = [newSlot(day, 'Ужин', baked, 1, 'user')]
  home.approved = ['2026-12-07']
  return home
}

test('photo candidates rank literal names, synonyms and specific ingredients without merging units or guessing a selection', () => {
  const h = fixture()
  h.recipes.push(recipe('Пюре', [item('Картошка')]))
  const matches = ingredientMatches('картошка', ingredientIndex(h, day))
  assert.deepEqual(matches.map(key), [
    'картошка|г',
    'картофель|г',
    'картофель|шт',
    'молодой картофель|г',
  ])
  assert.deepEqual([...matches[3].menuDishes], ['Картофель в духовке'])
  assert.deepEqual([...matches[3].libraryDishes], ['Суп'])
  assert.deepEqual(h.stock, [])
})

test('current week wins a tie, omitted ingredients and slots outside the week do not get menu priority', () => {
  const h = fixture()
  const leaves = item('Листья салата')
  const seaweed = item('Салат из морской капусты')
  const slot = newSlot(
    day,
    'Ужин',
    recipe('Ролл', [seaweed, leaves]),
    1,
    'user',
  )
  slot.omitted = [key(leaves)]
  h.slots.push(
    slot,
    newSlot(
      '2026-12-14',
      'Обед',
      recipe('Позже', [item('Салат айсберг')]),
      1,
      'user',
    ),
  )
  const index = ingredientIndex(h, day)
  const matches = ingredientMatches('салат', index)
  assert.deepEqual(
    matches.map((x) => x.name),
    [seaweed.name, leaves.name],
  )
  assert.deepEqual([...matches[0].menuDishes], ['Ролл'])
  assert.deepEqual([...matches[1].menuDishes], [])
  for (const detected of ['помело', 'рис', 'из', ''])
    assert.deepEqual(ingredientMatches(detected, index), [])
  assert.deepEqual(
    ingredientMatches(
      'риса',
      ingredientIndex(
        { ...h, recipes: [recipe('Ириски', [item('Ирис')])] },
        day,
      ),
    ),
    [],
  )
})

test('choosing 500 g of a recipe ingredient reduces 700 g to 200 g, separate potatoes leave 700 g on the list', () => {
  const h = fixture()
  const specific = ingredientMatches('картошка', ingredientIndex(h, day)).find(
    (x) => x.name === 'Молодой картофель',
  )
  confirmStock(h, { ...item('Картошка'), qty: 500 })
  assert.equal(shopping(h, day, 1)[0].qty, 700)
  confirmStock(h, { name: specific.name, unit: specific.unit, qty: 500 })
  confirmStock(h, { name: specific.name, unit: specific.unit, qty: null })
  assert.deepEqual(shopping(h, day, 1), [
    { ...item('Молодой картофель'), qty: 200 },
  ])
})

test('unmeasured recipe ingredients retain their unit and only flag the corresponding shopping lines', () => {
  const h = fixture()
  const known = { ...item('Картофель', 'шт'), qty: 2 }
  confirmStock(h, known)
  const unknown = { ...item('Картофель'), qty: null }
  confirmStock(h, unknown)
  confirmStock(h, unknown)
  assert.deepEqual(h.stock, [known, unknown])
  assert.equal(stockAmount(unknown), 'Есть · количество не указано (г)')
  assert.equal(hasUnmeasuredStock(h, item('Картофель')), true)
  assert.equal(hasUnmeasuredStock(h, known), false)
  const legacy = { name: 'Лук', unit: '', qty: null }
  confirmStock(h, legacy)
  assert.equal(hasUnmeasuredStock(h, item('Лук', 'шт')), true)
  confirmStock(h, { ...legacy, unit: 'г' })
  assert.equal(hasUnmeasuredStock(h, item('Лук', 'шт')), false)
  confirmStock(h, { ...unknown, qty: 500 })
  assert.deepEqual(
    h.stock.filter((x) => x.name === 'Картофель'),
    [known, { ...unknown, qty: 500 }],
  )
})
