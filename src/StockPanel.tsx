import { useState } from 'react'
import {
  addStock,
  stockAmount,
  id,
  key,
  type Home,
  type StockItem,
} from './domain'
import { Action, Confirm, fd, FieldGrid, Panel } from './ui'
import type { Controls } from './types'

function finishStock(home: Home, items: StockItem[]) {
  const keys = new Set(items.map(key))
  const removed = home.stock
    .filter((item) => keys.has(key(item)))
    .map((item) => ({ ...item, id: id() }))
  home.stock = home.stock.filter((item) => !keys.has(key(item)))
  home.finishedStock = [...removed, ...(home.finishedStock ?? [])]
  return removed
}

function StockEditor({ c, item }: { c: Controls; item: StockItem }) {
  const [error, setError] = useState('')
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const name = fd(form, 'name'),
          raw = fd(form, 'qty'),
          unit = fd(form, 'unit')
        const qty = raw ? Number(raw) : null
        if (
          !name ||
          (qty !== null && (!unit || !Number.isFinite(qty) || qty < 0))
        ) {
          setError(
            'Укажите название. Для измеренного остатка нужны количество и единица.',
          )
          return
        }
        if (
          await c.save((home) => {
            home.stock = home.stock.filter((i) => key(i) !== key(item))
            addStock(
              home,
              qty === null
                ? { name, unit: '', qty: null }
                : { name, unit, qty },
            )
          })
        )
          c.close()
      }}
    >
      <label>
        Название
        <input name="name" required maxLength={100} defaultValue={item.name} />
      </label>
      <FieldGrid>
        <label>
          Количество
          <input
            name="qty"
            type="number"
            step="any"
            min="0"
            defaultValue={item.qty ?? ''}
          />
        </label>
        <label>
          Единица
          <input
            name="unit"
            maxLength={20}
            defaultValue={item.unit}
            placeholder="г, мл, шт"
          />
        </label>
      </FieldGrid>
      {error && <p role="alert">{error}</p>}
      <button className="primary">Сохранить</button>
    </form>
  )
}

export function StockPanel({ c }: { c: Controls }) {
  const { stock, finishedStock = [] } = c.v.doc
  const [last, setLast] = useState('')
  const recent = finishedStock.find((i) => i.id === last)
  const restore = async (archiveId: string) => {
    if (
      await c.save((home) => {
        const row = home.finishedStock?.find((i) => i.id === archiveId)
        if (!row) return
        const { id: removedId, ...item } = row
        addStock(home, item)
        home.finishedStock = home.finishedStock?.filter(
          (i) => i.id !== removedId,
        )
      })
    )
      setLast('')
  }
  return (
    <>
      {recent && (
        <div role="status" className="notice">
          {recent.name} · закончилось{' '}
          <Action variant="quiet" onClick={() => restore(recent.id)}>
            Отменить
          </Action>
        </div>
      )}
      <Panel>
        {stock.length ? (
          stock.map((item) => (
            <article className="row stock-row" key={key(item)}>
              <button
                className="text flex stock-name"
                onClick={() =>
                  c.show(
                    'Редактировать запас',
                    <StockEditor c={c} item={item} />,
                  )
                }
              >
                <span>
                  <strong>{item.name}</strong>
                  <small>{stockAmount(item)}</small>
                </span>
              </button>
              <Action
                variant="quiet"
                onClick={async () => {
                  let archiveId = ''
                  if (
                    await c.save((home) => {
                      archiveId = finishStock(home, [item])[0]?.id ?? ''
                    })
                  )
                    setLast(archiveId)
                }}
              >
                Закончилось
              </Action>
            </article>
          ))
        ) : (
          <p className="empty">
            Добавьте остатки продуктов, чтобы учесть их в закупке.
          </p>
        )}
      </Panel>
      {!!finishedStock.length && (
        <details>
          <summary>Закончившиеся ({finishedStock.length})</summary>
          {finishedStock.map((item) => (
            <div key={item.id} className="row">
              <span className="flex">
                {item.name}
                <small>{stockAmount(item)}</small>
              </span>
              <Action variant="quiet" onClick={() => restore(item.id)}>
                Восстановить
              </Action>
            </div>
          ))}
        </details>
      )}
      {!!stock.length && (
        <Action
          variant="quiet"
          onClick={() =>
            c.show(
              'Убрать все запасы дома?',
              <Confirm
                message={
                  'Позиций к очистке: ' +
                  stock.length +
                  '. Их можно будет восстановить из списка «Закончившиеся».'
                }
                cancel={c.close}
                accept={async () => {
                  if (
                    await c.save((home) => {
                      finishStock(home, home.stock)
                    })
                  )
                    c.close()
                }}
              />,
            )
          }
        >
          Убрать все запасы
        </Action>
      )}
    </>
  )
}
