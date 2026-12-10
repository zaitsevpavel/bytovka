import { useState } from 'react'
import { displayQty, key } from './domain'
import { receive, type DeliveryItem } from './purchase'
import type { Controls } from './types'
import { FieldGrid } from './ui'

export function DeliveryRow({
  c,
  deliveryId,
  row,
}: {
  c: Controls
  deliveryId: string
  row: DeliveryItem
}) {
  const remaining = row.qty - row.received
  const larger = row.unit === 'г' ? 'кг' : row.unit === 'мл' ? 'л' : ''
  const [unit, setUnit] = useState(
    larger && remaining >= 1000 ? larger : row.unit,
  )
  const [amount, setAmount] = useState(
    String(remaining / (larger && unit === larger ? 1000 : 1)),
  )
  return (
    <form
      className="delivery-row"
      onSubmit={async (e) => {
        e.preventDefault()
        const actual = Number(amount) * (larger && unit === larger ? 1000 : 1)
        await c.save((home) =>
          receive(home, deliveryId, key(row), actual, row.received),
        )
      }}
    >
      <strong>{row.name}</strong>
      <small>
        Ожидается {displayQty(remaining)} {row.unit}
      </small>
      <FieldGrid>
        <label>
          Сколько привезли
          <input
            type="number"
            step="any"
            min="0.000001"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label>
          Единица
          <select
            value={unit}
            onChange={(e) => {
              const next = e.target.value
              if (amount)
                setAmount(
                  String(
                    next === larger
                      ? Number(amount) / 1000
                      : Number(amount) * 1000,
                  ),
                )
              setUnit(next)
            }}
          >
            {[row.unit, larger].filter(Boolean).map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </label>
      </FieldGrid>
      <div className="actions">
        <button className="primary" disabled={c.saving}>
          Принять в запасы
        </button>
        <button
          type="button"
          disabled={c.saving}
          onClick={() =>
            c.save((home) => {
              const current = home.deliveries
                ?.find((d) => d.id === deliveryId)
                ?.items.find((i) => key(i) === key(row))
              if (
                current &&
                !current.closed &&
                current.received === row.received
              )
                current.closed = true
            })
          }
        >
          Не привезли
        </button>
      </div>
    </form>
  )
}
