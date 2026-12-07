// Trust the Russian Trusted Root CA only for the certified T-Invest production host.
// Fingerprint (SHA-256): D26D2D0231B7C39F92CC738512BA54103519E4405D68B5BD703E9788CA8ECF31.
const bankRoot =
  '-----BEGIN CERTIFICATE-----\nMIIFwjCCA6qgAwIBAgICEAAwDQYJKoZIhvcNAQELBQAwcDELMAkGA1UEBhMCUlUx\nPzA9BgNVBAoMNlRoZSBNaW5pc3RyeSBvZiBEaWdpdGFsIERldmVsb3BtZW50IGFu\nZCBDb21tdW5pY2F0aW9uczEgMB4GA1UEAwwXUnVzc2lhbiBUcnVzdGVkIFJvb3Qg\nQ0EwHhcNMjIwMzAxMjEwNDE1WhcNMzIwMjI3MjEwNDE1WjBwMQswCQYDVQQGEwJS\nVTE/MD0GA1UECgw2VGhlIE1pbmlzdHJ5IG9mIERpZ2l0YWwgRGV2ZWxvcG1lbnQg\nYW5kIENvbW11bmljYXRpb25zMSAwHgYDVQQDDBdSdXNzaWFuIFRydXN0ZWQgUm9v\ndCBDQTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAMfFOZ8pUAL3+r2n\nqqE0Zp52selXsKGFYoG0GM5bwz1bSFtCt+AZQMhkWQheI3poZAToYJu69pHLKS6Q\nXBiwBC1cvzYmUYKMYZC7jE5YhEU2bSL0mX7NaMxMDmH2/NwuOVRj8OImVa5s1F4U\nzn4Kv3PFlDBjjSjXKVY9kmjUBsXQrIHeaqmUIsPIlNWUnimXS0I0abExqkbdrXbX\nYwCOXhOO2pDUx3ckmJlCMUGacUTnylyQW2VsJIyIGA8V0xzdaeUXg0VZ6ZmNUr5Y\nBer/EAOLPb8NYpsAhJe2mXjMB/J9HNsoFMBFJ0lLOT/+dQvjbdRZoOT8eqJpWnVD\nU+QL/qEZnz57N88OWM3rabJkRNdU/Z7x5SFIM9FrqtN8xewsiBWBI0K6XFuOBOTD\n4V08o4TzJ8+Ccq5XlCUW2L48pZNCYuBDfBh7FxkB7qDgGDiaftEkZZfApRg2E+M9\nG8wkNKTPLDc4wH0FDTijhgxR3Y4PiS1HL2Zhw7bD3CbslmEGgfnnZojNkJtcLeBH\nBLa52/dSwNU4WWLubaYSiAmA9IUMX1/RpfpxOxd4Ykmhz97oFbUaDJFipIggx5sX\nePAlkTdWnv+RWBxlJwMQ25oEHmRguNYf4Zr/Rxr9cS93Y+mdXIZaBEE0KS2iLRqa\nOiWBki9IMQU4phqPOBAaG7A+eP8PAgMBAAGjZjBkMB0GA1UdDgQWBBTh0YHlzlpf\nBKrS6badZrHF+qwshzAfBgNVHSMEGDAWgBTh0YHlzlpfBKrS6badZrHF+qwshzAS\nBgNVHRMBAf8ECDAGAQH/AgEEMA4GA1UdDwEB/wQEAwIBhjANBgkqhkiG9w0BAQsF\nAAOCAgEAALIY1wkilt/urfEVM5vKzr6utOeDWCUczmWX/RX4ljpRdgF+5fAIS4vH\ntmXkqpSCOVeWUrJV9QvZn6L227ZwuE15cWi8DCDal3Ue90WgAJJZMfTshN4OI8cq\nW9E4EG9wglbEtMnObHlms8F3CHmrw3k6KmUkWGoa+/ENmcVl68u/cMRl1JbW2bM+\n/3A+SAg2c6iPDlehczKx2oa95QW0SkPPWGuNA/CE8CpyANIhu9XFrj3RQ3EqeRcS\nAQQod1RNuHpfETLU/A2gMmvn/w/sx7TB3W5BPs6rprOA37tutPq9u6FTZOcG1Oqj\nC/B7yTqgI7rbyvox7DEXoX7rIiEqyNNUguTk/u3SZ4VXE2kmxdmSh3TQvybfbnXV\n4JbCZVaqiZraqc7oZMnRoWrXRG3ztbnbes/9qhRGI7PqXqeKJBztxRTEVj8ONs1d\nWN5szTwaPIvhkhO3CO5ErU2rVdUr89wKpNXbBODFKRtgxUT70YpmJ46VVaqdAhOZ\nD9EUUn4YaeLaS8AjSF/h7UkjOibNc4qVDiPP+rkehFWM66PVnP1Msh93tc+taIfC\nEYVMxjh8zNbFuoc7fzvvrFILLe7ifvEIUqSVIC/AzplM/Jxw7buXFeGP1qVCBEHq\n391d/9RAfaZ12zkwFsl+IKwE/OZxW8AHa9i1p4GO0YSNuczzEm4=\n-----END CERTIFICATE-----'
