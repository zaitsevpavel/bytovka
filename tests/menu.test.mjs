import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, newSlot } from '../src/domain.ts'
import {
  menuDays,
  overdueBatch,
  replacementOptions,
  replaceMeal,
} from '../src/menu.ts'

function plan() {
  const h = initial('UTC')
  const root = newSlot('2026-12-07', 'Обед', h.recipes[1], 2, 'cook')
  root.yield = 4
  const serving = {
    ...root,
    id: 'later',
    mode: 'Разогреть',
    date: '2026-12-10',
    served: false,
  }
  h.slots.push(root, serving)
  return { h, root, serving }
}
test('Empty past days disappear. Only the unfinished cook and its own future portions carry warnings', () => {
  const { h, root, serving } = plan()
  const day = '2026-12-10'
  assert.deepEqual(
    menuDays(h.slots, root.date, day).map((d) => d.date),
    [root.date, day, '2026-12-11', '2026-12-12', '2026-12-13'],
  )
  assert.equal(overdueBatch(h.slots, serving, day), root)
  assert.equal(
    overdueBatch(h.slots, { ...serving, batch: 'other' }, day),
    undefined,
  )
  assert.equal(
    overdueBatch(h.slots, { ...serving, served: true }, day),
    undefined,
  )
  root.cooked = true
  assert.equal(menuDays(h.slots, root.date, day)[0].date, day)
  assert.equal(overdueBatch(h.slots, serving, day), undefined)
})
test('Replacement ranks suitable weekly choices and updates the linked servings across weeks', () => {
  const { h, root, serving } = plan()
  serving.date = '2026-12-14'
  h.excludedRecipes = [h.recipes[2].id]
  h.weekIncludedRecipes = { [root.date]: [h.recipes[2].id] }
  assert.ok(!replacementOptions(h, root).includes(h.recipes[2]))
  h.weekIncludedRecipes[serving.date] = [h.recipes[2].id]
  const [first] = replacementOptions(h, root)
  assert.equal(first.id, h.recipes[2].id)
  assert.ok(!replacementOptions(h, root).includes(root.recipe))
  replaceMeal(h, root, first, root.date)
  assert.equal(h.slots.length, 2)
  assert.ok(h.slots.every((s) => s.recipe.id === first.id))
  assert.equal(h.slots[0].yield, 4)
  assert.equal(h.slots[0].batch, serving.batch)
  assert.equal(serving.date, '2026-12-14')
  assert.equal(serving.servings, 2)
})
test('Replacing one reheat schedules a new cook just for that meal', () => {
  const { h, root, serving } = plan()
  root.sizeToMenu = true
  const first = replacementOptions(h, serving)[0]
  replaceMeal(h, serving, first, root.date)
  const updated = h.slots.find((s) => s.id === serving.id)
  assert.equal(root.yield, 2)
  assert.notEqual(updated.batch, root.batch)
  assert.equal(updated.date, serving.date)
  assert.equal(updated.meal, serving.meal)
  assert.equal(updated.mode, 'Готовить')
  updated.cooked = true
  assert.throws(() => replaceMeal(h, updated, h.recipes[0], root.date))
})
