import test from 'node:test'
import assert from 'node:assert/strict'
import { rankOffers, purchaseHistory } from '../src/recommend.ts'
import { initial, key } from '../src/domain.ts'
import { makeDelivery, receive } from '../src/purchase.ts'
const item = { name: 'Гречка', qty: 100, unit: 'г' }
const base = {
  name: 'Крупа гречневая, 500 г',
  package: '500г',
  price: 10000,
  stock: 10,
  rating: 4.8,
  ratingCount: 500,
}
test('ranking is deterministic, accounts for history, total, waste, rating evidence and uncertain quantities', () => {
  const offers = [
    { ...base, id: '21' },
    { ...base, id: '22', rating: 5, ratingCount: 1 },
    {
      ...base,
      id: '1',
      name: 'Крупа гречневая, 5 кг',
      package: '5кг',
      price: 9000,
    },
    { ...base, id: '35', name: 'Мука гречневая, 500 г', price: 100 },
    { ...base, id: '3', name: 'Печенье гречневое, 500 г', price: 100 },
    { ...base, id: '30', name: 'Гречка весовая', weighted: true },
    { ...base, id: '4', price: 25000 },
    { ...base, id: '10', stock: 0 },
  ]
  const run = (arr, bought = []) => rankOffers(item, arr, new Set(bought))
  assert.equal(run(offers)[0].offer.id, '21')
  assert.deepEqual(
    run(offers).map((e) => e.offer.id),
    run([...offers].reverse()).map((e) => e.offer.id),
  )
  assert.deepEqual(
    run(offers)
      .filter((e) => e.eligible)
      .map((e) => e.offer.id),
    ['21', '22', '4'],
  )
  assert.equal(run(offers, ['4'])[0].offer.id, '4')
  assert.equal(run(offers, ['1'])[0].offer.id, '21')
  assert.equal(
    rankOffers({ ...item, qty: 1100 }, [{ ...base, id: 'a' }], new Set())[0]
      .packs,
    3,
  )
})
test('only received, identified SKUs provide purchase history', () => {
  const h = initial('UTC')
  h.store = '1'
  h.products = {
    [key(item)]: {
      id: '25',
      name: base.name,
      price: 10000,
      packs: 1,
      store: '1',
      packSize: { qty: 500, unit: 'г' },
    },
  }
  assert.equal(purchaseHistory(h, item).size, 0)
  makeDelivery(h, 'order', [item])
  assert.equal(purchaseHistory(h, item).size, 0)
  receive(h, 'order', key(item), 500, 0)
  assert.deepEqual([...purchaseHistory(h, item)], ['25'])
})