const common = {
  Accept: 'application/json, text/event-stream',
  'Content-Type': 'application/json',
}
const rpc = (method: string, params: unknown) => ({
  jsonrpc: '2.0',
  id: 1,
  method,
  params,
})
const recipeArgs = {
  q: 'гречка',
  page: 1,
  sort: 'popularity',
  id_feature_filter: 0,
  id_cooking_time_filter: 0,
  id_cooking_method_filter: 0,
  id_complexity_filter: 0,
  id_category_filter: 0,
  id_exclude_allergens_filter: [],
}
function safeError(e: unknown): string {
  const err = e as Error & { code?: string; cause?: Error }
  const msg = [err?.name, err?.message, err?.cause?.message]
    .join(' ')
    .toLowerCase()
  if (
    /unknown.?issuer|unable to verify|certificate|cert_|self.signed/.test(msg)
  )
    return 'tls_certificate_untrusted'
  if (/not supported|not implemented|not available|unsupported/.test(msg))
    return 'runtime_unsupported'
  if (/timeout|timed out/.test(msg)) return 'timeout'
  if (/dns|resolve|lookup/.test(msg)) return 'dns_error'
  if (err?.code && /^[A-Z0-9_]+$/.test(err.code)) return err.code
  return 'connection_error'
}
async function denoBank(token?: string): Promise<Check> {
  const start = performance.now(),
    service = token ? 'tbank.debit_balance' : 'tbank.tls_scoped'
  let client
  try {
    client = Deno.createHttpClient({ caCerts: [bankRoot] })
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    }
    if (token) headers.Authorization = 'Bearer ' + token
    const response = await fetch(
      'https://invest-public-api.tbank.ru/rest/tinkoff.public.invest.api.contract.v1.UsersService/GetBankAccounts',
      {
        client,
        method: 'POST',
        headers,
        body: '{}',
        redirect: 'error',
        signal: AbortSignal.timeout(9000),
      },
    )
    let result = 'http_error'
    if (!token && [401, 403].includes(response.status))
      result = 'reachable_auth_required'
    if (response.ok) {
      const v = await response.json()
      const list = v.bankAccounts ?? v.bank_accounts
      result =
        Array.isArray(list) &&
        list.some(
          (a) =>
            ['ACCOUNT_TYPE_DEBIT', 5].includes(a.type) &&
            a.money?.some(
              (m) =>
                m.currency?.toLowerCase() === 'rub' &&
                ('units' in m || 'nano' in m),
            ),
        )
          ? 'ok'
          : 'no_debit_rub_balance'
    } else await response.body?.cancel()
    return {
      service,
      result,
      http: response.status,
      elapsed_ms: Math.round(performance.now() - start),
    }
  } catch (e) {
    return {
      service,
      result: safeError(e),
      elapsed_ms: Math.round(performance.now() - start),
    }
  } finally {
    client?.close()
  }
}
type Check = {
  service: string
  result: string
  http?: number
  elapsed_ms: number
}
async function check(
  service: string,
  url: string,
  init: RequestInit,
  validate: (value: any) => boolean,
): Promise<Check> {
  const began = performance.now()
  const finish = (result: string, http?: number) => ({
    service,
    result,
    http,
    elapsed_ms: Math.round(performance.now() - began),
  })
  try {
    const response = await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(9000),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return finish(
        response.status === 401 && service.endsWith('.gateway')
          ? 'reachable_auth_required'
          : 'http_error',
        response.status,
      )
    }
    const text = await response.text()
    const value = response.headers
      .get('content-type')
      ?.includes('text/event-stream')
      ? JSON.parse(
          text
            .split('\n')
            .find((l) => l.startsWith('data:'))!
            .slice(5),
        )
      : JSON.parse(text)
    return finish(
      validate(value) ? 'ok' : 'unexpected_response',
      response.status,
    )
  } catch (e) {
    return finish(
      e instanceof DOMException &&
        ['TimeoutError', 'AbortError'].includes(e.name)
        ? 'timeout'
        : e instanceof SyntaxError
          ? 'unexpected_response'
          : safeError(e),
    )
  }
}
const operatorId = '__TEST_USER__'
Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response(null, { status: 405 })
  const authorization = req.headers.get('Authorization') || ''
  if (!authorization.startsWith('Bearer '))
    return new Response(null, { status: 403 })
  const auth = await fetch(Deno.env.get('SUPABASE_URL') + '/auth/v1/user', {
    headers: { authorization, apikey: Deno.env.get('SUPABASE_ANON_KEY')! },
  })
  if (!auth.ok || (await auth.json()).id !== operatorId)
    return new Response(null, { status: 403 })
  const body = (value: unknown) => ({
    method: 'POST',
    headers: common,
    body: JSON.stringify(value),
  })
  const results = await Promise.all([
    check(
      'lenta.catalog',
      'https://integration.api.lenta.com/catalog/v1/items?stores=71&channel=lo&retailBrand=lo&query=%D1%80%D0%B8%D1%81&limit=1&offset=0',
      {},
      (v) => Array.isArray(v.items) && v.items.length > 0,
    ),
    check(
      'lenta.cart_tool',
      'https://mcp.lenta.com/mcp',
      body(rpc('tools/list', {})),
      (v) =>
        v.result?.tools?.some(
          (t: any) => t.name === 'storefront_cart_link_create',
        ),
    ),
    check(
      'vkusvill.recipes',
      'https://mcp.vkusvill.ru/mcp',
      {
        ...body(
          rpc('tools/call', {
            name: 'vkusvill_recipes',
            arguments: recipeArgs,
          }),
        ),
        headers: { ...common, 'MCP-Protocol-Version': '2025-11-25' },
      },
      (v) =>
        !v.result?.isError &&
        JSON.parse(v.result.content[0].text)?.data?.items?.length > 0,
    ),
    check('openai.gateway', 'https://api.openai.com/v1/models', {}, () => true),
    denoBank(),
    check(
      'tbank.gateway',
      'https://invest-public-api.tbank.ru/rest/tinkoff.public.invest.api.contract.v1.UsersService/GetBankAccounts',
      body({}),
      () => true,
    ),
  ])
  if (req.headers.get('X-Check-Scope') === 'accounts') {
    const bank = Deno.env.get('BYTOVKA_TINVEST_TOKEN'),
      openai = Deno.env.get('BYTOVKA_OPENAI_KEY')
    if (bank) results.push(await denoBank(bank))
    if (openai)
      results.push(
        await check(
          'openai.models',
          'https://api.openai.com/v1/models',
          { headers: { Authorization: 'Bearer ' + openai } },
          (v) => Array.isArray(v.data) && v.data.length > 0,
        ),
      )
  }
  return Response.json(
    {
      region: Deno.env.get('SB_REGION') || null,
      checked_at: new Date().toISOString(),
      results,
    },
    { headers: { 'cache-control': 'no-store' } },
  )
})
