import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cookBatch,
  undoCooking,
  newSlot,
  initial,
  finish,
  removeTask,
  reopenTask,
} from '../src/domain.ts'

const day = '2026-12-10'
function meal() {
  const h = initial('UTC'),
    root = newSlot(day, 'Ужин', h.recipes[1], 1, 'planned')
  h.slots.push(root)
  h.stock.push({ name: 'Рис', qty: 5, unit: 'г' })
  return { h, root }
}
test('Cooking undo restores only the actual debit, independently of later restocking and unrelated tasks', () => {
  const { h, root } = meal()
  cookBatch(h, root, 'me', day, 'other')
  assert.equal(h.tasks.length, 0)
  assert.equal(root.deductions.length, 1)
  assert.equal(h.stock[0].qty, 0)
  h.stock[0].qty = 15
  const side = { ...root, mode: 'Разогреть', id: 'serving', served: true }
  h.slots.push(side)
  undoCooking(h, root.id)
  undoCooking(h, root.id)
  assert.equal(h.stock[0].qty, 20)
  assert.equal(side.served, false)
  assert.equal(root.cook, 'planned')
  assert.equal(root.cooked, false)
  assert.equal(h.stock.length, 1)
})
test('Cleanup is opt-in. Pending automatic work is removed on undo and completed work is retained on recook', () => {
  const { h, root } = meal()
  h.cleanupAfterCooking = true
  cookBatch(h, root, 'me', day, 'other')
  assert.equal(h.tasks.length, 1)
  undoCooking(h, root.id)
  assert.equal(h.tasks.length, 0)
  cookBatch(h, root, 'me', day, 'other')
  finish(h, h.tasks[0].id, 'other', day)
  undoCooking(h, root.id)
  cookBatch(h, root, 'me', day, 'other')
  assert.equal(h.tasks.length, 1)
  assert.equal(h.work.length, 1)
  delete root.deductions
  undoCooking(h, root.id)
  assert.equal(h.stock[0].qty, 0)
})
test('Undo, repeat completion, skip and delete a series preserve history and never create duplicate successors', () => {
  const { h, root } = meal()
  h.cleanupAfterCooking = true
  cookBatch(h, root, 'me', day, '')
  const t = h.tasks[0]
  t.repeat = 'weekly'
  finish(h, t.id, 'me', day)
  removeTask(h, t.id)
  assert.equal(h.tasks.length, 2)
  reopenTask(h, t.id)
  reopenTask(h, t.id)
  assert.equal(h.work.length, 0)
  finish(h, t.id, 'me', day)
  assert.equal(h.tasks.length, 2)
  const next = h.tasks[1]
  removeTask(h, next.id, true)
  assert.equal(next.date, '2026-12-24')
  removeTask(h, next.id)
  assert.deepEqual(h.tasks, [t])
  assert.equal(h.work.length, 1)
})

test('unmeasured stock is present without invented quantities and keeps known measurements', async () => {
  const { initial, addStock, confirmStock, stockAmount } = await import(
    '../src/domain.ts'
  )
  const h = initial('UTC'),
    presence = { name: 'Лук', qty: null, unit: '' }
  confirmStock(h, presence)
  confirmStock(h, { ...presence, name: 'лук' })
  assert.equal(h.stock.length, 1)
  assert.equal(stockAmount(h.stock[0]), 'Есть · количество не указано')
  const known = { name: 'Лук', qty: 300, unit: 'г' }
  addStock(h, known)
  confirmStock(h, presence)
  assert.deepEqual(h.stock, [known])
  confirmStock(h, { ...known, qty: 120 })
  assert.equal(h.stock[0].qty, 120)
})
