import { useEffect, useRef, useState } from 'react'
import { db } from './backend'
import type { Controls } from './types'

type State = {
  owner: boolean
  configured: boolean
  linked: boolean
  shared: boolean
  version: number
  options?: { key: string; name: string; previous: boolean }[]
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
    if (!state?.checkedAt) return
    const timer = setTimeout(expire, 180_000)
    const hide = () => {
      if (document.hidden) expire()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [state?.checkedAt])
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
        set(next)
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
    <section className="card">
      <h3>Бюджет закупки</h3>
      <p>
        {totalMinor === null
          ? 'Стоимость товаров станет известна после подбора цен и упаковок.'
          : 'Товары на ' + rub(totalMinor)}
      </p>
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
        <div className="stack">
          <button disabled={busy} onClick={() => run('options')}>
            {state.linked
              ? 'Сменить банковский счёт'
              : 'Выбрать банковский счёт'}
          </button>
          {state.options?.map((o) => (
            <button
              key={o.key}
              disabled={busy}
              onClick={() => run('select', { selection: o.key })}
            >
              {o.name}
              {o.previous ? ' · выбран ранее' : ''}
            </button>
          ))}
          {state.linked && (
            <>
              {c.v.members.length > 1 && (
                <label>
                  <input
                    type="checkbox"
                    checked={state.shared}
                    disabled={busy}
                    onChange={(e) => run('share', { share: e.target.checked })}
                  />{' '}
                  Показывать дому, хватает ли денег на проверенную корзину
                </label>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={reveal}
                  disabled={busy}
                  onChange={(e) => {
                    setReveal(e.target.checked)
                    expire()
                  }}
                />{' '}
                Показать мне точный остаток при проверке
              </label>
            </>
          )}
          {state.configured && (
            <button
              disabled={busy}
              onClick={() => {
                setReveal(false)
                run('disconnect')
              }}
            >
              Отключить банковский счёт
            </button>
          )}
        </div>
      )}
      {state?.linked && (
        <button disabled={busy} onClick={() => run('check', { reveal })}>
          Сверить с банковским счётом
        </button>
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
