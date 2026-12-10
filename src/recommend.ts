import { key, type Home, type Ingredient, type Product } from './domain.ts'
import { offerSize, verifyQuantity, type Offer } from './purchase.ts'

export function purchaseHistory(home: Home, item: Ingredient) {
  const ids = new Set<string>()
  for (const delivery of [...(home.deliveries ?? [])].reverse()) {
    for (const row of delivery.items)
      if (row.received > 0 && row.productId && key(row) === key(item))
        ids.add(row.productId)
  }
  return ids
}

const words = (value: string) =>
  value
    .toLocaleLowerCase('ru')
    .replaceAll('ё', 'е')
    .match(/[а-яa-z0-9]+/gu) ?? []
const stem = (word: string) =>
  word.startsWith('греч')
    ? 'греч'
    : word.length < 4
      ? word
      : word.replace(/(?:ый|ой|ая|ые|ие|ов|ей|а|и|ы|о|е|у)$/u, '')
function relevant(name: string, query: string) {
  const tokens = words(name).map(stem)
  const wanted = words(query)
    .filter((w) => w.length > 1)
    .map(stem)
  if (!wanted.length || !wanted.every((w) => tokens.includes(w))) return false
  // A flavour or ingredient mentioned later does not identify the product being sold.
  const primary = tokens[0]
  const grain = wanted.some((w) =>
    /^(греч|рис|пшен|овсян|перлов|булгур)/u.test(w),
  )
  const compatibleType =
    wanted.includes(primary) || (primary === 'круп' && grain)
  const processed =
    /^(?:сушен|вялен|консерв|маринов|растворим|обжарен|готов|десерт|печень|напиток|хлопь|пюре|батончик)/u
  if (tokens.some((t) => processed.test(t) && !wanted.includes(t))) return false
  return compatibleType
}

export function rankOffers(
  item: Ingredient,
  offers: Offer[],
  history: Set<string>,
  query = item.name,
) {
  const entries = offers
    .filter((o) => o.available !== false && o.stock !== 0)
    .map((offer) => {
      const size = offerSize(offer)
      const compatible = !offer.weighted && size?.unit === item.unit
      const packs = compatible ? Math.ceil(item.qty / size.qty - 1e-6) : 0
      const surplus = compatible ? Math.max(0, packs * size.qty - item.qty) : 0
      const oversized =
        compatible &&
        size.qty >= item.qty * 10 &&
        surplus >= (item.unit === 'шт' ? 10 : 1000)
      const bought = history.has(offer.id)
      let eligible =
        compatible &&
        !oversized &&
        offer.price != null &&
        offer.price > 0 &&
        (bought || relevant(offer.name, query))
      if (eligible) {
        try {
          verifyQuantity(packs, offer)
        } catch {
          eligible = false
        }
      }
      const votes = Math.max(0, offer.ratingCount ?? 0)
      const rating = ((offer.rating ?? 4) * votes + 4 * 30) / (votes + 30)
      const total = packs * (offer.price ?? 0)
      const waste = surplus / Math.max(item.qty, 1)
      return { offer, packs, size, bought, eligible, total, waste, rating }
    })
  const floor = Math.min(
    ...entries.filter((e) => e.eligible).map((e) => e.total),
  )
  const score = (e: (typeof entries)[number]) =>
    Math.log1p(e.total / floor) +
    0.55 * Math.log1p(e.waste) +
    0.55 * (5 - e.rating)
  return entries.sort(
    (a, b) =>
      Number(b.eligible) - Number(a.eligible) ||
      Number(b.bought) - Number(a.bought) ||
      (a.eligible && b.eligible
        ? score(a) - score(b)
        : Number(relevant(b.offer.name, query)) -
          Number(relevant(a.offer.name, query))) ||
      a.offer.id.localeCompare(b.offer.id, 'en', { numeric: true }),
  )
}

export function recommendedProduct(
  entry: ReturnType<typeof rankOffers>[number],
  store: string,
  query: string,
): Product {
  const { offer, packs, size } = entry
  return {
    id: offer.id,
    name: offer.name,
    price: offer.price,
    store,
    packs,
    packSize: size,
    autoPacks: true,
    source: 'auto',
    query,
  }
}
