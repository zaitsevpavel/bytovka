import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cookBatch, finish, initial, newSlot } from '../src/domain.ts'
import { importTasks } from '../src/taskDraft.ts'

const day = '2026-12-07'
const row = { key: 'plants', title: 'Полить растения' }
const options = { plants: { selected: true, repeat: 'weekly', owner: '' } }

test('единственный участник получает импортированные и повторяющиеся дела', () => {
  const home = initial('Europe/Moscow')
  importTasks(home, [row], options, ['one'], day)
  const task = home.tasks[0]
  assert.equal(task.owner, 'one')
  assert.equal(task.pinned, false)
  // An old single-member household could have saved nobody as capable.
  Object.assign(task, { owner: '', capable: [], assigned: 'old' })
  finish(home, task.id, 'one', day, ['one'])
  assert.equal(home.work[0].who, 'one')
  assert.equal(home.tasks[1].owner, 'one')
  assert.equal(home.tasks[1].assigned, '')
  assert.equal(home.tasks[1].capable, undefined)
})

test('после присоединения второго участника дела снова можно распределять', () => {
  const home = initial('Europe/Moscow')
  importTasks(home, [row], options, ['one'], day)
  home.tasks.push({ ...home.tasks[0], id: 'existing', owner: 'one' })
  finish(home, home.tasks[0].id, 'one', day, ['one', 'two'])
  assert.equal(home.tasks[2].owner, 'two')
})

test('уборка после приготовления в одиночку достаётся повару один раз', () => {
  const home = initial('Europe/Moscow')
  const slot = newSlot(day, 'Ужин', home.recipes[1], 1, 'one')
  home.cleanupAfterCooking = true
  home.slots = [slot]
  cookBatch(home, slot, 'one', day, '')
  cookBatch(home, slot, 'one', day, '')
  assert.equal(home.tasks.length, 1)
  assert.equal(home.tasks[0].owner, 'one')
})
