import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { localHome } from './browser/local-home.mjs'

let handler, db
const env = {
  SUPABASE_URL: 'https://project.invalid',
  SUPABASE_ANON_KEY: 'test-public',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  BYTOVKA_OPENAI_KEY: 'test-model',
  BYTOVKA_AI_ENABLED: 'true',
}
globalThis.Deno = {
  serve(fn) {
    handler = fn
  },
  env: { get: (key) => env[key] },
}
await import('../supabase/functions/household-food-assistant/index.ts')
before(async () => {
  db = await localHome()
})
after(async () => await db?.close())
const photo = {
  action: 'photo',
  images: Array(2).fill('data:image/jpeg;base64,/9j/AAAA'),
}
const dish = { action: 'dish', prompt: 'овощи' }
const produce = (value) =>
  Response.json({
    status: 'completed',
    output: [
      {
        type: 'message',
        content: [{ type: 'output_text', text: JSON.stringify(value) }],
      },
    ],
  })
async function family() {
  const home = randomUUID(),
    users = [randomUUID(), randomUUID()]
  await db.query("insert into bytovka.homes(id,doc) values($1,'{}')", [home])
  for (const user of users) {
    const member = randomUUID()
    await db.query('insert into auth.users values($1)', [user])
    await db.query(
      "insert into bytovka.members(id,home_id,display_name) values($1,$2,'test')",
      [member, home],
    )
    await db.query('insert into bytovka.devices values($1,$2)', [user, member])
  }
  return { home, users }
}
const transition = async (home, ticket, op) =>
  (
    await db.query('select public.bytovka_food_attempt($1,$2,$3) as data', [
      home,
      ticket,
      op,
    ])
  ).rows[0].data
