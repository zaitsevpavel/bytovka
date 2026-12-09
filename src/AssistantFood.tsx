import { FieldGrid } from './ui'
import { useEffect, useState } from 'react'
import { db } from './backend'
import { id, key, type Ingredient, type Recipe } from './domain'
import { adaptDairy } from './diet'
import { usePersonal } from './PersonalSettings'
import type { Controls } from './types'

async function request(action: string, payload: Record<string, unknown> = {}) {
  const { data, error } = await db.functions.invoke(
    'household-food-assistant',
    { body: { action, ...payload } },
  )
  if (error || data?.error)
    throw Error(data?.error || 'Нет ответа от помощника.')
  return data
}

async function photoData(file: File) {
  if (file.size > 20_000_000) throw Error('Выберите снимок размером до 20 МБ.')
  const url = URL.createObjectURL(file)
  try {
    const photo = new Image()
    photo.src = url
    await photo.decode()
    const scale = Math.min(
      1,
      960 / Math.max(photo.naturalWidth, photo.naturalHeight),
    )
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw Error('Не удалось подготовить фото.')
    context.drawImage(photo, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.72)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function AssistantFood({
  c,
  edit,
}: {
  c: Controls
  edit: (recipe: Recipe) => void
}) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [names, setNames] = useState<string[] | null>(null)
  const [dish, setDish] = useState<Recipe | null>(null)
  const [mode, select] = useState('dish')
  const [selected, setSelected] = useState<string[]>([])
  const { profile } = usePersonal(c)
  useEffect(() => {
    let active = true
    request('status')
      .then((r) => {
        if (active) setEnabled(r.enabled === true)
      })
      .catch(() => {
        if (active) fail('Не удалось проверить доступность помощника.')
      })
    return () => {
      active = false
    }
  }, [])

  if (enabled === null)
    return <p role="status">{error || 'Проверяем доступность…'}</p>
  if (!enabled)
    return (
      <p>
        Подсказки модели выключены. Вы можете добавить свой рецепт и пополнить
        запасы вручную.
      </p>
    )
  return (
    <>
      <div className="tabs">
        {[
          ['dish', 'Придумать блюдо'],
          ['photo', 'Продукты на фото'],
        ].map(([value, name]) => (
          <button
            key={value}
            aria-pressed={mode === value}
            disabled={busy}
            onClick={() => {
              select(value)
              fail('')
              setDish(null)
              setNames(null)
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <form
        key={mode}
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const form = new FormData(e.currentTarget)
          setBusy(true)
          fail('')
          setNames(null)
          setDish(null)
          setSelected([])
          try {
            if (mode === 'dish') {
              const r = await request('dish', {
                prompt: String(form.get('prompt')).trim(),
              })
              setDish(
                adaptDairy(
                  { ...r.dish, id: id(), meals: ['Обед', 'Ужин'], servings: 1 },
                  profile?.lactoseFree ?? false,
                ),
              )
            } else {
              const file = form.get('photo')
              if (!(file instanceof File) || !file.size)
                throw Error('Выберите фото.')
              const r = await request('photo', { image: await photoData(file) })
              setNames(r.names)
            }
          } catch (ex) {
            fail(
              ex instanceof Error
                ? ex.message
                : 'Не удалось обработать запрос.',
            )
          } finally {
            setBusy(false)
          }
        }}
      >
        {mode === 'dish' ? (
          <label>
            Из чего хотите приготовить?
            <textarea
              name="prompt"
              required
              maxLength={350}
              rows={2}
              placeholder="Продукты и пожелания"
            />
          </label>
        ) : (
          <label>
            Фото продуктов
            <input type="file" name="photo" accept="image/*" required />
          </label>
        )}
        <p className="byline">
          {mode === 'dish' ? 'Текст запроса' : 'Уменьшенный снимок'} будет
          отправлен в OpenAI. Бытовка сохранит только то, что вы подтвердите.
        </p>
        <button
          className="primary"
          disabled={busy || (mode === 'dish' && !profile)}
        >
          {busy
            ? 'Обрабатываем…'
            : mode === 'dish'
              ? 'Предложить рецепт'
              : 'Отправить фото и разобрать'}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {dish && (
        <section>
          <h3>{dish.title}</h3>
          <p>
            {dish.items
              .map((i) => i.name + ' ' + i.qty + ' ' + i.unit)
              .join(', ')}
          </p>
          <p>{dish.steps}</p>
          <button onClick={() => edit(dish)}>
            Проверить и сохранить рецепт
          </button>
        </section>
      )}
      {names?.length === 0 && <p>Подходящие продукты на фото не найдены.</p>}
      {!!names?.length && (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            const rows: Ingredient[] = []
            for (const [i, name] of names.entries()) {
              if (!selected.includes(name)) continue
              const qty = Number(f.get('qty-' + i))
              if (!Number.isFinite(qty) || qty <= 0) {
                fail('Укажите фактическое количество для выбранных продуктов.')
                return
              }
              rows.push({ name, qty, unit: String(f.get('unit-' + i)) })
            }
            if (!rows.length) return
            if (
              await c.save((h) => {
                for (const item of rows) {
                  const present = h.stock.find((r) => key(r) === key(item))
                  if (present) present.qty = item.qty
                  else h.stock.push(item)
                }
                h.cartTransferred = ''
                h.cartConfirmed = ''
              })
            ) {
              c.close()
              c.notify('Остатки обновлены.')
            }
          }}
        >
          <h3>Сверить остатки</h3>
          <p>
            Отметьте продукты и введите общий остаток. Это количество заменит
            прежнее значение в тех же единицах.
          </p>
          {names.map((name, i) => (
            <div key={name}>
              <label className="draftcheck">
                <input
                  type="checkbox"
                  checked={selected.includes(name)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, name]
                        : selected.filter((n) => n !== name),
                    )
                  }
                />{' '}
                {name}
              </label>
              {selected.includes(name) && (
                <FieldGrid>
                  <label>
                    Остаток
                    <input
                      type="number"
                      step="any"
                      min="0.001"
                      max="100000"
                      required
                      name={'qty-' + i}
                    />
                  </label>
                  <label>
                    Единица
                    <select name={'unit-' + i}>
                      {['шт', 'г', 'мл'].map((u) => (
                        <option key={u}>{u}</option>
                      ))}
                    </select>
                  </label>
                </FieldGrid>
              )}
            </div>
          ))}
          <button className="primary" disabled={!selected.length}>
            Подтвердить остатки
          </button>
        </form>
      )}
    </>
  )
}
