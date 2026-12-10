import { type Home, type Ingredient } from './domain'
import { type Offer } from './purchase'
import { purchaseHistory, rankOffers } from './recommend'

import { db } from './backend'
export async function shopApi(action: string, data: Record<string, unknown>) {
  const { data: result, error } = await db.functions.invoke(
    'household-catalog',
    { body: { action, ...data } },
  )
  if (error || result?.error) {
    const details =
      error?.context instanceof Response
        ? await error.context.json().catch(() => null)
        : null
    throw Error(
      result?.error ||
        details?.error ||
        'Магазин временно не отвечает. Попробуйте позже.',
    )
  }
  return result
}

export async function searchRanked(
  home: Home,
  item: Ingredient,
  store: string,
  query: string,
) {
  const result = await shopApi('products', { store, q: query })
  const offers: Offer[] = result.items ?? []
  const history = purchaseHistory(home, item)
  if (query === item.name && history.size) {
    const missing = [...history]
      .filter((id) => !offers.some((x) => x.id === id))
      .slice(0, 3)
    const past = await Promise.all(
      missing.map((id) =>
        shopApi('product', { store, id })
          .then((r) => r.item)
          .catch(() => null),
      ),
    )
    offers.push(...past.filter(Boolean))
  }
  return rankOffers(item, offers, history, query)
}

export async function findChoices(
  home: Home,
  item: Ingredient,
  store: string,
  query: string,
  alternatives: string[],
) {
  let fallback:
    | { query: string; ranked: ReturnType<typeof rankOffers> }
    | undefined
  for (const q of new Set([query, ...alternatives])) {
    const ranked = await searchRanked(home, item, store, q)
    if (ranked[0]?.eligible) return { query: q, ranked }
    if (!fallback && ranked.length) fallback = { query: q, ranked }
  }
  return fallback ?? { query, ranked: [] }
}
