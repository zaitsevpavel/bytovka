import { useState } from 'react'
import {
  addStock,
  displayQty,
  id,
  ingredients,
  key,
  shopping,
  type Ingredient,
  type Product,
} from './domain'
import { shopApi } from './Food'
import type { Controls } from './types'
import { fd, Icon } from './ui'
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
function Picker({ c, item }: { c: Controls; item: Ingredient }) {
  const [list, set] = useState<any[]>([]),
    [msg, setMsg] = useState(''),
    [selected, choose] = useState<any>(),
    [store, setStore] = useState(c.v.doc.store || ''),
    [packs, num] = useState(1),
    [limit, setLimit] = useState({ step: 1, min: 1, max: 100 })
  const locate = () =>
    navigator.geolocation
      ? navigator.geolocation.getCurrentPosition(
          async (pos) => {
            try {
              const a = await shopApi('nearest', {
                lat: pos.coords.latitude,
                lon: pos.coords.longitude,
              })
              if (!a.stores?.[0]) throw Error('Магазины не найдены')
              setStore(String(a.stores[0].id))
              setMsg('Ближайший магазин: ' + a.stores[0].name)
            } catch (e) {
              setMsg((e as Error).message)
            }
          },
          () =>
            setMsg(
              'Геопозиция недоступна. Можно указать номер магазина вручную.',
            ),
          { timeout: 10000 },
        )
      : setMsg('Геопозиция недоступна.')
  return (
    <>
      <p className="byline">
        Нужно {qty(item)} · {item.name}
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const q = fd(new FormData(e.currentTarget), 'q')
          setMsg('Ищем в магазине…')
          choose(null)
          try {
            const result = await shopApi('products', { store, q })
            set(result.items)
            setMsg(
              result.items.length ? '' : 'Товар не найден. Измените запрос.',
            )
          } catch (e) {
            setMsg((e as Error).message)
          }
        }}
      >
        <label>
          Магазин доставки
          <input
            inputMode="numeric"
            pattern="[0-9]+"
            required
            value={store}
            placeholder="Номер магазина"
            onChange={(e) => {
              setStore(e.target.value)
              set([])
              choose(null)
            }}
          />
        </label>
        <button type="button" onClick={locate}>
          Найти магазин рядом со мной
        </button>
        <label>
          Найти товар
          <input name="q" required defaultValue={item.name} />
        </label>
        <button className="primary">Найти в Ленте</button>
      </form>
      <p aria-live="polite">{msg}</p>
      {list.map((x) => (
        <button
          className={'product ' + (selected?.id === x.id ? 'selected' : '')}
          key={x.id}
          onClick={async () => {
            choose(null)
            try {
              const how = x.weighted
                ? await shopApi('unit', { store, id: x.id })
                : { step: 1, min: 1, max: 100 }
              setLimit(how)
              num(how.min)
              choose(x)
              setMsg('')
            } catch (e) {
              setMsg((e as Error).message)
            }
          }}
        >
          <strong>{x.name}</strong>
          <small>
            {typeof x.price === 'number'
              ? displayQty(x.price / 100) + ' ₽'
              : ''}
            {x.weighted ? ' · весовой' : ''}
          </small>
        </button>
      ))}
      {selected && (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (
              await c.save((h) => {
                if (h.store && h.store !== store) h.products = {}
                h.store = store
                ;(h.products ??= {})[key(item)] = {
                  id: selected.id,
                  name: selected.name,
                  price: selected.weighted ? null : selected.price,
                  packs,
                  store,
                  weighted: selected.weighted,
                }
                h.cartConfirmed = ''
                h.cartTransferred = ''
              })
            )
              c.close()
          }}
        >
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
              onChange={(e) => num(Number(e.target.value))}
            />
          </label>
          <button className="primary">Выбрать товар</button>
        </form>
      )}
    </>
  )
}
export function Shopping({ c }: { c: Controls }) {
  const [tab, set] = useState('Список'),
    [days, range] = useState(7),
    [link, setLink] = useState<{ url: string; signature: string }>(),
    [busy, waiting] = useState(false)
  const h = c.v.doc,
    planned = shopping(h, c.day, days),
    pooled = new Map<string, Ingredient>()
  for (const i of [...planned, ...h.extra.filter((x) => !x.checked)]) {
    const k = key(i)
    const prev = pooled.get(k)
    pooled.set(k, { ...i, qty: (prev?.qty || 0) + i.qty })
  }
  const rows = [...pooled.values()],
    enabled = rows.filter((i) => !h.hidden.includes(key(i)))
  const selected = enabled
    .map((i) => h.products?.[key(i)])
    .filter((p): p is Product => !!p)
  const signature = JSON.stringify(
    enabled.map((i) => [
      key(i),
      i.qty,
      h.products?.[key(i)]?.id,
      h.products?.[key(i)]?.packs,
      h.store,
    ]),
  )
  const cart = async () => {
    waiting(true)
    try {
      const sums = new Map<string, number>()
      for (const p of selected) sums.set(p.id, (sums.get(p.id) || 0) + p.packs)
      const r = await shopApi('cart', {
        items: [...sums].map(([id, quantity]) => ({ id, quantity })),
      })
      setLink({ url: r.url, signature })
      c.notify('Ссылка готова. Проверьте состав в приложении магазина.')
    } catch (e) {
      c.notify((e as Error).message)
    } finally {
      waiting(false)
    }
  }
  return (
    <>
      <div className="sectionhead">
        <h1>Покупки</h1>
        <button
          className="primary compact"
          onClick={() =>
            c.show(
              tab === 'Запасы' ? 'Пополнить запасы' : 'В список покупок',
              <StockForm c={c} forStock={tab === 'Запасы'} />,
            )
          }
        >
          <Icon name="plus" size={16} />
          Добавить
        </button>
      </div>
      <div className="tabs">
        {['Список', 'Запасы'].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => set(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Запасы' ? (
        <div className="card">
          {h.stock.length ? (
            h.stock.map((i) => (
              <article className="row" key={key(i)}>
                <div className="flex">
                  <strong>{i.name}</strong>
                  <p>{qty(i)}</p>
                </div>
                <button
                  onClick={() =>
                    c.save((d) => {
                      d.stock = d.stock.filter((s) => key(s) !== key(i))
                    })
                  }
                >
                  Закончилось
                </button>
              </article>
            ))
          ) : (
            <p className="empty">
              Что уже есть дома? Добавьте остатки, чтобы учесть их в закупке.
            </p>
          )}
        </div>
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
          <div className="card">
            {rows.length ? (
              rows.map((i) => {
                const k = key(i),
                  taken = h.hidden.includes(k),
                  p = h.products?.[k]
                return (
                  <article className="row" key={k}>
                    <button
                      className={'check ' + (taken ? 'checked' : '')}
                      aria-label={
                        (taken ? 'Вернуть в список ' : 'Отметить есть ') +
                        i.name
                      }
                      onClick={() =>
                        c.save((d) => {
                          d.hidden = taken
                            ? d.hidden.filter((s) => s !== k)
                            : [...d.hidden, k]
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
                          {p.name} · {p.packs}{' '}
                          {p.weighted ? 'ед. магазина' : 'уп.'}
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
          </div>
          <div className="card store">
            <h3>Лента</h3>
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
                    d.cartConfirmed = ''
                  })
                }
              >
                Открыть корзину Ленты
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
                  })
                }
              >
                {h.cartConfirmed === signature
                  ? 'Оформлено · отмечено вручную'
                  : 'Я оформил(а) заказ'}
              </button>
            )}
          </div>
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
