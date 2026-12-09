const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (obj: unknown, status = 200) =>
  Response.json(obj, {
    status,
    headers: { ...cors, 'Cache-Control': 'no-store' },
  })
async function json(url: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
  })
  if (!res.ok) throw Error('Поставщик вернул HTTP ' + res.status)
  const raw = await res.text()
  if (res.headers.get('content-type')?.includes('text/event-stream')) {
    const line = raw.split('\n').find((l) => l.startsWith('data:'))
    if (!line) throw Error('Получен неполный ответ магазина')
    return JSON.parse(line.slice(5))
  }
  return JSON.parse(raw)
}
async function tool(host: string, name: string, args: object) {
  const r = await json(host, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(host === 'https://mcp.vkusvill.ru/mcp'
        ? { 'MCP-Protocol-Version': '2025-11-25' }
        : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  })
  if (!r.result || r.result.isError)
    throw Error('Магазин не смог выполнить запрос')
  return r.result
}
function safeUrl(raw: unknown, root: string) {
  try {
    const u = new URL(String(raw))
    if (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      (u.hostname === root || u.hostname.endsWith('.' + root))
    )
      return u.href
  } catch {}
  return ''
}
async function countFailure(source: 'lenta' | 'vkusvill') {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!key) return
  await fetch(
    Deno.env.get('SUPABASE_URL') + '/rest/v1/rpc/bytovka_provider_failed',
    {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ source }),
      signal: AbortSignal.timeout(1000),
    },
  ).catch(() => {})
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Требуется POST' }, 405)
  const auth = req.headers.get('authorization') || ''
  if (!auth.startsWith('Bearer '))
    return reply({ error: 'Войдите в семью' }, 401)
  const membership = await fetch(
    Deno.env.get('SUPABASE_URL') + '/rest/v1/rpc/bytovka_read',
    {
      method: 'POST',
      headers: {
        Authorization: auth,
        apikey: Deno.env.get('SUPABASE_ANON_KEY')!,
        'Content-Type': 'application/json',
      },
      body: '{}',
    },
  )
  if (!membership.ok || !(await membership.json())?.home)
    return reply({ error: 'Нужно приглашение в семью' }, 403)
  let source: 'lenta' | 'vkusvill' | undefined
  try {
    const b = await req.json(),
      q = String(b.q || '')
        .trim()
        .slice(0, 90),
      store = String(b.store || '')
    if (b.action === 'recipes') source = 'vkusvill'
    if (['nearest', 'products', 'unit', 'product', 'cart'].includes(b.action))
      source = 'lenta'
    if (b.action === 'nearest') {
      const byLocation =
        Number.isFinite(b.lat) &&
        Number.isFinite(b.lon) &&
        Math.abs(b.lat) <= 90 &&
        Math.abs(b.lon) <= 180
      const nearAddress = String(b.nearAddress || '')
        .trim()
        .slice(0, 240)
      if (!byLocation && !nearAddress && (!q || !String(b.city || '').trim()))
        return reply({ error: 'Укажите город и улицу.' }, 400)
      const address =
        nearAddress ||
        [
          String(b.city || '')
            .trim()
            .slice(0, 80),
          q,
        ]
          .filter(Boolean)
          .join(', ')
      const result = await tool(
        'https://mcp.lenta.com/mcp',
        'storefront_resolve_store',
        byLocation ? { latitude: b.lat, longitude: b.lon } : { address },
      )
      const response = JSON.parse(result.content[0].text)
      if (!response.ok)
        return reply({ error: 'Адрес не найден. Уточните город и улицу.' }, 422)
      return reply({
        addressUsed: response.data?.addressUsed,
        stores: (response.data?.hubs || [])
          .filter(
            (hub: any) =>
              /^\d{1,8}$/.test(String(hub.aliasId)) &&
              hub.address &&
              !['alco', 'zoo'].includes(hub.format),
          )
          .sort(
            (a: any, b: any) =>
              (a.distance ?? Infinity) - (b.distance ?? Infinity),
          )
          .map((hub: any) => ({
            id: String(hub.aliasId),
            name: String(hub.name || hub.address),
            address: String(hub.address),
            format: hub.format,
            distance: hub.distance,
          })),
      })
    }
    if (b.action === 'products' && q && /^\d{1,8}$/.test(store)) {
      const url = new URL('https://integration.api.lenta.com/catalog/v1/items')
      url.search = new URLSearchParams({
        stores: store,
        channel: 'lo',
        retailBrand: 'lo',
        query: q,
        limit: '8',
        offset: '0',
      }).toString()
      const r = await json(url.href)
      return reply({
        items: (r.items || []).map((x: any) => ({
          id: String(x.id),
          name: x.name,
          price: x.prices?.price ?? null,
          weight: x.weight?.net ?? null,
          package: x.weight?.package ?? null,
          weighted: !!x.isWeight,
        })),
      })
    }
    if (
      (b.action === 'unit' || b.action === 'product') &&
      /^\d{1,8}$/.test(store) &&
      /^\d{1,12}$/.test(String(b.id))
    ) {
      const r = await tool(
        'https://mcp.lenta.com/mcp',
        'storefront_product_details',
        { id: Number(b.id), storeId: Number(store), channel: 'lo' },
      )
      const item = JSON.parse(r.content[0].text)?.data?.item,
        limit = item?.saleLimit
      if (b.action === 'product') {
        if (!item || String(item.id) !== String(b.id))
          return reply({ item: null })
        return reply({
          item: {
            id: String(item.id),
            name: item.name,
            package: item.package || '',
            price: Number.isFinite(item.price)
              ? Math.round(item.price * 100)
              : null,
            weighted: !!item.isWeight,
            available: typeof item.stock === 'number' ? item.stock > 0 : null,
            stock: typeof item.stock === 'number' ? item.stock : null,
            step: limit?.step ?? 1,
            min: limit?.min ?? 1,
            max: limit?.max ?? 1000,
          },
        })
      }
      if (!limit || !Number.isInteger(limit.step) || limit.step < 1)
        return reply(
          { error: 'Шаг продажи уточняется в приложении Ленты' },
          422,
        )
      return reply({
        step: limit.step,
        min: Math.max(limit.min || limit.step, limit.step),
        max: limit.max || 1000,
      })
    }
    if (b.action === 'recipes' && q) {
      const r = await tool('https://mcp.vkusvill.ru/mcp', 'vkusvill_recipes', {
        q,
        page: 1,
        sort: 'popularity',
        id_feature_filter: 0,
        id_cooking_time_filter: 0,
        id_cooking_method_filter: 0,
        id_complexity_filter: 0,
        id_category_filter: 0,
        id_exclude_allergens_filter: b.lactoseFree === true ? [305748] : [],
      })
      const d = JSON.parse(r.content[0].text)
      return reply({
        items: (d.data?.items || []).slice(0, 12).map((x: any) => ({
          id: x.id,
          name: x.name,
          url: safeUrl(x.url, 'vkusvill.ru'),
          image: safeUrl(x.image, 'vkusvill.ru'),
          description:
            typeof x.description === 'string'
              ? x.description.slice(0, 1500)
              : '',
          portions: x.portions,
          ingredients: x.ingredients,
          steps: x.steps,
        })),
      })
    }
    if (
      b.action === 'cart' &&
      Array.isArray(b.items) &&
      b.items.length > 0 &&
      b.items.length <= 100 &&
      b.items.every(
        (x: any) =>
          /^\d{1,12}$/.test(String(x.id)) &&
          Number.isInteger(x.quantity) &&
          x.quantity > 0 &&
          x.quantity <= 1000,
      )
    ) {
      const r = await tool(
        'https://mcp.lenta.com/mcp',
        'storefront_cart_link_create',
        {
          items: b.items.map((x: any) => ({
            id: Number(x.id),
            quantity: x.quantity,
          })),
        },
      )
      const data = JSON.parse(r.content[0].text)
      const url = safeUrl(data?.data?.link, 'lenta.com')
      if (!data.ok || !url) {
        await countFailure('lenta')
        return reply({ error: 'Лента не вернула ссылку на корзину' }, 502)
      }
      return reply({ url })
    }
    return reply({ error: 'Проверьте параметры запроса' }, 400)
  } catch {
    if (source) await countFailure(source)
    return reply(
      { error: 'Магазин сейчас недоступен. Список покупок сохранён в семье.' },
      502,
    )
  }
})