async function invoke(user, payload = { action: 'status' }) {
  const res = await handler(
    new Request('https://edge.invalid', {
      method: 'POST',
      headers: { authorization: user ? 'Bearer ' + user : '' },
      body: JSON.stringify(payload),
    }),
  )
  return { status: res.status, ...(await res.json()) }
}
function transport(t, provider, intercept) {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const data = JSON.parse(init.body)
    const override = await intercept?.(url, data)
    if (override) return override
    if (url.endsWith('/bytovka_food_quota')) {
      assert.equal(init.headers.apikey, 'test-public')
      const user = init.headers.authorization.slice(7)
      const result = await db.transaction(async (tx) => {
        await tx.exec('set local role authenticated')
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
          user,
        ])
        return (await tx.query('select public.bytovka_food_quota() as data'))
          .rows[0].data
      })
      return Response.json(result)
    }
    if (url.endsWith('/bytovka_food_attempt')) {
      assert.equal(init.headers.authorization, 'Bearer test-service')
      return Response.json(
        await transition(data.family, data.ticket, data.operation),
      )
    }
    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(data.store, false)
    assert.equal(data.text.format.strict, true)
    return provider(data)
  })
}
test('membership, disabled assistant and invalid photos cannot spend quota', async (t) => {
  const { users, home } = await family()
  transport(t, () => assert.fail('provider called'))
  assert.equal((await invoke('', photo)).status, 401)
  assert.equal((await invoke(randomUUID(), photo)).status, 403)
  env.BYTOVKA_AI_ENABLED = 'false'
  try {
    assert.equal((await invoke(users[0])).enabled, false)
    assert.match((await invoke(users[0], dish)).error, /выключены/)
  } finally {
    env.BYTOVKA_AI_ENABLED = 'true'
  }
  for (const images of [
    [],
    [photo.images[0], 'bad'],
    Array(7).fill(photo.images[0]),
  ])
    assert.equal(
      (await invoke(users[0], { action: 'photo', images })).status,
      400,
    )
  assert.equal((await invoke(users[0])).quota.remaining, 100)
  assert.equal(
    (
      await db.query(
        'select count(*)::int as n from bytovka.food_attempts where home_id=$1',
        [home],
      )
    ).rows[0].n,
    0,
  )
})
test('the hundredth place is shared across two members and modes, but not across houses', async (t) => {
  const { home, users } = await family(),
    other = await family()
  await db.query(
    "insert into bytovka.food_usage values($1,(now() at time zone 'UTC')::date,99)",
    [home],
  )
  let calls = 0
  transport(t, (p) => {
    calls++
    const content = p.input[0].content
    if (content[0].type === 'input_image') {
      assert.equal(content.length, 2)
      return produce({ names: ['Лук', 'Лук'] })
    }
    return produce({
      title: 'Суп',
      steps: 'Сварить.',
      items: [{ name: 'Лук', qty: 1, unit: 'шт' }],
    })
  })
  const results = await Promise.all([
    invoke(users[0], photo),
    invoke(users[1], dish),
  ])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 429])
  assert.equal(calls, 1)
  for (const user of users)
    assert.equal((await invoke(user)).quota.remaining, 0)
  assert.equal((await invoke(users[1], dish)).status, 429)
  assert.equal(calls, 1)
  const r = await invoke(other.users[0], photo)
  assert.deepEqual(r.names, ['Лук'])
  assert.equal(r.quota.remaining, 99)
  assert.equal(
    new Date(r.quota.resetAt).toISOString().slice(11),
    '00:00:00.000Z',
  )
})
test('timeouts, provider and parsing failures release only their own reservation; RPC errors are distinct', async (t) => {
  const { users, home } = await family()
  let mode = 'timeout',
    providerCalls = 0
  transport(
    t,
    () => {
      providerCalls++
      if (mode === 'timeout') throw new Error('timeout')
      if (mode === 'provider') return new Response(null, { status: 500 })
      if (mode === 'invalid') return new Response('invalid JSON')
      if (mode === 'content') return produce({ names: [42] })
      return produce({ names: [] })
    },
    (url, d) =>
      (mode === 'rpc' && url.endsWith('_quota')) ||
      (mode === 'reserve' && d.operation === 'reserve')
        ? new Response(null, { status: 503 })
        : null,
  )
  for (mode of ['timeout', 'provider', 'invalid', 'content']) {
    const r = await invoke(users[0], photo)
    assert.equal(r.status, 502)
    assert.equal(r.quota.remaining, 100)
  }
  mode = 'ok'
  assert.equal((await invoke(users[0], photo)).quota.remaining, 99)
  const attempts = (
    await db.query(
      'select state,token from bytovka.food_attempts where home_id=$1',
      [home],
    )
  ).rows
  for (const row of attempts)
    assert.equal(
      (await transition(home, row.token, 'release')).quota.remaining,
      99,
    )
  for (mode of ['rpc', 'reserve']) {
    const r = await invoke(users[0], photo)
    assert.equal(r.status, 503)
    assert.match(r.error, /проверить лимит/)
  }
  assert.equal(providerCalls, 5)
})
test('new UTC day, duplicate finalization, expired leases and restricted mutation RPC', async () => {
  const { home } = await family(),
    old = randomUUID(),
    current = randomUUID()
  await transition(home, old, 'reserve')
  await db.query(
    'update bytovka.food_attempts set usage_day=usage_day-1 where home_id=$1',
    [home],
  )
  await db.query(
    'update bytovka.food_usage set usage_day=usage_day-1,requests=99 where home_id=$1',
    [home],
  )
  assert.equal(
    (await db.query('select bytovka.food_quota_at($1,now()) as q', [home]))
      .rows[0].q.remaining,
    100,
  )
  assert.equal((await transition(home, current, 'reserve')).quota.remaining, 99)
  assert.equal((await transition(home, old, 'release')).quota.remaining, 99)
  assert.equal((await transition(home, current, 'charge')).quota.remaining, 99)
  assert.equal((await transition(home, current, 'charge')).quota.remaining, 99)
  const expired = randomUUID()
  await transition(home, expired, 'reserve')
  await db.query(
    "update bytovka.food_attempts set expires_at=now()-interval '1 second' where token=$1",
    [expired],
  )
  const result = await transition(home, expired, 'charge')
  assert.equal(result.state, 'released')
  assert.equal(result.quota.remaining, 99)
  assert.equal(
    (
      await db.query(
        "select has_function_privilege('authenticated','public.bytovka_food_attempt(uuid,uuid,text)','execute') as allowed",
      )
    ).rows[0].allowed,
    false,
  )
})

test('the previous four debits carry forward and settling yesterday cannot charge today', async () => {
  const { home } = await family(),
    old = randomUUID()
  await db.query(
    "insert into bytovka.food_usage values($1,(now() at time zone 'UTC')::date,4)",
    [home],
  )
  assert.equal(
    (await db.query('select bytovka.food_quota_at($1,now()) as q', [home]))
      .rows[0].q.remaining,
    96,
  )
  await transition(home, old, 'reserve')
  await db.query(
    'update bytovka.food_attempts set usage_day=usage_day-1 where token=$1',
    [old],
  )
  await db.query(
    'update bytovka.food_usage set usage_day=usage_day-1 where home_id=$1',
    [home],
  )
  assert.equal((await transition(home, old, 'charge')).quota.remaining, 100)
})

test('lost charge acknowledgements use the same receipt and never discard a charged response', async (t) => {
  const { home, users } = await family()
  let calls = 0,
    charges = 0
  transport(
    t,
    () => {
      calls++
      return produce({ names: ['Лук'] })
    },
    async (url, data) => {
      if (url.endsWith('_attempt') && data.operation === 'charge') {
        charges++
        await transition(data.family, data.ticket, 'charge')
        throw Error('test response lost')
      }
    },
  )
  const r = await invoke(users[0], photo)
  assert.deepEqual(r.names, ['Лук'])
  assert.equal(r.quota.remaining, 99)
  assert.equal(calls, 1)
  assert.equal(charges, 2)
  assert.equal(
    (
      await db.query(
        'select requests from bytovka.food_usage where home_id=$1',
        [home],
      )
    ).rows[0].requests,
    1,
  )
})
