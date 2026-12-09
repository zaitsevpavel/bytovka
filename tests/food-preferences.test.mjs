import test from 'node:test'
import assert from 'node:assert/strict'
import {
  initial,
  availableRecipes,
  changeWeekRecipe,
  newSlot,
} from '../src/domain.ts'
import {
  connectCollection,
  collectionRows,
  removeLibraryRecipes,
} from '../src/collection.ts'
import { importedParts, recipeSections } from '../src/recipeText.ts'

test('checked week overrides diet for that week alone', () => {
  const h = initial(),
    r = h.recipes[0],
    week = '2026-12-07'
  h.excludedRecipes = [r.id]
  const offered = (w) => availableRecipes(h, w).some((x) => x.id === r.id)
  assert.equal(offered(week), false)
  changeWeekRecipe(h, week, r.id, false, week)
  assert.equal(offered('2026-12-10'), true)
  assert.equal(offered('2026-12-14'), false)
  changeWeekRecipe(h, week, r.id, true, week)
  assert.equal(offered(week), false)
})
test('disconnect preserves preexisting recipes, detects edits and leaves planned copies', () => {
  const h = initial(),
    existing = h.recipes[0],
    added = { ...existing, id: 'offered' }
  connectCollection(h, [existing, added])
  connectCollection(h, [existing, added])
  const recipe = h.recipes.find((r) => r.id === added.id)
  const rows = () => collectionRows(h, [existing, added])
  assert.deepEqual(
    rows().map((r) => [r.recipe.id, r.legacy, r.edited]),
    [['offered', false, false]],
  )
  h.slots.push(newSlot('2026-12-10', 'Обед', recipe, 1, 'test'))
  recipe.title = 'Моя версия'
  assert.equal(rows()[0].edited, true)
  removeLibraryRecipes(h, new Set(['offered']))
  assert.ok(h.recipes.includes(existing))
  assert.equal(h.slots[0].recipe.title, existing.title)
  assert.equal(rows().length, 0)
  const legacy = initial()
  assert.equal(collectionRows(legacy, [existing], true)[0].legacy, true)
})
test('supplier sections keep groups, fractions, and legacy notes without overwriting stored recipes', () => {
  const parts = importedParts([
    { name: '<p>Для заправки:</p>', quantity: null },
    { name: 'Масло', quantity: '¼ ч. л.' },
    { name: 'Соль', quantity: 'по вкусу' },
  ])
  assert.equal(parts.items[0].qty, 0.25)
  assert.equal(parts.items[0].group, 'Для заправки:')
  assert.equal(parts.ingredientNotes, 'Для заправки:\nСоль по вкусу')
  const r = {
    source: 'https://vkusvill.ru/recipe',
    steps:
      '<p>Мой шаг</p>\nУточнить количество: <p>Для заправки:</p> null, Масло 2 ст. л.',
  }
  assert.deepEqual(recipeSections(r), {
    steps: 'Мой шаг',
    notes: 'Для заправки:\nМасло 2 ст. л.',
  })
  assert.ok(r.steps.includes('null'))
})
