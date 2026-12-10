import { useMemo, useRef, useState } from 'react'
import { compatibleStock, confirmStock, key, type StockItem } from './domain'
import { ingredientIndex, ingredientMatches } from './ingredientMatch'
import type { Controls } from './types'
import { FieldGrid } from './ui'

type Draft = {
  checked: boolean
  ingredient: string
  name: string
  unit: string
  qty: string
}

export function PhotoStockReview({
  c,
  names,
}: {
  c: Controls
  names: string[]
}) {
  const options = useMemo(() => {
    const index = ingredientIndex(c.v.doc, c.day)
    return names.map((name) => ingredientMatches(name, index))
  }, [c.v.doc, c.day, names])
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    names.map((name) => ({
      checked: true,
      ingredient: '',
      name,
      unit: 'шт',
      qty: '',
    })),
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  function edit(i: number, patch: Partial<Draft>) {
    setError('')
    setDrafts((before) =>
      before.map((row, n) => (n === i ? { ...row, ...patch } : row)),
    )
  }
  function select(i: number, ingredient: string) {
    // The total entered for one ingredient or unit cannot be carried to another.
    edit(i, { ingredient, qty: '' })
  }
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (saving.current) return
        const items: StockItem[] = []
        for (const [i, draft] of drafts.entries()) {
          if (!draft.checked) continue
          const match = options[i].find(
            (option) => key(option) === draft.ingredient,
          )
          if (draft.ingredient && !match)
            return setError(
              'Список ингредиентов изменился. Выберите продукт ещё раз.',
            )
          const name = match?.name ?? draft.name.trim()
          if (!name) return setError('Введите название продукта.')
          const qty = draft.qty === '' ? null : Number(draft.qty)
          if (qty !== null && (!Number.isFinite(qty) || qty <= 0))
            return setError('Количество должно быть больше нуля.')
          const unit = match?.unit ?? (qty === null ? '' : draft.unit)
          const item = { name, unit, qty }
          if (items.some((row) => compatibleStock(row, item)))
            return setError(
              'Один продукт отмечен дважды. Оставьте одну строку и укажите общий остаток, если знаете его.',
            )
          items.push(item)
        }
        if (!items.length) return
        saving.current = true
        setBusy(true)
        try {
          if (
            await c.save((home) => {
              for (const item of items) confirmStock(home, item)
              home.cartTransferred = ''
              home.cartConfirmed = ''
            })
          ) {
            c.close()
            c.notify('Остатки обновлены.')
          }
        } finally {
          saving.current = false
          setBusy(false)
        }
      }}
    >
      <h3>Сверить остатки</h3>
      <p>
        Если узнали ингредиент из рецепта, выберите его. Можно просто
        подтвердить, что продукт есть. Укажите общий остаток, если хотите учесть
        его в закупке.
      </p>
      {drafts.map((draft, i) => {
        const match = options[i].find(
          (option) => key(option) === draft.ingredient,
        )
        const quantity = (
          <label>
            Остаток
            <input
              type="number"
              step="any"
              min="0.001"
              max="100000"
              placeholder="Необязательно"
              value={draft.qty}
              onChange={(e) => edit(i, { qty: e.target.value })}
            />
          </label>
        )
        return (
          <fieldset key={i} className="photo-review">
            <legend>
              <label className="draftcheck">
                <input
                  type="checkbox"
                  checked={draft.checked}
                  onChange={(e) => edit(i, { checked: e.target.checked })}
                />
                {names[i]}
              </label>
            </legend>
            {draft.checked && (
              <>
                {options[i].map((option) => (
                  <label className="draftcheck" key={key(option)}>
                    <input
                      type="radio"
                      name={'ingredient-' + i}
                      checked={draft.ingredient === key(option)}
                      onChange={() => select(i, key(option))}
                    />
                    <span>
                      {option.name} · {option.unit}
                      {option.menuDishes.size > 0 && (
                        <small>
                          В меню недели · {[...option.menuDishes].join(', ')}
                        </small>
                      )}
                      {option.libraryDishes.size > 0 && (
                        <small>
                          В рецептах дома ·{' '}
                          {[...option.libraryDishes].join(', ')}
                        </small>
                      )}
                    </span>
                  </label>
                ))}
                {options[i].length > 0 ? (
                  <label className="draftcheck">
                    <input
                      type="radio"
                      name={'ingredient-' + i}
                      checked={!draft.ingredient}
                      onChange={() => select(i, '')}
                    />
                    <span>
                      Оставить как отдельный продукт:{' '}
                      {draft.name.trim() || names[i]}
                    </span>
                  </label>
                ) : (
                  <small>
                    Сохранить как отдельный продукт:{' '}
                    {draft.name.trim() || names[i]}
                  </small>
                )}
                {match ? (
                  <div className="photo-quantity">
                    {quantity}
                    <span>{match.unit}</span>
                  </div>
                ) : (
                  <details>
                    <summary>Уточнить название или количество</summary>
                    <label>
                      Название продукта
                      <input
                        maxLength={100}
                        value={draft.name}
                        onChange={(e) => edit(i, { name: e.target.value })}
                      />
                    </label>
                    <FieldGrid>
                      {quantity}
                      <label>
                        Единица
                        <select
                          value={draft.unit}
                          onChange={(e) => edit(i, { unit: e.target.value })}
                        >
                          {['шт', 'г', 'мл'].map((unit) => (
                            <option key={unit}>{unit}</option>
                          ))}
                        </select>
                      </label>
                    </FieldGrid>
                  </details>
                )}
              </>
            )}
          </fieldset>
        )
      })}
      {error && <p role="alert">{error}</p>}
      <button
        className="primary"
        disabled={busy || !drafts.some((row) => row.checked)}
      >
        Добавить в запасы
      </button>
    </form>
  )
}
