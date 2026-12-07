import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  availableRecipes,
  batchBalance,
  batchItems,
  changeWeekRecipe,
  cookBatch,
  setFreezer,
  finishServing,
  initial,
  key,
  newSlot,
  plus,
  removeSlots,
  replaceBatch,
  shopping,
  suggestMenu,
} from '../src/domain.ts'

const week = '2026-12-07'
const recipe = {
  id: 'one',
  title: 'Овощное блюдо',
  servings: 1,
  steps: '',
  items: [
    { name: 'Овощи', qty: 200, unit: 'г' },
    { name: 'Зелень', qty: 4, unit: 'г', optional: true },
  ],
  meals: ['Обед', 'Ужин'],
}
test('порционные добавки учитываются по дням один раз в закупке и списании', () => {
  const h = initial('UTC'),
    root = newSlot(week, 'Обед', recipe, 1, 'p')
  root.yield = 3
  const next = {
    ...root,
    id: 'next',
    date: plus(week, 1),
    mode: 'Разогреть',
    omitted: [],
  }
  h.slots = [root, next]
  h.approved = [week]
  const items = Object.fromEntries(
    shopping(h, week, 14).map((i) => [i.name, i.qty]),
  )
  assert.deepEqual(items, { Овощи: 600, Зелень: 4 })
  h.stock = [{ name: 'Зелень', qty: 10, unit: 'г' }]
  cookBatch(h, root, 'p', week, '')
  assert.equal(h.stock[0].qty, 6)
  assert.deepEqual(shopping(h, week, 7), [])
  assert.deepEqual(root.recipe, recipe)
})
test('недельный выбор, рацион, ротация и подготовка еды на три дня', () => {
  const h = initial('UTC')
  h.recipes = [
    recipe,
    { ...recipe, id: 'two' },
    { ...recipe, id: 'rare', frequency: 'редко' },
  ]
  suggestMenu(h, week, week, ['Обед', 'Ужин'], ['p'], 1, 3)
  const lunches = h.slots.filter((s) => s.meal === 'Обед')
  assert.equal(lunches[0].yield, 3)
  assert.equal(lunches[0].batch, lunches[2].batch)
  assert.notEqual(lunches[0].batch, lunches[3].batch)
  assert.notEqual(h.slots[0].recipe.id, h.slots[1].recipe.id)
  removeSlots(h, new Set([lunches[1].id]))
  assert.equal(lunches[0].yield, 2)
  changeWeekRecipe(h, week, 'one', true, week)
  assert.ok(h.slots.every((s) => s.recipe.id !== 'one'))
  assert.ok(!availableRecipes(h, week).some((r) => r.id === 'one'))
  assert.ok(availableRecipes(h, plus(week, 7)).some((r) => r.id === 'one'))
  h.excludedRecipes = ['two']
  changeWeekRecipe(h, week, 'one', false, week)
  assert.deepEqual(
    availableRecipes(h, week).map((r) => r.id),
    ['one', 'rare'],
  )
})
test('замена партии сохраняет заморозку и состав порций в другой неделе', () => {
  const h = initial('UTC'),
    root = newSlot(week, 'Обед', recipe, 1, 'p')
  root.yield = 4
  root.frozenYield = 2
  const frozen = {
    ...root,
    id: 'f',
    mode: 'Из морозилки',
    date: plus(week, 7),
    omitted: [],
  }
  h.slots = [root, frozen]
  h.approved = [week, plus(week, 7)]
  const changed = {
    ...recipe,
    id: 'new',
    items: [...recipe.items, { name: 'Вода', qty: 50, unit: 'мл' }],
  }
  h.recipes = [recipe, changed]
  const next = newSlot(week, 'Обед', changed, 1, 'p')
  assert.throws(() => replaceBatch(h, root, next))
  assert.equal(h.approved.length, 2)
  next.yield = 4
  replaceBatch(h, root, next)
  assert.deepEqual(h.approved, [])
  assert.equal(frozen.recipe.id, 'new')
  assert.equal(batchBalance(h.slots, next).frozen, 1)
  assert.equal(batchBalance(h.slots, next).fresh, 1)
  assert.equal(
    batchItems(h.slots, next).find((i) => key(i) === 'зелень|г').qty,
    4,
  )
  h.approved = [week, plus(week, 7)]
  assert.equal(shopping(h, week, 14).find((i) => i.name === 'Вода').qty, 200)
  cookBatch(h, next, 'p', week, '')
  changeWeekRecipe(h, plus(week, 7), 'new', true, plus(week, 7))
  assert.ok(!h.slots.some((s) => s.id === 'f'))
  assert.deepEqual(h.approved, [week])
  assert.equal(batchBalance(h.slots, next).frozen, 2)
  assert.deepEqual(shopping(h, plus(week, 7), 7), [])
})
test('готовая заморозка и полуфабрикаты из прошлой недели — отдельные порции без второй закупки и списания', () => {
  const h = initial('UTC')
  h.recipes = [recipe]
  const root = newSlot(week, 'Обед', recipe, 1, 'p')
  root.yield = 4
  h.slots = [root]
  assert.throws(() => setFreezer(h, root, 1, 2, '', week))
  assert.throws(() => setFreezer(h, root, 2, 2, 'Довести до готовности', week))
  setFreezer(h, root, 1, 2, 'Потушить овощи до мягкости', week)
  h.stock = [{ name: 'Овощи', unit: 'г', qty: 900 }]
  h.approved = [week]
  cookBatch(h, root, 'p', week, '')
  assert.equal(h.stock[0].qty, 100)
  const next = plus(week, 7)
  const history = structuredClone(root)
  suggestMenu(h, next, next, ['Обед'], ['p'], 1)
  const first = h.slots.find((s) => s.date === next)
  const second = h.slots.find((s) => s.date === plus(next, 1))
  assert.equal(first.mode, 'Из морозилки')
  assert.equal(second.mode, 'Доготовить заготовку')
  assert.equal(second.prepStep, 'Потушить овощи до мягкости')
  assert.equal(batchBalance(h.slots, root).prep, 0)
  assert.deepEqual(root, history)
  h.approved.push(next)
  assert.deepEqual(shopping(h, next, 3), [])
  finishServing(h, second.id)
  finishServing(h, second.id)
  assert.equal(h.stock[0].qty, 100)
  changeWeekRecipe(h, next, recipe.id, true, next)
  assert.ok(h.slots.some((s) => s.id === second.id))
  assert.ok(!h.slots.some((s) => s.id === first.id))
  assert.deepEqual(h.approved, [week])
})
test('разогрев внутри горизонта не заказывает ингредиенты из прошедшей или неутверждённой готовки', () => {
  const h = initial('UTC'),
    root = newSlot(week, 'Ужин', recipe, 1, 'p')
  root.yield = 2
  h.slots = [
    root,
    { ...root, id: 'next', mode: 'Разогреть', date: plus(week, 1) },
  ]
  h.approved = [week]
  assert.deepEqual(shopping(h, plus(week, 1), 14), [])
  h.slots[1].date = plus(week, 7)
  h.approved = [plus(week, 7)]
  assert.deepEqual(shopping(h, week, 14), [])
})
test('изменение текущей недели сохраняет объём прошлой партии и уже списанный состав', () => {
  const h = initial('UTC'),
    root = newSlot(week, 'Ужин', recipe, 1, 'p'),
    next = plus(week, 7)
  const part = {
    ...root,
    id: 'later',
    mode: 'Разогреть',
    date: next,
    omitted: [],
  }
  root.yield = 2
  root.sizeToMenu = true
  h.recipes = [recipe]
  h.slots = [root, part]
  h.approved = [week, next]
  changeWeekRecipe(h, next, recipe.id, true, next)
  assert.equal(root.yield, 2)
  assert.deepEqual(h.approved, [week])
  h.slots.push(part)
  cookBatch(h, root, 'p', week, '')
  const actual = batchItems(h.slots, root)
  removeSlots(h, new Set([part.id]))
  assert.deepEqual(batchItems(h.slots, root), actual)
  assert.equal(actual.find((i) => i.name === 'Зелень').qty, 4)
})
