import { useEffect, useRef, useState } from 'react'
import { db } from './backend'
import type { Controls } from './types'

type State = {
  owner: boolean
  configured: boolean
  linked: boolean
  shared: boolean
  version: number
  options?: { key: string; name: string; previous: boolean; amount?: number }[]
  enough?: boolean | null
  amount?: number
  checkedAt?: string
}
const rub = (minor: number) =>
  (minor / 100).toLocaleString('ru-RU', { style: 'currency', currency: 'RUB' })
const messages: Record<string, string> = {
  await_owner: 'Владелец ещё не сверил эту стоимость товаров.',
  changed: 'Настройки счёта изменились. Обновите подключение.',
  select_account: 'Выберите действующий рублёвый дебетовый счёт.',
  sign_in: 'Откройте приложение с устройства участника дома.',
}
async function requestBudget(body: Record<string, unknown>): Promise<State> {
  const { data, error } = await db.functions.invoke('household-budget', {
    body,
  })
  if (error) {
    const code = await error.context
      ?.json?.()
      .then((j: { code?: string }) => j?.code)
      .catch(() => null)
    throw new Error(
      messages[code] ||
        'Баланс сейчас недоступен. Можно указать бюджет вручную.',
    )
  }
  return data
}
export function Budget({
  c,
  totalMinor,
}: {
  c: Controls
  totalMinor: number | null
}) {
  const [state, set] = useState<State>(),
    [manual, setManual] = useState(''),
    [busy, setBusy] = useState(false),
    [message, say] = useState(''),
    [reveal, setReveal] = useState(false)
  const epoch = useRef(0)
  const expire = () =>
    set(
      (s) =>
        s && {
          ...s,
          enough: undefined,
          amount: undefined,
          checkedAt: undefined,
        },
    )
  useEffect(() => {
    const current = ++epoch.current
    set(undefined)
    setBusy(false)
    say('')
    setReveal(false)
    if (!c.demo)
      requestBudget({ action: 'state' })
        .then((s) => {
          if (epoch.current === current) set(s)
        })
        .catch(() => {})
    return () => {
      ++epoch.current
    }
  }, [c.demo, c.v.me, c.v.home, totalMinor])
  useEffect(() => {
    setManual('')
  }, [c.v.me, c.v.home])
  useEffect(() => {
    if (!state?.checkedAt && !state?.options) return
    const clear = () => {
      expire()
      set((s) => s && { ...s, options: undefined })
    }
    const timer = setTimeout(clear, 180_000)
    const hide = () => {
      if (document.hidden) clear()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [state?.checkedAt, state?.options])
  const run = async (action: string, params: Record<string, unknown> = {}) => {
    const current = ++epoch.current
    expire()
    setBusy(true)
    say('')
    try {
      const next = await requestBudget({
        action,
        expected: state?.version,
        total: totalMinor,
        ...params,
      })
      if (current === epoch.current) {
        set(document.hidden ? { ...next, options: undefined, amount: undefined } : next)
        if (next.options?.length === 0)
          say('Доступных рублёвых дебетовых счетов нет.')
      }
    } catch (e) {
      if (current === epoch.current) {
        say((e as Error).message)
        const next = await requestBudget({ action: 'state' }).catch(
          () => undefined,
        )
        if (current === epoch.current) set(next)
      }
    } finally {
      if (current === epoch.current) setBusy(false)
    }
  }
  const parsed = manual.trim().replace(',', '.'),
    valid = /^\d{1,12}(?:\.\d{1,2})?$/.test(parsed)
  const result = (enough: boolean) =>
    enough
      ? 'На товары хватает. Доставка и сборы уточняются в магазине.'
      : 'На выбранные товары не хватает.'
  return (
    <section className="card store budget stack">
      <div>
        <h3>Бюджет закупки</h3>
        <p>
          {totalMinor === null
            ? 'Стоимость товаров появится после подбора цен.'
            : 'Товары на ' + rub(totalMinor)}
        </p>
      </div>
      <label>
        Мой бюджет, ₽
        <input
          inputMode="decimal"
          placeholder="Введите сумму"
          value={manual}
          onChange={(e) => setManual(e.target.value)}
        />
      </label>
      {manual && !valid && (
        <p>Введите сумму в рублях с точностью до копейки.</p>
      )}
      {valid && totalMinor !== null && (
        <p>{result(Math.round(Number(parsed) * 100) >= totalMinor)}</p>
      )}
      {state?.owner && (
        <div className="budget-bank stack">
          <div className="actions">
            <button
              disabled={busy}
              onClick={() =>
                state.options
                  ? set({ ...state, options: undefined })
                  : run('options')
              }
              aria-expanded={!!state.options}
            >
              {state.options
                ? 'Закрыть список счетов'
                : state.linked
                  ? 'Сменить счёт'
                  : 'Выбрать счёт'}
            </button>
            {state.configured && (
              <button
                disabled={busy}
                onClick={() => {
                  setReveal(false)
                  run('disconnect')
                }}
              >
                Отключить счёт
              </button>
            )}
          </div>
          {!!state.options?.length && (
            <div className="stack" role="group" aria-label="Банковские счета">
              {state.options.map((o) => (
                <button
                  className="budget-account"
                  key={o.key}
                  disabled={busy}
                  onClick={() => run('select', { selection: o.key })}
                >
                  <span>
                    {o.name}
                    {o.previous && (
                      <small>{state.linked ? 'Текущий счёт' : 'Выбран ранее'}</small>
                    )}
                  </span>
                  {typeof o.amount === 'number' && (
                    <strong>{rub(o.amount)}</strong>
                  )}
                </button>
              ))}
            </div>
          )}
          {state.linked && (
            <>
              {c.v.members.length > 1 && (
                <label className="draftcheck">
                  <input
                    type="checkbox"
                    checked={state.shared}
                    disabled={busy}
                    onChange={(e) => run('share', { share: e.target.checked })}
                  />
                  Сообщать участникам дома, хватает ли денег на корзину
                </label>
              )}
              <label className="draftcheck">
                <input
                  type="checkbox"
                  checked={reveal}
                  disabled={busy}
                  onChange={(e) => {
                    setReveal(e.target.checked)
                    expire()
                  }}
                />
                Показать остаток при сверке
              </label>
            </>
          )}
        </div>
      )}
      {state?.linked && (
        <div className="actions">
          <button disabled={busy} onClick={() => run('check', { reveal })}>
            Сверить со счётом
          </button>
        </div>
      )}
      {!state && !c.demo && (
        <button disabled={busy} onClick={() => run('state')}>
          Проверить подключение банка
        </button>
      )}
      {state?.checkedAt && (
        <p aria-live="polite">
          {typeof state.enough === 'boolean' && result(state.enough) + ' '}
          {typeof state.amount === 'number' &&
            'Остаток ' + rub(state.amount) + '. '}
          Проверено в{' '}
          {new Date(state.checkedAt).toLocaleTimeString('ru-RU', {
            hour: '2-digit',
            minute: '2-digit',
          })}
          .
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  )
}
