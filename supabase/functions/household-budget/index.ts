import { bankRoot } from './bankRoot.ts'
import { budget, BudgetError, digest, type Context } from './core.ts'
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, apikey, x-client-info, content-type',
  'Cache-Control': 'no-store',
}
async function call<T>(
  endpoint: string,
  method: string,
  key: string,
  authorization: string,
  body?: unknown,
): Promise<T> {
  const base = Deno.env.get('SUPABASE_URL')!
  const res = await fetch(base + endpoint, {
    method,
    headers: {
      apikey: key,
      Authorization: authorization,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(7000),
  })
  if (!res.ok) {
    if (endpoint === '/auth/v1/user') throw new BudgetError('sign_in', 401)
    if (res.status === 400 && (await res.text()).includes('revision_conflict'))
      throw new BudgetError('changed', 409)
    throw new BudgetError('unavailable', 503)
  }
  return res.json()
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return new Response(null, { headers, status: 405 })
  try {
    const auth = req.headers.get('Authorization') || ''
    if (!auth.startsWith('Bearer ')) throw new BudgetError('sign_in', 401)
    const { id } = await call<{ id: string }>(
      '/auth/v1/user',
      'GET',
      Deno.env.get('SUPABASE_ANON_KEY')!,
      auth,
    )
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const rpc = <T>(name: string, args: unknown) =>
      call<T>(
        '/rest/v1/rpc/bytovka_bank_' + name,
        'POST',
        serviceKey,
        'Bearer ' + serviceKey,
        args,
      )
    const token = Deno.env.get('BYTOVKA_TINVEST_TOKEN')
    const input = await req.json().catch(() => null)
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new BudgetError('invalid_request')
    const result = await budget(input, {
      tag: token ? await digest(token) : null,
      context: () => rpc<Context | null>('context', { caller: id }),
      save: (expected, v) =>
        rpc<number>('update', {
          caller: id,
          expected,
          account_key: v.selected,
          secret_tag: v.tokenTag,
          share: v.shared,
          goods_total: v.approvedTotal,
        }),
      accounts: async () => {
        const client = Deno.createHttpClient({ caCerts: [bankRoot] })
        try {
          const response = await fetch(
            'https://invest-public-api.tbank.ru/rest/tinkoff.public.invest.api.contract.v1.UsersService/GetBankAccounts',
            {
              method: 'POST',
              client,
              headers: {
                Authorization: 'Bearer ' + token,
                'Content-Type': 'application/json',
              },
              body: '{}',
              redirect: 'error',
              signal: AbortSignal.timeout(9000),
            },
          )
          if (!response.ok) throw new BudgetError('unavailable', 503)
          const data = await response.json(),
            accounts = data.bankAccounts ?? data.bank_accounts
          if (!Array.isArray(accounts))
            throw new BudgetError('unavailable', 503)
          return accounts
        } finally {
          client.close()
        }
      },
    })
    return Response.json(result, { headers })
  } catch (e) {
    return Response.json(
      { code: e instanceof BudgetError ? e.message : 'unavailable' },
      { headers, status: e instanceof BudgetError ? e.status : 503 },
    )
  }
})
