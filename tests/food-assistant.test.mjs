import assert from 'node:assert/strict'
import { test } from 'node:test'
let handler
const environment = new Map([
  ['SUPABASE_URL', 'https://project.invalid'],
  ['SUPABASE_ANON_KEY', 'anon'],
  ['BYTOVKA_OPENAI_KEY', 'test-only'],
])
globalThis.Deno = {
  serve(fn) {
    handler = fn
  },
  env: {
    get(key) {
      return environment.get(key)
    },
  },
}
await import('../supabase/functions/household-food-assistant/index.ts')
const invoke = async (data, token = 'Bearer member') => {
  const request = new Request('https://edge.invalid', {
    method: 'POST',
    headers: { authorization: token },
    body: JSON.stringify(data),
  })
  return handler(request)
}

test('disabled and unauthorized food assistant never contact the provider', async (t) => {
  let membership = true
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.match(url, /rpc\/bytovka_food_allowance$/)
    calls.push(JSON.parse(opts.body).consume)
    return Response.json(membership, { status: membership ? 200 : 403 })
  })
  assert.equal((await invoke({ action: 'status' }, '')).status, 401)
  assert.deepEqual(await (await invoke({ action: 'status' })).json(), {
    enabled: false,
  })
  assert.ok(
    (await (await invoke({ action: 'dish', prompt: 'овощи' })).json()).error,
  )
  membership = false
  assert.equal((await invoke({ action: 'status' })).status, 403)
  assert.deepEqual(calls, [false, false, false])
})

test('enabled assistant uses bounded structured response only after household quota', async (t) => {
  environment.set('BYTOVKA_AI_ENABLED', 'true')
  t.after(() => environment.delete('BYTOVKA_AI_ENABLED'))
  let quota = false,
    calls = 0
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const params = JSON.parse(opts.body)
    if (url.endsWith('food_allowance'))
      return Response.json(!params.consume || quota)
    calls++
    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(params.store, false)
    assert.equal(params.text.format.strict, true)
    assert.equal(params.input.length, 1)
    assert.equal(params.input[0].content[0].detail, 'low')
    return Response.json({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({ names: ['Лук', 'Лук'] }),
            },
          ],
        },
      ],
    })
  })
  const photo = { action: 'photo', image: 'data:image/jpeg;base64,/9j/AAAA' }
  assert.equal(
    (await invoke({ action: 'photo', image: 'https://example.org/photo' }))
      .status,
    400,
  )
  assert.ok((await (await invoke(photo)).json()).error)
  assert.equal(calls, 0)
  quota = true
  assert.deepEqual(await (await invoke(photo)).json(), { names: ['Лук'] })
  assert.equal(calls, 1)
})

test('several photos share one quota charge and invalid or excessive batches are rejected before charging', async (t) => {
  environment.set('BYTOVKA_AI_ENABLED', 'true')
  t.after(() => environment.delete('BYTOVKA_AI_ENABLED'))
  const image = 'data:image/jpeg;base64,/9j/AAAA'
  let charges = 0
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const data = JSON.parse(init.body)
    if (url.endsWith('food_allowance')) {
      if (data.consume) charges++
      return Response.json(true)
    }
    assert.deepEqual(
      data.input[0].content.map((x) => x.image_url),
      [image, image],
    )
    return Response.json({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [
            { type: 'output_text', text: '{"names":["Лук","Лук","Рис"]}' },
          ],
        },
      ],
    })
  })
  for (const images of [[], [image, 'bad'], Array(7).fill(image)])
    assert.equal((await invoke({ action: 'photo', images })).status, 400)
  assert.equal(charges, 0)
  assert.deepEqual(
    await (await invoke({ action: 'photo', images: [image, image] })).json(),
    { names: ['Лук', 'Рис'] },
  )
  assert.equal(charges, 1)
})
