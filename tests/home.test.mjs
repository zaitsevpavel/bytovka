import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  initial,
  newSlot,
  shopping,
  monday,
  plus,
  chooseOwner,
  finish,
  rollover,
  cookBatch,
  ingredients,
  suggestMenu,
} from '../src/domain.ts'
import { importTasks, readDraft } from '../src/taskDraft.ts'
const day = '2026-11-23'
const task = () => ({
  id: 'wash',
  title: 'Стирка',
  weight: 2,
  repeat: 'weekly',
  date: day,
  time: '22:00',
  soft: '',
  priority: 'Обязательно',
  skip: 0,
  assigned: 'b',
  owner: 'a',
  done: false,
  pinned: true,
})
test('закрепление, возможность и подхват одного выполнения', () => {
  const h = initial('Europe/Moscow')
  assert.equal(chooseOwner(h, ['a', 'b'], ['a'], ['b'], 'b'), 'a')
  assert.equal(chooseOwner(h, ['a'], [], [], 'a'), '')
  h.tasks = [task()]
  finish(h, 'wash', 'b', day)
  finish(h, 'wash', 'b', day)
  assert.equal(h.work.length, 1)
  assert.equal(h.work[0].who, 'b')
  assert.equal(h.tasks[1].owner, 'a')
  assert.equal(h.tasks[1].assigned, '')
  assert.equal(h.tasks[1].date, plus(day, 7))
})
test('перенос считает пропуски и сохраняет мягкий срок', () => {
  const t = { ...task(), soft: plus(day, -1) }
  rollover(t)
  rollover(t)
  assert.equal(t.skip, 2)
  assert.equal(t.date, plus(day, 14))
  assert.equal(t.soft, plus(day, 13))
})
test('запланированные остатки одной партии не удваивают закупку', () => {
  const h = initial('Europe/Moscow'),
    s = newSlot(day, 'Ужин', h.recipes[1], 2, 'a')
  s.yield = 4
  h.slots = [s, { ...s, id: 'next', mode: 'Разогреть', date: plus(day, 1) }]
  assert.equal(shopping(h, day, 7).length, 0)
  h.approved = [monday(day)]
  h.cleanupAfterCooking = true
  h.stock = [{ name: 'Рис', unit: 'г', qty: 100 }]
  assert.equal(shopping(h, day, 7).find((i) => i.name === 'Рис').qty, 200)
  cookBatch(h, s, 'a', day, 'b')
  cookBatch(h, s, 'a', day, 'b')
  assert.equal(h.tasks.length, 1)
  assert.equal(h.tasks[0].owner, 'b')
  assert.equal(shopping(h, day, 7).length, 0)
})
test('часы недели и нормализация единиц', () => {
  assert.equal(monday('2026-11-29'), day)
  assert.deepEqual(ingredients('Рис 0,4 кг\nЯйца 2 шт.'), [
    { name: 'Рис', qty: 400, unit: 'г' },
    { name: 'Яйца', qty: 2, unit: 'шт' },
  ])
  assert.throws(() => ingredients('рис по вкусу'))
})
test('черновик недели сохраняет занятые дни, готовит свежий завтрак и учитывает порции', () => {
  const h = initial('Europe/Moscow')
  const first = plus(day, 3)
  const fixed = newSlot(first, 'Ужин', h.recipes[2], 2, 'b')
  h.slots = [fixed]
  const selected = ['Завтрак', 'Обед', 'Ужин']
  assert.equal(suggestMenu(h, day, first, selected, ['a', 'b'], 2), 11)
  assert.equal(h.slots[0], fixed)
  assert.ok(h.slots.every((s) => s.date >= first))
  assert.ok(
    h.slots
      .filter((s) => s.meal === 'Завтрак')
      .every((s) => s.mode === 'Готовить' && s.yield === 2),
  )
  assert.ok(h.slots.some((s) => s.mode === 'Разогреть'))
  for (const cook of h.slots.filter((s) => s.mode === 'Готовить')) {
    assert.equal(
      cook.yield,
      h.slots
        .filter((s) => s.batch === cook.batch)
        .reduce((n, s) => n + s.servings, 0),
    )
  }
  h.approved = [day]
  assert.equal(suggestMenu(h, day, first, selected, ['a', 'b'], 2), 0)
  assert.deepEqual(h.approved, [day])
})
test('импорт переносит только согласованные строки и повторно их пропускает', () => {
  const a = { key: 'sample-a', title: 'Протереть полку', notes: 'В прихожей' }
  const b = { key: 'sample-b', title: 'Полить цветы' }
  const wrap = (rows) => JSON.stringify({ format: 'bytovka-tasks-v1', rows })
  const rows = readDraft(wrap([a, b]))
  assert.throws(() => readDraft(wrap([a, a])))
  const options = {
    'sample-a': { selected: true, repeat: 'weekly', owner: 'b' },
    'sample-b': { selected: false, repeat: '', owner: '' },
  }
  const h = initial('Europe/Moscow')
  for (let n = 0; n < 2; n++) importTasks(h, rows, options, ['a', 'b'], day)
  assert.equal(h.tasks.length, 1)
  assert.equal(h.tasks[0].date, plus(day, 6))
  assert.equal(h.tasks[0].owner, 'b')
  assert.equal(h.tasks[0].notes, a.notes)
})
