import {
  addStock,
  key,
  type Home,
  type Ingredient,
  type Product,
} from './domain.ts'

export type PackageSize = { qty: number; unit: string }
type Reservation = { id: string; qty: number }
export type DeliveryItem = Ingredient & {
  productId?: string
  received: number
  manual: number
  planned?: number
  extras?: Reservation[]
  closed?: boolean
  estimated?: boolean
}
export type Delivery = { id: string; items: DeliveryItem[] }
export type Offer = {
  id: string
  name: string
  price: number | null
  image?: string
  url?: string
  regularPrice?: number | null
  discount?: number
  rating?: number
  ratingCount?: number
  brand?: string
  ean?: string
  category?: string
  description?: string
  composition?: string
  nutrition?: string
  package?: string | number | null
  weighted?: boolean
  available?: boolean | null
  stock?: number | null
  step?: number
  min?: number
  max?: number
}
const epsilon = 0.000001
export function packageSize(label: unknown): PackageSize | undefined {
  if (typeof label !== 'string') return
  const text = label.trim().replace(/\u00a0/g, ' ')
  const match = text.match(
    /(?:^|[,\s(])(\d+(?:[.,]\d+)?)\s*(кг|г|мл|л|шт)\.?\s*\)?$/iu,
  )
  if (!match) return
  const prefix = text.slice(0, match.index)
  // Multipacks such as «2 × 250 г» need their total size to be known explicitly.
  if (/[×xх*]\s*$/iu.test(prefix)) return
  const qty = Number(match[1].replace(',', '.')),
    unit = match[2].toLowerCase()
  if (!(qty > 0) || !Number.isFinite(qty)) return
  if (unit === 'кг') return { qty: qty * 1000, unit: 'г' }
  if (unit === 'л') return { qty: qty * 1000, unit: 'мл' }
  return { qty, unit }
}
export function offerSize(offer: Offer) {
  return packageSize(offer.package) ?? packageSize(offer.name)
}
export function orderQuantity(product: Product, item: Ingredient) {
  const size = product.packSize
  return size?.unit === item.unit &&
    size.qty > 0 &&
    !product.weighted &&
    product.autoPacks !== false
    ? Math.max(1, Math.ceil(item.qty / size.qty - epsilon))
    : product.packs
}
export function purchaseRows(home: Home, planned: Ingredient[]) {
  const incoming = new Map<string, number>(),
    reserved = new Map<string, number>()
  for (const d of home.deliveries ?? [])
    for (const r of d.items) {
      if (r.closed || r.qty - r.received < epsilon) continue
      incoming.set(
        key(r),
        (incoming.get(key(r)) ?? 0) +
          Math.max(0, r.qty - r.received - r.manual),
      )
      if (r.extras)
        for (const entry of r.extras)
          reserved.set(entry.id, (reserved.get(entry.id) ?? 0) + entry.qty)
      else incoming.set(key(r), (incoming.get(key(r)) ?? 0) + r.manual)
    }
  const map = new Map<string, Ingredient>()
  for (const i of planned) {
    const qty = Math.max(0, i.qty - (incoming.get(key(i)) ?? 0))
    if (qty > epsilon) map.set(key(i), { ...i, qty })
  }
  for (const i of home.extra.filter((i) => !i.checked)) {
    const qty = i.qty - (reserved.get(i.id) ?? 0)
    if (qty <= epsilon) continue
    const old = map.get(key(i))
    map.set(key(i), {
      ...i,
      alternatives: old?.alternatives ?? i.alternatives,
      qty: (old?.qty ?? 0) + qty,
    })
  }
  return [...map.values()]
}
// Equivalent automatic pack mappings share their rounding surplus. Separate units and manual quantities stay independent.
export function allocateProducts(home: Home, rows: Ingredient[]) {
  const lines = rows.flatMap((item) => {
    const product = home.products?.[key(item)]
    if (
      !product ||
      product.source === 'ordered' ||
      product.store !== home.store
    )
      return []
    return [
      {
        item,
        product,
        packs: orderQuantity(product, item),
        receivedQty: item.qty,
      },
    ]
  })
  const groups = new Map<string, typeof lines>()
  for (const line of lines) {
    const { product, item } = line,
      size = product.packSize
    if (!size || size.unit !== item.unit || product.weighted) continue
    if (product.autoPacks === false) {
      line.receivedQty = line.packs * size.qty
      continue
    }
    const group = JSON.stringify([product.id, size.qty, size.unit])
    const values = groups.get(group) ?? []
    values.push(line)
    groups.set(group, values)
  }
  for (const values of groups.values()) {
    let units = 0,
      allocated = 0
    const size = values[0].product.packSize!.qty
    for (const row of values) {
      units += row.item.qty
      const count = Math.ceil(units / size - epsilon)
      row.packs = count - allocated
      allocated = count
    }
    values[values.length - 1].receivedQty += Math.max(
      0,
      allocated * size - units,
    )
  }
  return lines
}
export function makeDelivery(
  home: Home,
  signature: string,
  rows: Ingredient[],
  includeUnmapped = false,
) {
  if (home.deliveries?.some((d) => d.id === signature)) return
  const reserved = new Map<string, number>()
  for (const d of home.deliveries ?? [])
    for (const row of d.items)
      if (!row.closed)
        for (const e of row.extras ?? [])
          reserved.set(e.id, (reserved.get(e.id) ?? 0) + e.qty)
  const allocations = new Map(
    allocateProducts(home, rows).map((line) => [key(line.item), line]),
  )
  const items = rows
    .filter((item) => includeUnmapped || allocations.has(key(item)))
    .map((item) => {
      const allocation = allocations.get(key(item))
      const receivedQty = allocation?.receivedQty ?? item.qty
      const product = allocation?.product
      let left = Math.min(item.qty, receivedQty)
      const extras: Reservation[] = []
      for (const x of home.extra.filter(
        (i) => !i.checked && key(i) === key(item),
      )) {
        const qty = Math.max(
          0,
          Math.min(x.qty - (reserved.get(x.id) ?? 0), left),
        )
        if (qty > epsilon) {
          extras.push({ id: x.id, qty })
          left -= qty
        }
      }
      return {
        ...item,
        productId: product?.id,
        estimated: product?.weighted || !product?.packSize,
        qty: receivedQty,
        received: 0,
        planned: left,
        manual: extras.reduce((s, e) => s + e.qty, 0),
        extras,
      }
    })
  if (items.length) {
    ;(home.deliveries ??= []).push({ id: signature, items })
    for (const { product } of allocations.values()) product.source = 'ordered'
  }
}
export function receive(
  home: Home,
  deliveryId: string,
  itemKey: string,
  amount: number,
  expected?: number,
) {
  const row = home.deliveries
    ?.find((d) => d.id === deliveryId)
    ?.items.find((i) => key(i) === itemKey)
  if (row && expected !== undefined && row.received !== expected) return
  if (!row || row.closed || !Number.isFinite(amount) || amount <= 0)
    throw Error('Укажите фактически полученное количество.')
  // First fulfill planned ingredients. Manual extras are checked only as their own share arrives.
  const planLeft =
    row.planned ?? Math.max(0, row.qty - row.received - row.manual)
  row.planned = Math.max(0, planLeft - amount)
  let manual = Math.max(0, Math.min(row.manual, amount - planLeft))
  row.manual -= manual
  row.received += amount
  row.closed = true
  addStock(home, { name: row.name, unit: row.unit, qty: amount })
  if (!manual) return
  const reservations =
    row.extras ??
    home.extra
      .filter((i) => !i.checked && key(i) === itemKey)
      .map((i) => ({ id: i.id, qty: i.qty }))
  for (const r of reservations) {
    const take = Math.min(manual, r.qty)
    r.qty -= take
    manual -= take
    const x = home.extra.find((i) => i.id === r.id)
    if (x && !x.checked) {
      x.qty = Math.max(0, x.qty - take)
      if (x.qty < epsilon) x.checked = true
    }
    if (manual < epsilon) break
  }
}
export function refreshProduct(
  product: Product,
  item: Ingredient,
  offer: Offer | null,
) {
  if (
    !offer ||
    offer.id !== product.id ||
    offer.available === false ||
    !!offer.weighted !== !!product.weighted
  )
    throw Error('Подберите доступную замену для «' + item.name + '».')
  const size = offerSize(offer)
  if (product.packSize && (!size || size.unit !== product.packSize.unit))
    throw Error(
      'Для «' + item.name + '» изменилась упаковка. Подберите товар повторно.',
    )
  const next = {
    ...product,
    name: offer.name,
    price: offer.weighted ? null : offer.price,
    packSize: product.packSize ? size : undefined,
  }
  return next
}
export function verifyQuantity(quantity: number, offer: Offer) {
  const step = offer.step ?? 1,
    min = offer.min ?? step,
    max = Math.min(1000, offer.max ?? 1000)
  if (
    !Number.isInteger(quantity) ||
    quantity < min ||
    quantity > max ||
    (!offer.weighted &&
      typeof offer.stock === 'number' &&
      quantity > offer.stock) ||
    (quantity - min) % step !== 0
  )
    throw Error(
      'Магазин изменил допустимое количество «' +
        offer.name +
        '». Уточните количество или выберите замену.',
    )
}
