import test from 'node:test'
import assert from 'node:assert/strict'
let handler
globalThis.Deno = {
  serve: (fn) => {
    handler = fn
  },
  env: {
    get: (key) =>
      key === 'SUPABASE_URL' ? 'https://project.invalid' : undefined,
  },
}
await import('../supabase/functions/household-catalog/index.ts')
async function invoke(body) {
  return handler(
    new Request('https://catalog.invalid', {
      method: 'POST',
      headers: { authorization: 'Bearer member' },
      body: JSON.stringify(body),
    }),
  )
}
test('Store lookup resolves an address or coordinates and returns nearby grocery stores sorted by distance using catalogue IDs', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/bytovka_read')) return Response.json({ home: 'test' })
    const { name, arguments: args } = JSON.parse(init.body).params
    assert.equal(name, 'storefront_resolve_store')
    requests.push(args)
    return Response.json({
      result: {
        content: [
          {
            text: JSON.stringify({
              ok: true,
              data: {
                hubs: [
                  {
                    id: 381,
                    aliasId: 85,
                    address: 'Дальняя',
                    distance: 1180,
                    format: 'hyper',
                  },
                  {
                    id: 75,
                    aliasId: 32,
                    address: 'Ближняя',
                    distance: 300,
                    format: 'super',
                  },
                  {
                    id: 9,
                    aliasId: 12,
                    address: 'Зоомагазин',
                    distance: 60,
                    format: 'zoo',
                  },
                ],
              },
            }),
          },
        ],
      },
    })
  })
  for (const payload of [
    { city: 'Москва', q: 'Уральская' },
    { lat: 55, lon: 37 },
    { nearAddress: 'Москва, Уральская, 3' },
  ]) {
    const response = await invoke({ action: 'nearest', ...payload })
    assert.deepEqual(
      (await response.json()).stores.map((s) => s.id),
      ['32', '85'],
    )
  }
  assert.deepEqual(requests, [
    { address: 'Москва, Уральская' },
    { latitude: 55, longitude: 37 },
    { address: 'Москва, Уральская, 3' },
  ])
  assert.equal(
    (await invoke({ action: 'nearest', q: 'Уральская' })).status,
    400,
  )
})
test('Import carries recipe photos and descriptions, including recipes without a photo', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/bytovka_read')) return Response.json({ home: 'test' })
    return Response.json({
      result: {
        content: [
          {
            text: JSON.stringify({
              data: {
                items: [
                  {
                    id: 1,
                    name: 'Блюдо',
                    image: 'https://vkusvill.ru/upload/image.webp',
                    description: 'Запечённая рыба.',
                  },
                  { id: 2, name: 'Суп' },
                ],
              },
            }),
          },
        ],
      },
    })
  })
  const { items } = await (
    await invoke({ action: 'recipes', q: 'рыба' })
  ).json()
  assert.equal(items[0].description, 'Запечённая рыба.')
  assert.equal(items[0].image, 'https://vkusvill.ru/upload/image.webp')
  assert.equal(items[1].image, '')
})

test('Lenta search and detail expose comparable kopeck prices, verified weight flags and optional attributes', async (t) => {
  const item = {
    id: 123,
    name: 'Сахар весовой',
    price: 54.99,
    priceRegular: 69.99,
    stock: 10,
    isWeight: true,
    brand: 'Марка',
    rating: 4.8,
    ratingCount: 501,
    image: 'https://cdn.api.lenta.com/photo/123.jpg',
    url: 'https://lenta.com/product/123/',
    nutrition: '100 ккал',
  }
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (url.endsWith('/bytovka_read')) return Response.json({ home: 'test' })
    if (url.startsWith('https://integration.api.lenta.com'))
      return Response.json({
        items: [
          { ...item, count: 10, prices: { price: 5499, priceRegular: 6999 } },
        ],
      })
    const search =
      JSON.parse(opts.body).params.name === 'storefront_products_search'
    const data = search
      ? { items: [{ ...item, isWeight: undefined }] }
      : { item }
    return Response.json({
      result: { content: [{ text: JSON.stringify({ data }) }] },
    })
  })
  const { items } = await (
    await invoke({ action: 'products', store: '1', q: 'сахар' })
  ).json()
  const details = (
    await (await invoke({ action: 'product', store: '1', id: '123' })).json()
  ).item
  for (const row of [items[0], details]) {
    assert.equal(row.price, 5499)
    assert.equal(row.regularPrice, 6999)
    assert.equal(row.weighted, true)
    assert.equal(row.image, item.image)
    assert.equal(row.ratingCount, 501)
  }
  assert.equal(details.nutrition, '100 ккал')
})
