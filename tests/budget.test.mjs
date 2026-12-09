import test from 'node:test'
import assert from 'node:assert/strict'
import { budget, digest } from '../supabase/functions/household-budget/core.ts'

function fixture() {
  let c = {
    owner: true,
    selected: null,
    tokenTag: null,
    shared: false,
    approvedTotal: null,
    version: 0,
  }
  const rows = [
    {
      id: 'one',
      name: 'A',
      type: 'ACCOUNT_TYPE_DEBIT',
      money: [{ currency: 'rub', units: '1', nano: 500000000 }],
    },
    { id: 'two', name: 'B', type: 5, money: [{ currency: 'rub', units: '2' }] },
  ]
  const source = {
    tag: 'mock-token-1',
    accounts: async () => rows,
    context: async () => ({ ...c }),
    save: async (expected, next) => {
      assert.equal(expected, c.version)
      c = { ...c, ...next, version: c.version + 1 }
      return c.version
    },
  }
  const run = (action, data = {}) =>
    budget({ action, expected: c.version, ...data }, source)
  return {
    source,
    run,
    change: (v) => {
      c = { ...c, ...v }
    },
    choose: async (index) => {
      const a = await run('options')
      return run('select', { selection: a.options[index].key })
    },
  }
}
test('owner sees balances when choosing an account and can switch accounts', async () => {
  const f = fixture()
  const options = await f.run('options')
  assert.equal(options.options.length, 2)
  assert.deepEqual(options.options.map(({ amount }) => amount), [150, 200])
  await f.choose(0)
  assert.equal((await f.run('check', { total: 151 })).enough, false)
  await f.choose(1)
  assert.equal((await f.run('check', { total: 151 })).enough, true)
  assert.equal(
    (await f.run('check', { total: null, reveal: true })).amount,
    200,
  )
  assert.equal((await f.run('check', { total: null })).enough, null)
  assert.equal('amount' in (await f.run('check', { total: 150 })), false)
  await f.run('disconnect')
  await assert.rejects(f.run('check'), /select_account/)
})
test('a new token requires an explicit validated account selection, revoked tokens give no balance', async () => {
  const f = fixture()
  await f.choose(0)
  f.source.tag = await digest('replacement')
  assert.equal((await f.run('state')).linked, false)
  await assert.rejects(f.run('check'), /select_account/)
  assert.equal((await f.run('options')).options[0].previous, true)
  await f.choose(0)
  f.source.accounts = async () => {
    throw new Error('unavailable')
  }
  await assert.rejects(f.run('check'), /unavailable/)
})
test('a response for a superseded selection is discarded', async () => {
  const f = fixture()
  await f.choose(0)
  const read = f.source.accounts
  f.source.accounts = async () => {
    const rows = await read()
    f.change({ version: 2, selected: 'two' })
    return rows
  }
  await assert.rejects(f.run('check'), /changed/)
})
test('household comparisons expose only the owner-approved total and require sharing', async () => {
  const f = fixture()
  await f.choose(0)
  await f.run('share', { share: true })
  await f.run('check', { total: 140 })
  f.change({ owner: false })
  const member = await f.run('check', { total: 140, reveal: true })
  assert.equal(member.enough, true)
  assert.equal('amount' in member, false)
  await assert.rejects(f.run('check', { total: 141 }), /await_owner/)
  await assert.rejects(f.run('options'), /forbidden/)
  await assert.rejects(f.run('share', { share: true }), /forbidden/)
  f.change({ shared: false })
  await assert.rejects(f.run('check', { total: 140 }), /select_account/)
  f.source.context = async () => null
  await assert.rejects(f.run('state'), /membership_required/)
})
