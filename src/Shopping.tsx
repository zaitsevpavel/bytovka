import { StorePicker } from './StorePicker'
import { StockPanel } from './StockPanel'
import { Fragment, useEffect, useRef, useState } from 'react'
import {
  addStock,
  displayQty,
  id,
  ingredients,
  hasUnmeasuredStock,
  key,
  shopping,
  type Ingredient,
  type Product,
} from './domain'
import { ProductOffer, packPrice } from './ProductOffer'
import { BulkPicker } from './BulkPicker'
import { AssistantFood } from './AssistantFood'
import { DeliveryRow } from './DeliveryRow'
import { shopApi, findChoices } from './catalog'
import type { Controls } from './types'
import { fd, Icon, AddAction, PageHeader, Segments, Panel } from './ui'
import {
  allocateProducts,
  makeDelivery,
  offerSize,
  orderQuantity,
  purchaseRows,
  refreshProduct,
  verifyQuantity,
  type Offer,
  type PackageSize,
} from './purchase'
import { Budget } from './Budget'
import { CartCommand } from './CartCommand'
const qty = (i: Ingredient) => displayQty(i.qty) + ' ' + i.unit
function StockForm({ c, forStock }: { c: Controls; forStock: boolean }) {
  const [err, set] = useState('')
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          const rows = ingredients(fd(new FormData(e.currentTarget), 'lines'))
          if (
            await c.save((h) => {
              for (const i of rows) {
                if (forStock) addStock(h, i)
                else h.extra.push({ ...i, id: id(), checked: false })
              }
              h.cartConfirmed = ''
              h.cartTransferred = ''
            })
          )
            c.close()
        } catch (e) {
          set((e as Error).message)
        }
      }}
    >
      <label>
        {forStock ? 'Добавить в запасы' : 'Добавить в покупки'}
        <textarea
          name="lines"
          rows={4}
          placeholder={'Рис 500 г\nАвокадо 2 шт'}
          required
        />
      </label>
      {err && <p role="alert">{err}</p>}
      <button className="primary">Добавить</button>
    </form>
  )
}
function Picker({
  c,
  item,
  fixedStore,
  initialQuery = c.v.doc.products?.[key(item)]?.query || item.name,
}: {
  c: Controls
  item: Ingredient
  fixedStore?: string
  initialQuery?: string
}) {
  const [list, set] = useState<Offer[]>([]),
    [msg, setMsg] = useState(''),
    [selected, choose] = useState<(Offer & { size?: PackageSize }) | null>(
      null,
    ),
    [store, setStore] = useState(fixedStore ?? ''),
    [packs, num] = useState(1),
    [query, setQuery] = useState(initialQuery),
    [automatic, setAutomatic] = useState(true),
    [limit, setLimit] = useState({ step: 1, min: 1, max: 100 })
  const previous = c.v.doc.products?.[key(item)]
  const savedAlternatives = [
    ...new Set([
      ...(item.alternatives ?? []),
      ...(previous?.alternatives ?? []),
    ]),
  ]
  const [alternativeText, setAlternativeText] = useState(
    savedAlternatives.join('\n'),
  )
  const alternatives = alternativeText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12)
  const lookup = useRef(0)
  const search = async (
    target: string,
    term: string,
    substitutions: string[] = [],
  ) => {
    const request = ++lookup.current
    set([])
    choose(null)
    setMsg('Ищем в магазине…')
    try {
      const match = await findChoices(
        c.v.doc,
        item,
        target,
        term,
        substitutions,
      )
      if (request !== lookup.current) return
      if (match.ranked.length) {
        set(match.ranked.map((entry) => entry.offer))
        setQuery(match.query)
        setMsg(
          match.query === term
            ? 'Выберите подходящий товар.'
            : 'Предложена допустимая замена.',
        )
        return
      }
      setMsg('Товар не найден. Измените запрос.')
    } catch {
      if (request === lookup.current)
        setMsg('Магазин не ответил. Список покупок сохранён.')
    }
  }
  useEffect(() => {
    const request = ++lookup.current
    set([])
    choose(null)
    if (!/^\d{1,8}$/.test(store)) return
    const timer = setTimeout(() => {
      if (request === lookup.current)
        void search(
          store,
          initialQuery,
          initialQuery === item.name || initialQuery === previous?.query
            ? savedAlternatives
            : [],
        )
    }, 300)
    return () => {
      clearTimeout(timer)
      ++lookup.current
    }
  }, [store, item, initialQuery])
  return (
    <>
      <p className="byline">
        Нужно {qty(item)} · {item.name}
      </p>
      {!fixedStore && <StorePicker onSelect={setStore} />}
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (!store) return
          void search(
            store,
            query.trim(),
            query === item.name || query === previous?.query
              ? alternatives
              : [],
          )
        }}
      >
        <label>
          Найти товар
          <input
            name="q"
            required
            value={query}
            onChange={(e) => {
              ++lookup.current
              setQuery(e.target.value)
              set([])
              choose(null)
            }}
          />
        </label>
        {alternatives.map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => {
              setQuery(name)
              void search(store, name)
            }}
            disabled={!store}
          >
            Допустимая замена · {name}
          </button>
        ))}
        <button className="primary" disabled={!store}>
          Найти в Ленте
        </button>
      </form>
      <p aria-live="polite">{msg}</p>
      {list.map((x) => (
        <Fragment key={store + ':' + x.id}>
          <ProductOffer
            offer={x}
            store={store}
            item={item}
            chosen={selected?.id === x.id}
            select={async () => {
              const request = ++lookup.current
              choose(null)
              try {
                const how = x.weighted
                  ? await shopApi('unit', { store, id: x.id })
                  : {
                      step: 1,
                      min: 1,
                      max: Math.min(x.stock ?? 1000, x.max ?? 1000),
                    }
                if (request !== lookup.current) return
                setLimit(how)
                const size = offerSize(x)
                const canCount = !x.weighted && size?.unit === item.unit
                setAutomatic(!!canCount)
                num(canCount ? Math.ceil(item.qty / size.qty) : how.min)
                choose({ ...x, size })
                setMsg('')
              } catch (e) {
                setMsg((e as Error).message)
              }
            }}
          />
          {selected?.id === x.id && (
            <form
              onSubmit={async (e) => {
                e.preventDefault()
                if (
                  await c.save((h) => {
                    if (h.store && h.store !== store) h.products = {}
                    h.store = store
                    ;(h.products ??= {})[key(item)] = {
                      source: 'manual',
                      id: selected.id,
                      name: selected.name,
                      price: selected.weighted ? null : selected.price,
                      packs,
                      store,
                      weighted: selected.weighted,
                      query,
                      autoPacks: automatic,
                      alternatives: [...new Set(alternatives)],
                      packSize:
                        !selected.weighted && selected.size?.unit === item.unit
                          ? selected.size
                          : undefined,
                    }
                    h.cartConfirmed = ''
                    h.cartTransferred = ''
                  })
                )
                  c.close()
              }}
            >
              {selected.size?.unit === item.unit && !selected.weighted && (
                <label className="draftcheck">
                  <input
                    type="checkbox"
                    checked={automatic}
                    onChange={(e) => {
                      setAutomatic(e.target.checked)
                      if (e.target.checked && selected.size)
                        num(Math.ceil(item.qty / selected.size.qty))
                    }}
                  />{' '}
                  Считать упаковки по меню · {selected.size.qty} {item.unit} в
                  упаковке
                </label>
              )}
              <label>
                {selected.weighted
                  ? 'Количество по шкале Ленты (шаг ' + limit.step + ')'
                  : 'Сколько упаковок'}
                <input
                  type="number"
                  min={limit.min}
                  max={limit.max}
                  step={limit.step}
                  required
                  value={packs}
                  readOnly={automatic}
                  onChange={(e) => num(Number(e.target.value))}
                />
              </label>
              {!automatic && !selected.weighted && !selected.size && (
                <small>
                  Размер упаковки не указан. Проверьте количество вручную.
                </small>
              )}
              {!selected.weighted && <p>{packPrice(packs, selected.price)}</p>}
              <label>
                Допустимые замены, по одной в строке
                <textarea
                  rows={2}
                  maxLength={700}
                  value={alternativeText}
                  onChange={(e) => setAlternativeText(e.target.value)}
                />
              </label>
              {c.v.doc.store &&
                c.v.doc.store !== store &&
                Object.keys(c.v.doc.products ?? {}).length > 0 && (
                  <p>
                    Вы выбрали другой магазин для общей корзины. При сохранении
                    подберите упаковки остальных товаров заново.
                  </p>
                )}
              <button className="primary">Запомнить выбор</button>
            </form>
          )}
        </Fragment>
      ))}
    </>
  )
}
export function Shopping({ c }: { c: Controls }) {
  const [tab, set] = useState('Список'),
    [days, range] = useState(7),
    [link, setLink] = useState<{ url: string; signature: string }>(),
    [busy, waiting] = useState(false),
    [buildAfterReview, buildReviewed] = useState(false)
  const h = c.v.doc,
    planned = shopping(h, c.day, days),
    rows = purchaseRows(h, planned),
    enabled = rows.filter((i) => !h.hidden.includes(key(i)))
  const lines = allocateProducts(h, enabled)
  const selected = lines.map((l) => ({ ...l.product, packs: l.packs }))
  const totalMinor =
    enabled.length &&
    selected.length === enabled.length &&
    selected.every((p) => p.price != null)
      ? selected.reduce((sum, p) => sum + p.price! * p.packs, 0)
      : null
  const signature = JSON.stringify([
    c.day,
    days,
    h.store,
    h.deliveries?.length ?? 0,
    h.extra.filter((x) => !x.checked).map((x) => x.id),
    enabled.map((i) => {
      const p = h.products?.[key(i)]
      return [
        key(i),
        i.qty,
        p?.id,
        p && orderQuantity(p, i),
        p?.price,
        p?.packSize,
        p?.weighted,
      ]
    }),
  ])
  const live = useRef({ signature, revision: c.v.revision })
  live.current = { signature, revision: c.v.revision }
  const inflight = useRef(false)
  const unchanged = () =>
    live.current.signature === signature &&
    live.current.revision === c.v.revision
  const cart = async () => {
    if (
      inflight.current ||
      !enabled.length ||
      selected.length !== enabled.length
    )
      return
    inflight.current = true
    waiting(true)
    setLink(undefined)
    try {
      const offers = new Map<string, Offer>()
      const updated = new Map<string, Product>()
      const sums = new Map<string, number>()
      for (const { product, item, packs } of lines) {
        let current = offers.get(product.id)
        if (!current) {
          const reply = await shopApi('product', {
            store: product.store,
            id: product.id,
          })
          current = reply.item ?? undefined
          if (current) offers.set(product.id, current)
        }
        if (!unchanged())
          throw Error('Список обновился. Соберите корзину заново.')
        const next = refreshProduct(product, item, current ?? null)
        if (
          next.price !== product.price ||
          next.name !== product.name ||
          next.packSize?.qty !== product.packSize?.qty
        )
          updated.set(key(item), next)
        sums.set(product.id, (sums.get(product.id) ?? 0) + packs)
      }
      if (updated.size) {
        const saved = await c.save((d) => {
          for (const [k, p] of updated) (d.products ??= {})[k] = p
          d.cartTransferred = ''
          d.cartConfirmed = ''
        })
        if (saved)
          c.notify(
            'Магазин изменил цену или упаковку. Проверьте обновлённый список и соберите корзину ещё раз.',
          )
        return
      }
      for (const [id, count] of sums) verifyQuantity(count, offers.get(id)!)
      const r = await shopApi('cart', {
        items: [...sums].map(([id, quantity]) => ({ id, quantity })),
      })
      if (!unchanged())
        throw Error('Список обновился. Соберите корзину заново.')
      setLink({ url: r.url, signature })
      c.notify('Ссылка готова. Проверьте состав в приложении магазина.')
    } catch (e) {
      c.notify((e as Error).message)
    } finally {
      inflight.current = false
      waiting(false)
    }
  }
  useEffect(() => {
    if (!buildAfterReview) return
    buildReviewed(false)
    void cart()
  }, [buildAfterReview])
  return (
    <>
      <PageHeader title="Покупки">
        {tab === 'Список' && (
          <AddAction
            onClick={() =>
              c.show('В список покупок', <StockForm c={c} forStock={false} />)
            }
          />
        )}
      </PageHeader>
      <Segments
        options={['Список', 'Запасы']}
        value={tab}
        onChange={set}
        label="Раздел покупок"
      />
      {tab === 'Запасы' ? (
        <>
          <div className="stock-tools">
            <button
              className="primary"
              onClick={() =>
                c.show('Пополнить запасы', <StockForm c={c} forStock />)
              }
            >
              <Icon name="plus" size={16} />
              Добавить в запасы
            </button>
            {!c.demo && (
              <button
                onClick={() =>
                  c.show(
                    'Продукты на фото',
                    <AssistantFood c={c} initialMode="photo" />,
                  )
                }
              >
                <Icon name="camera" size={18} />
                Распознать по фото
              </button>
            )}
          </div>
          <StockPanel c={c} />
          {h.deliveries
            ?.filter((d) =>
              d.items.some((i) => !i.closed && i.received < i.qty),
            )
            .map((d) => (
              <section className="card store" key={d.id}>
                <h3>Принять доставку</h3>
                {d.items
                  .filter((i) => !i.closed && i.received < i.qty)
                  .map((i) => (
                    <DeliveryRow key={key(i)} c={c} deliveryId={d.id} row={i} />
                  ))}
              </section>
            ))}
        </>
      ) : (
        <>
          <div className="sectionhead">
            <h3>Нужно купить</h3>
            <select
              aria-label="Горизонт закупки"
              value={days}
              onChange={(e) => range(Number(e.target.value))}
            >
              <option value={7}>На 7 дней</option>
              <option value={14}>На 14 дней</option>
            </select>
          </div>
          <p className="byline">
            Поставьте галочку, когда купите или закажете товар. Сколько
            привезли, отметите после доставки.
          </p>
          <Panel>
            {rows.length ? (
              rows.map((i) => {
                const k = key(i),
                  taken = h.hidden.includes(k),
                  mapping = h.products?.[k],
                  p = mapping?.source === 'ordered' ? undefined : mapping,
                  count = p
                    ? (lines.find((l) => key(l.item) === k)?.packs ??
                      orderQuantity(p, i))
                    : 0
                return (
                  <article className="row" key={k}>
                    <button
                      className={'check ' + (taken ? 'checked' : '')}
                      aria-label={
                        (taken
                          ? 'Вернуть в список '
                          : 'Купили или заказали: ') + i.name
                      }
                      onClick={() =>
                        c.save((d) => {
                          if (taken) d.hidden = d.hidden.filter((s) => s !== k)
                          else makeDelivery(d, id(), [i], true)
                        })
                      }
                    >
                      {taken && <Icon name="check" size={14} />}
                    </button>
                    <div className="flex">
                      <strong>{i.name}</strong>
                      <p>
                        {qty(i)}
                        {planned.some((j) => key(j) === k)
                          ? ' · для меню'
                          : ' · вручную'}
                      </p>
                      {hasUnmeasuredStock(h, i.name) && (
                        <small>Есть в запасах · уточните количество</small>
                      )}
                      {h.extra.some((x) => key(x) === k && !x.checked) && (
                        <button
                          className="text"
                          onClick={() =>
                            c.save((d) => {
                              d.extra = d.extra.filter((x) => key(x) !== k)
                            })
                          }
                        >
                          Убрать ручную позицию
                        </button>
                      )}
                      {p && (
                        <small>
                          {p.name} ·{' '}
                          {p.weighted
                            ? count + ' ед. магазина'
                            : packPrice(count, p.price)}
                          {p.packSize &&
                            ' · ' +
                              displayQty(p.packSize.qty) +
                              ' ' +
                              p.packSize.unit +
                              ' в упаковке'}
                        </small>
                      )}
                    </div>
                    {!taken && !c.demo && (
                      <button
                        onClick={() =>
                          c.show('Подбор товара', <Picker c={c} item={i} />)
                        }
                      >
                        {p ? 'Заменить' : 'Подобрать'}
                      </button>
                    )}
                  </article>
                )
              })
            ) : (
              <p className="empty">
                Утвердите меню или добавьте товары вручную.
              </p>
            )}
          </Panel>
          <div className="card store">
            <h3>Лента</h3>
            {!c.demo && enabled.length > 0 && (
              <button
                onClick={() =>
                  c.show('Автоподбор товаров', (current) => (
                    <BulkPicker
                      c={current}
                      items={enabled}
                      days={days}
                      edit={(item, store) =>
                        current.push(
                          'Подбор товара',
                          <Picker c={current} item={item} fixedStore={store} />,
                        )
                      }
                      approved={(complete) => {
                        if (complete) buildReviewed(true)
                        else
                          current.notify(
                            'Подбор сохранён. Уточните оставшиеся позиции, чтобы собрать корзину.',
                          )
                      }}
                    />
                  ))
                }
              >
                Подобрать всё
              </button>
            )}
            {enabled.some((i) => h.products?.[key(i)]?.source === 'auto') && (
              <button
                className="text"
                onClick={() =>
                  c.save((home) => {
                    for (const i of enabled) {
                      const k = key(i)
                      if (home.products?.[k]?.source === 'auto')
                        delete home.products[k]
                    }
                    home.cartConfirmed = ''
                    home.cartTransferred = ''
                  })
                }
              >
                Сбросить автоподбор
              </button>
            )}
            {(h.deliveries ?? []).some((d) =>
              d.items.some((i) => !i.closed && i.received < i.qty),
            ) && (
              <button onClick={() => set('Запасы')}>
                К ожидаемой доставке
              </button>
            )}
            <p>
              {selected.length} из {enabled.length} позиций подобрано
              {selected.length
                ? ' · около ' +
                  displayQty(
                    selected.reduce((s, p) => s + (p.price || 0) * p.packs, 0) /
                      100,
                  ) +
                  ' ₽' +
                  (selected.some((p) => p.price === null)
                    ? ' для позиций с известной ценой'
                    : '') +
                  ' без доставки'
                : ''}
            </p>
            {link?.signature === signature ? (
              <a
                className="primary"
                href={link.url}
                target="_blank"
                rel="noreferrer"
                onClick={() =>
                  c.save((d) => {
                    d.cartTransferred = signature
                  })
                }
              >
                Открыть корзину в Ленте
              </a>
            ) : (
              <button
                className="primary"
                onClick={cart}
                disabled={
                  c.demo ||
                  busy ||
                  !enabled.length ||
                  selected.length !== enabled.length
                }
              >
                {busy ? 'Собираем…' : 'Собрать корзину'}
              </button>
            )}
            {h.cartTransferred === signature && (
              <button
                disabled={h.cartConfirmed === signature}
                onClick={() =>
                  c.save((d) => {
                    d.cartConfirmed = signature
                    makeDelivery(d, signature, enabled)
                  })
                }
              >
                {h.cartConfirmed === signature
                  ? 'Оформлено · отмечено вручную'
                  : 'Я оформил(а) заказ'}
              </button>
            )}
          </div>
          <CartCommand
            c={c}
            items={enabled}
            signature={signature}
            onPick={(item, query) =>
              c.show(
                'Подбор замены',
                <Picker c={c} item={item} initialQuery={query} />,
              )
            }
          />
          <Budget c={c} totalMinor={totalMinor} />
          <div className="card store">
            <h3>Лавка</h3>
            <div className="actions">
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      enabled.map((i) => i.name + ' — ' + qty(i)).join('\n'),
                    )
                    c.notify('Список скопирован')
                  } catch {
                    c.notify('Не удалось скопировать список')
                  }
                }}
                disabled={!enabled.length}
              >
                Скопировать список
              </button>
              <a
                href="https://lavka.yandex.ru/"
                target="_blank"
                rel="noreferrer"
              >
                Открыть Лавку
              </a>
            </div>
          </div>
        </>
      )}
    </>
  )
}
