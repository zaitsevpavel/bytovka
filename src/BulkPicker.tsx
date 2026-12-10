import { useEffect, useRef, useState } from 'react'
import {
  key,
  displayQty,
  shopping,
  type Ingredient,
  type Product,
} from './domain'
import { allocateProducts, purchaseRows } from './purchase'
import { recommendedProduct } from './recommend'
import { findChoices } from './catalog'
import { packPrice } from './ProductOffer'
import { StorePicker } from './StorePicker'
import type { Controls } from './types'

type Match = { product?: Product; reason: string }
export function BulkPicker({
  c,
  items,
  days,
  edit,
  approved,
}: {
  c: Controls
  items: Ingredient[]
  days: number
  edit: (item: Ingredient, store: string) => void
  approved: (complete: boolean) => void
}) {
  const [store, setStore] = useState('')
  const [matches, setMatches] = useState<Record<string, Match> | null>(null)
  const [progress, setProgress] = useState(0)
  const [saving, wait] = useState(false)
  const home = c.v.doc
  const latest = useRef(home)
  latest.current = home
  const manual = (item: Ingredient) => {
    const product = home.products?.[key(item)]
    return product && product.source !== 'auto' && product.source !== 'ordered'
      ? product
      : undefined
  }
  const storeConflict = Object.values(home.products ?? {}).some(
    (p) => p.source !== 'auto' && p.source !== 'ordered' && p.store !== store,
  )
  const liveItems = purchaseRows(home, shopping(home, c.day, days)).filter(
    (i) => !home.hidden.includes(key(i)),
  )
  const signature = (rows: Ingredient[]) =>
    JSON.stringify(rows.map((i) => [key(i), i.qty]))
  const changed = signature(items) !== signature(liveItems)
  useEffect(() => {
    let active = true
    setMatches(null)
    setProgress(0)
    if (!store || storeConflict || changed) return
    const base = latest.current
    const draft: Record<string, Match> = {}
    async function run() {
      // Limit concurrent requests so a long list does not overwhelm the catalogue.
      for (let offset = 0; offset < items.length && active; offset += 3) {
        await Promise.all(
          items.slice(offset, offset + 3).map(async (item) => {
            const k = key(item),
              previous = base.products?.[k]
            if (
              previous &&
              previous.source !== 'auto' &&
              previous.source !== 'ordered'
            )
              return
            try {
              const query = previous?.query || item.name
              const match = await findChoices(base, item, store, query, [
                ...(item.alternatives ?? []),
                ...(previous?.alternatives ?? []),
              ])
              const first = match.ranked[0]
              if (first?.eligible) {
                draft[k] = {
                  product: {
                    ...recommendedProduct(first, store, match.query),
                    alternatives: previous?.alternatives,
                  },
                  reason: first.bought
                    ? 'Покупали раньше'
                    : 'Подходит по фасовке, цене и оценкам',
                }
                return
              }
              draft[k] = {
                reason: 'Нужен выбор — проверьте товар и количество',
              }
            } catch {
              draft[k] = { reason: 'Нужен выбор — магазин не ответил' }
            }
          }),
        )
        if (active) setProgress(Math.min(items.length, offset + 3))
      }
      if (active) setMatches(draft)
    }
    void run()
    return () => {
      active = false
    }
  }, [store, items, changed, storeConflict])
  const entries = items.map((item) => {
    const saved = manual(item),
      match = matches?.[key(item)]
    return {
      item,
      product: saved ?? match?.product,
      reason: saved ? 'Выбрано вручную' : match?.reason,
    }
  })
  const previewProducts = Object.fromEntries(
    entries.flatMap(({ item, product }) =>
      product ? [[key(item), product]] : [],
    ),
  )
  const lines = allocateProducts(
    { ...home, store, products: previewProducts },
    items,
  )
  const quantities = new Map(lines.map((line) => [key(line.item), line.packs]))
  const total = lines.reduce(
    (sum, line) => sum + line.packs * (line.product.price ?? 0),
    0,
  )
  const complete = entries.every((e) => !!e.product)
  return (
    <>
      <StorePicker onSelect={setStore} />
      {changed ? (
        <p role="alert">
          Список покупок изменился. Закройте подбор и запустите его ещё раз.
        </p>
      ) : storeConflict && store ? (
        <p>
          Для ручных позиций выбран другой магазин. Выберите магазин общей
          корзины, чтобы сохранить эти позиции.
        </p>
      ) : store && !matches ? (
        <p role="status">
          Подбираем товары · {progress} из {items.length}
        </p>
      ) : (
        store &&
        matches && (
          <>
            {entries.map(({ item, product, reason }) => (
              <article key={key(item)} className="offer-card bulk-row">
                <strong>
                  {item.name} · нужно {displayQty(item.qty)} {item.unit}
                </strong>
                <small>{reason}</small>
                {product && (
                  <>
                    <p>{product.name}</p>
                    <small>
                      {product.weighted
                        ? 'Количество по шкале магазина: ' + product.packs
                        : packPrice(
                            quantities.get(key(item)) ?? product.packs,
                            product.price,
                          )}
                    </small>
                  </>
                )}
                <button onClick={() => edit(item, store)}>
                  {product ? 'Изменить выбор' : 'Выбрать вручную'}
                </button>
              </article>
            ))}
            {lines.length > 0 && (
              <p>
                {lines.length === items.length &&
                lines.every((l) => l.product.price != null)
                  ? 'Товары без доставки'
                  : 'Позиции с известной ценой'}{' '}
                · {displayQty(total / 100)} ₽
              </p>
            )}
            <div className="actions">
              <button onClick={c.close}>Сбросить автоподбор</button>
              <button
                className="primary"
                disabled={saving || !entries.some((e) => e.product)}
                onClick={async () => {
                  wait(true)
                  try {
                    if (
                      await c.save((h) => {
                        if (h.store !== store) h.products = {}
                        h.store = store
                        const products = (h.products ??= {})
                        for (const { item, product } of entries) {
                          const k = key(item),
                            existing = products[k]
                          if (
                            existing &&
                            existing.source !== 'auto' &&
                            existing.source !== 'ordered'
                          )
                            continue
                          if (product) products[k] = product
                          else if (existing?.source === 'auto')
                            delete products[k]
                        }
                        h.cartConfirmed = ''
                        h.cartTransferred = ''
                      })
                    ) {
                      c.close()
                      approved(complete)
                    }
                  } finally {
                    wait(false)
                  }
                }}
              >
                Утвердить подбор
              </button>
            </div>
          </>
        )
      )}
    </>
  )
}
