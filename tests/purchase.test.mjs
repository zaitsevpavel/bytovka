import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial, key } from '../src/domain.ts'
import {
  packageSize,
  allocateProducts,
  purchaseRows,
  makeDelivery,
  receive,
  orderQuantity,
  refreshProduct,
  verifyQuantity,
} from '../src/purchase.ts'
const rice = (qty, name = 'Рис') => ({ name, qty, unit: 'г' })
const offer = {
  id: '21',
  name: 'Рис, 500 г',
  price: 10999,
  package: '500 г',
  weighted: false,
}
const product = {
  ...offer,
  store: '71',
  packs: 1,
  packSize: { qty: 500, unit: 'г' },
}
function kitchen(rows) {
  const h = initial('UTC')
  h.store = '71'
  h.extra = []
  h.stock = []
  h.products = Object.fromEntries(rows.map((i) => [key(i), { ...product }]))
  return h
}

test('known package sizes scale, manual quantities survive refresh and legacy mappings stay usable', () => {
  assert.deepEqual(packageSize('Рис, 0,5 кг'), { qty: 500, unit: 'г' })
  assert.deepEqual(packageSize('Молоко 0.9 л'), { qty: 900, unit: 'мл' })
  assert.equal(packageSize('2 × 250 г'), undefined)
  assert.equal(packageSize(500), undefined)
  assert.equal(orderQuantity(product, rice(501)), 2)
  assert.equal(
    orderQuantity({ ...product, packs: 4, autoPacks: false }, rice(501)),
    4,
  )
  assert.equal(
    orderQuantity({ ...product, packSize: undefined, packs: 3 }, rice(501)),
    3,
  )
  const fresh = refreshProduct(product, rice(501), {
    ...offer,
    package: '250 г',
    price: 6500,
  })
  assert.equal(orderQuantity(fresh, rice(501)), 3)
  assert.equal(fresh.price, 6500)
  for (const current of [
    null,
    { ...offer, available: false },
    { ...offer, weighted: true },
  ])
    assert.throws(() => refreshProduct(product, rice(10), current), /замену/)
  assert.throws(() => verifyQuantity(5, { ...offer, stock: 3 }), /количество/)
  assert.throws(
    () => verifyQuantity(3, { ...offer, step: 2, min: 2, max: 10 }),
    /количество/,
  )
  verifyQuantity(4, { ...offer, step: 2, min: 2, max: 10 })
})
test('compatible ingredients using one SKU share packs and exact received inventory', () => {
  const rows = [rice(100), rice(550, 'Рис длиннозёрный')],
    h = kitchen(rows),
    lines = allocateProducts(h, rows)
  assert.deepEqual(
    lines.map((l) => l.packs),
    [1, 1],
  )
  assert.deepEqual(
    lines.map((l) => l.receivedQty),
    [100, 900],
  )
  makeDelivery(h, 'order', rows)
  makeDelivery(h, 'order', rows)
  assert.equal(h.deliveries.length, 1)
  for (const x of h.deliveries[0].items) receive(h, 'order', key(x), x.qty, 0)
  assert.equal(
    h.stock.reduce((s, i) => s + i.qty, 0),
    1000,
  )
  assert.deepEqual(allocateProducts({ ...h, store: '72' }, rows), [])
})
test('confirmed goods disappear from upcoming shopping; partial, repeated and missing deliveries reconcile manual rows by original id', () => {
  const h = kitchen([rice(1)])
  h.extra = [{ ...rice(500), checked: false, id: 'first' }]
  const remaining = () =>
    purchaseRows(h, [rice(Math.max(0, 500 - (h.stock[0]?.qty || 0)))])
  assert.equal(remaining()[0].qty, 1000)
  makeDelivery(h, 'order', remaining())
  assert.deepEqual(remaining(), [])
  h.extra.push({ ...rice(50), checked: false, id: 'later' })
  assert.equal(remaining()[0].qty, 50)
  receive(h, 'order', key(rice(1)), 500, 0)
  receive(h, 'order', key(rice(1)), 500, 0)
  assert.equal(h.stock[0].qty, 500)
  assert.equal(h.extra[0].qty, 500)
  assert.equal(h.deliveries[0].items[0].closed, true)
  assert.equal(remaining()[0].qty, 550)
  assert.equal(h.extra[1].qty, 50)
})
test('a manual or weighted legacy SKU can be received at the actual measured quantity', () => {
  const h = kitchen([rice(1)])
  h.products[key(rice(1))] = {
    ...product,
    packSize: undefined,
    weighted: true,
    packs: 500,
  }
  h.extra = [{ ...rice(400), id: 'old', checked: false }]
  makeDelivery(h, 'weight', purchaseRows(h, []))
  receive(h, 'weight', key(rice(1)), 520, 0)
  assert.equal(h.stock[0].qty, 520)
  assert.equal(h.extra[0].checked, true)
})

test('partial delivery fulfills the actual list before any surplus from a rounded pack', () => {
  const h = kitchen([rice(1)])
  h.extra = [{ ...rice(900), id: 'manual', checked: false }]
  makeDelivery(h, 'order', purchaseRows(h, []))
  receive(h, 'order', key(rice(1)), 600, 0)
  assert.equal(h.deliveries[0].items[0].closed, true)
  assert.equal(h.stock[0].qty, 600)
  assert.equal(purchaseRows(h, [])[0].qty, 300)
})

test('receiving an unmapped order below or above the requested weight closes that ingredient once', () => {
  const h = kitchen([]),
    sugar = rice(1000, 'Сахар'),
    grain = rice(1000, 'Гречка')
  h.extra = [sugar, grain].map((x, i) => ({
    ...x,
    id: String(i),
    checked: false,
  }))
  makeDelivery(h, 'manual', purchaseRows(h, []), true)
  assert.deepEqual(purchaseRows(h, []), [])
  receive(h, 'manual', key(sugar), 500, 0)
  receive(h, 'manual', key(grain), 3000, 0)
  receive(h, 'manual', key(grain), 3000, 0)
  assert.deepEqual(
    h.stock.map((i) => i.qty),
    [500, 3000],
  )
  assert.deepEqual(
    purchaseRows(h, []).map((i) => i.qty),
    [500],
  )
  assert.ok(h.deliveries[0].items.every((i) => i.closed))
})
