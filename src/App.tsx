import { purchaseRows } from './purchase'
import { overdueBatch } from './menu'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { db, enter, humanError, read, rpc, type View } from './backend'
import {
  initial,
  key,
  id,
  monday,
  newSlot,
  plus,
  shopping,
  today,
  type Home,
} from './domain'
import { Icon, pretty, Sheet, fd, PageHeader, Panel } from './ui'
import { TaskEditor, TaskRow, Tasks } from './Tasks'
import { Food } from './Food'
import { Shopping } from './Shopping'
import type { Controls, SheetTitle } from './types'
import { Settings } from './Settings'
const screens = [
  ['home', 'Сегодня'],
  ['food', 'Еда'],
  ['shop', 'Покупки'],
  ['tasks', 'Дела'],
] as const
type Screen = (typeof screens)[number][0]
const cache = 'bytovka-view-v1',
  demoKey = 'bytovka-demo-v1'
function getCached(key: string): View | null {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}
function store(key: string, value: View) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* The live view remains available when storage is full. */
  }
}
function sample(): View {
  const d = initial(),
    day = today(d.tz)
  d.tasks.push(
    {
      id: id(),
      title: 'Разобрать стирку',
      date: day,
      time: '20:00',
      soft: '',
      repeat: 'weekly',
      owner: 'one',
      assigned: '',
      weight: 2,
      priority: 'Важно',
      skip: 0,
      done: false,
    },
    {
      id: id(),
      title: 'Полить растения',
      date: plus(day, 1),
      time: '21:00',
      soft: '',
      repeat: 'weekly',
      owner: 'one',
      assigned: '',
      weight: 1,
      priority: 'По возможности',
      skip: 0,
      done: false,
    },
  )
  const slot = newSlot(day, 'Ужин', d.recipes[1], 1, 'one')
  slot.yield = 2
  d.slots.push(slot, {
    ...slot,
    id: id(),
    date: plus(day, 1),
    meal: 'Обед',
    mode: 'Разогреть',
  })
  d.approved = [monday(day)]
  d.stock = [{ name: 'Рис', qty: 150, unit: 'г' }]
  return {
    home: 'demo',
    me: 'one',
    members: [{ id: 'one', name: 'Я' }],
    revision: 0,
    doc: d,
  }
}
export default function App() {
  const [v, setView] = useState<View | null>(null),
    [demo, setDemo] = useState(false),
    [tab, setTab] = useState<Screen>('home'),
    [busy, setBusy] = useState(false),
    [loading, start] = useState(true),
    [offline, setOffline] = useState(!navigator.onLine),
    [note, notify] = useState(''),
    [sheets, setSheets] = useState<
      {
        id: number
        title: SheetTitle
        node: ReactNode | ((current: Controls) => ReactNode)
        dismiss?: () => void
      }[]
    >([])
  const sheetId = useRef(0)
  const current = useRef<View | null>(null),
    pending = useRef(false),
    demoRef = useRef(false),
    readSequence = useRef(0)
  const set = (value: View | null) => {
    current.current = value
    setView(value)
  }
  const [invite, setInvite] = useState(() => {
    const hash = location.hash.slice(1)
    return hash.startsWith('invite=') ? hash.slice(7) : ''
  })
  const go = (next: Screen) => {
    setTab(next)
    history.replaceState(null, '', '#' + next)
    window.scrollTo({ top: 0 })
  }
  const close = useCallback(() => setSheets([]), [])
  const back = useCallback(
    (levels: number) => setSheets((stack) => stack.slice(0, -levels)),
    [],
  )
  const closeSheet = useCallback(() => back(1), [back])
  const show: Controls['show'] = (title, node, dismiss) =>
    setSheets([{ id: ++sheetId.current, title, node, dismiss }])
  const push: Controls['push'] = (title, node, dismiss) => {
    const sheet = { id: ++sheetId.current, title, node, dismiss }
    setSheets((stack) => [...stack, sheet])
  }
  const clearPrivateView = useCallback(() => {
    readSequence.current++
    localStorage.removeItem(cache)
    set(null)
    close()
  }, [close])
  const refresh = useCallback(async () => {
    if (demoRef.current || pending.current) return
    const sequence = ++readSequence.current
    try {
      const value = await read()
      if (
        demoRef.current ||
        pending.current ||
        sequence !== readSequence.current
      )
        return
      if (value) {
        if (
          !current.current ||
          value.home !== current.current.home ||
          value.revision >= current.current.revision
        ) {
          set(value)
          store(cache, value)
        }
      } else {
        if (current.current)
          notify('С этого устройства больше нет доступа к дому.')
        clearPrivateView()
      }
      setOffline(false)
    } catch (e) {
      if (demoRef.current || sequence !== readSequence.current) return
      const message = e instanceof Error ? e.message : String(e)
      if (
        !navigator.onLine ||
        /fetch|network|load failed|offline|timeout/i.test(message)
      ) {
        if (!current.current) set(getCached(cache))
        setOffline(true)
      } else {
        clearPrivateView()
        notify(humanError(e))
      }
    } finally {
      start(false)
    }
  }, [clearPrivateView])
  useEffect(() => {
    void refresh()
    const listen = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const network = () => {
      setOffline(!navigator.onLine)
      if (navigator.onLine) void refresh()
    }
    const forget = (event: StorageEvent) => {
      if (!demoRef.current && event.key === cache && event.newValue === null)
        clearPrivateView()
    }
    const route = () => {
      const [hash, task] = location.hash.slice(1).split('/')
      if (screens.some(([k]) => k === hash)) setTab(hash as Screen)
      if (hash === 'tasks' && task)
        setTimeout(
          () =>
            document
              .getElementById('task-' + task)
              ?.scrollIntoView({ block: 'center' }),
          150,
        )
    }
    route()
    const timer = window.setInterval(listen, 18000)
    document.addEventListener('visibilitychange', listen)
    window.addEventListener('online', network)
    window.addEventListener('offline', network)
    window.addEventListener('hashchange', route)
    window.addEventListener('storage', forget)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', listen)
      window.removeEventListener('online', network)
      window.removeEventListener('offline', network)
      window.removeEventListener('hashchange', route)
      window.removeEventListener('storage', forget)
    }
  }, [refresh, clearPrivateView])
  useEffect(() => {
    if (note) {
      const t = setTimeout(() => notify(''), 6500)
      return () => clearTimeout(t)
    }
  }, [note])
  const save = async (edit: (home: Home) => void) => {
    if (!v || pending.current) return false
    if (!demo && (offline || !navigator.onLine)) {
      notify('Для изменений нужно подключение к сети.')
      return false
    }
    if (
      current.current?.revision !== v.revision ||
      current.current.members.length !== v.members.length
    ) {
      close()
      notify('Данные обновились. Повторите действие.')
      return false
    }
    pending.current = true
    setBusy(true)
    try {
      const doc = structuredClone(v.doc)
      edit(doc)
      const value = demo
        ? { ...v, doc, revision: v.revision + 1 }
        : await rpc<View>('save', { expected: v.revision, updated: doc })
      set(value)
      store(demo ? demoKey : cache, value)
      return true
    } catch (e) {
      notify(humanError(e))
      if (!demo) {
        close()
        setTimeout(() => void refresh(), 0)
      }
      return false
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const [entry, setEntry] = useState(false),
    [entryError, entryFail] = useState('')
  function showDemo() {
    demoRef.current = true
    setDemo(true)
    set(getCached(demoKey) || sample())
    setOffline(false)
    go('home')
  }
  const leave = async () => {
    if (!demo) {
      const { error } = await db.auth.signOut({ scope: 'local' })
      if (error) {
        notify(humanError(error))
        return
      }
      clearPrivateView()
    }
    demoRef.current = false
    setDemo(false)
    set(null)
    close()
    go('home')
  }
  const joined = async (f: FormData) => {
    setBusy(true)
    entryFail('')
    try {
      const entered = await enter(
        fd(f, 'code'),
        fd(f, 'name'),
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      )
      const { recovery, ...view } = entered
      readSequence.current++
      set(view)
      store(cache, view)
      setInvite('')
      go('home')
      if (recovery)
        show(
          'Код восстановления',
          <>
            <p>
              Сохраните этот код в менеджере паролей. Он открывает ваш профиль
              на другом устройстве. После входа сохраните новый код взамен
              использованного.
            </p>
            <code className="code">{recovery}</code>
            <button
              onClick={() =>
                navigator.clipboard
                  .writeText(recovery)
                  .then(() => notify('Код скопирован'))
                  .catch(() => notify('Выделите и скопируйте код вручную'))
              }
            >
              Скопировать код
            </button>
          </>,
        )
    } catch (e) {
      entryFail(humanError(e))
    } finally {
      setBusy(false)
    }
  }
  const day = v ? today(v.doc.tz) : '',
    c: Controls | null = v
      ? {
          v,
          day,
          demo,
          saving: busy,
          save,
          notify,
          show,
          push,
          back,
          close: closeSheet,
          refresh,
        }
      : null
  useEffect(() => {
    const [screen, task] = location.hash.slice(1).split('/')
    if (v && screen === 'tasks' && task) {
      setTab('tasks')
      requestAnimationFrame(() =>
        document
          .getElementById('task-' + task)
          ?.scrollIntoView({ block: 'center' }),
      )
    }
  }, [v?.home])
  const who = (person: string) =>
    v?.members.find((m) => m.id === person)?.name || 'Не назначен'
  const meal = v?.doc.slots
      .filter((s) => s.date >= day)
      .sort((a, b) => a.date.localeCompare(b.date))[0],
    tasks =
      v?.doc.tasks
        .filter((t) => !t.done)
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)) || []
  const missingCook = meal && v && overdueBatch(v.doc.slots, meal, day)
  return (
    <div className={v ? 'frame signed-in' : 'frame'}>
      <header>
        <div className="brand">
          <img src="./icon-192.png" width="34" height="34" alt="" />
          <span>Бытовка</span>
        </div>
        {v && c && (
          <button
            className="icon"
            aria-label="Настройки дома"
            onClick={() =>
              show('Дом и участники', (current) => (
                <Settings c={current} leave={leave} />
              ))
            }
          >
            <Icon name="settings" />
          </button>
        )}
      </header>
      {loading && !v ? (
        <main>
          <p role="status">Открываем дом…</p>
        </main>
      ) : !v ? (
        <main className="welcome">
          <div className="welcomehero">
            <img src="./icon-192.png" width="74" height="74" alt="" />
            <h1>Дом</h1>
            <p>Дела, меню и покупки на одной неделе.</p>
          </div>
          {entry || invite ? (
            <form
              className="card onboarding"
              onSubmit={(e) => {
                e.preventDefault()
                void joined(new FormData(e.currentTarget))
              }}
            >
              <h2>Войти в дом</h2>
              <p>
                Код нового дома создаст отдельный дом. Приглашение добавит вас в
                существующий, а код восстановления откроет ваш профиль.
              </p>
              <label>
                Ваше имя
                <input
                  name="name"
                  required
                  maxLength={60}
                  autoComplete="given-name"
                />
              </label>
              <label>
                Код нового дома, приглашение или код восстановления
                <input
                  name="code"
                  required
                  defaultValue={invite}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </label>
              {entryError && <p role="alert">{entryError}</p>}
              <button className="primary" disabled={busy}>
                {busy ? 'Открываем…' : 'Войти'}
              </button>
            </form>
          ) : (
            <button className="primary wide" onClick={() => setEntry(true)}>
              Войти или создать дом по коду
            </button>
          )}
          <button className="wide" onClick={showDemo}>
            Посмотреть пример
          </button>
        </main>
      ) : (
        v &&
        c && (
          <>
            <main className={tab === 'home' ? 'dashboard' : undefined}>
              {demo && (
                <div className="notice">
                  Пример на этом устройстве{' '}
                  <button onClick={leave}>Выйти из примера</button>
                </div>
              )}
              {offline && (
                <div className="notice">
                  Без связи · последняя сохранённая версия{' '}
                  <button onClick={refresh}>Повторить</button>
                </div>
              )}
              {tab === 'home' ? (
                <>
                  <p className="date">
                    {pretty(day, {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                    })}
                  </p>
                  <PageHeader title="Сегодня" />
                  <section className="todayhero">
                    <div className="herotop">
                      <Icon name="food" />
                      <span>
                        {meal
                          ? (meal.date === day
                              ? 'Сегодня'
                              : 'Ближайший приём пищи') +
                            ' · ' +
                            meal.meal
                          : 'Меню недели'}
                      </span>
                    </div>
                    <h2>{meal?.recipe.title || 'Что готовим?'}</h2>
                    <p>
                      {meal
                        ? (v.members.length > 1 ? who(meal.cook) + ' · ' : '') +
                          meal.mode.toLocaleLowerCase('ru') +
                          ' · ' +
                          meal.servings +
                          ' порц.'
                        : 'Выберите блюда на неделю, чтобы собрать список покупок.'}
                    </p>
                    {missingCook && (
                      <p className="hero-warning">
                        <Icon name="warning" size={16} />
                        Готовка за {pretty(missingCook.date)} не подтверждена
                      </p>
                    )}
                    <button onClick={() => go('food')}>
                      {meal ? 'Открыть меню' : 'Составить меню'}
                    </button>
                  </section>
                  <div className="sectionhead">
                    <h2>Ближайшие дела</h2>
                    <button className="text" onClick={() => go('tasks')}>
                      Все дела
                    </button>
                  </div>
                  <Panel>
                    {tasks.slice(0, 3).map((t) => (
                      <TaskRow key={t.id} c={c} t={t} />
                    ))}
                    {!tasks.length && (
                      <div className="empty">
                        <p>Открытых дел пока нет.</p>
                        <button
                          onClick={() =>
                            show('Новое дело', <TaskEditor c={c} />)
                          }
                        >
                          Добавить дело
                        </button>
                      </div>
                    )}
                  </Panel>
                  <button className="shoppinglink" onClick={() => go('shop')}>
                    <span className="tileicon">
                      <Icon name="shop" />
                    </span>
                    <span>
                      <strong>Чего не хватает</strong>
                      <small>
                        В списке покупок ·{' '}
                        {
                          purchaseRows(v.doc, shopping(v.doc, day, 7)).filter(
                            (i) => !v.doc.hidden.includes(key(i)),
                          ).length
                        }
                      </small>
                    </span>
                  </button>
                </>
              ) : tab === 'tasks' ? (
                <Tasks c={c} />
              ) : tab === 'food' ? (
                <Food c={c} />
              ) : (
                <Shopping c={c} />
              )}
            </main>
            <nav aria-label="Навигация дома">
              {screens.map(([k, label]) => (
                <button
                  key={k}
                  aria-current={k === tab ? 'page' : undefined}
                  onClick={() => go(k)}
                >
                  <Icon name={k} />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          </>
        )
      )}
      {sheets.map((modal, index) => (
        <Sheet
          key={modal.id}
          active={index === sheets.length - 1}
          title={
            typeof modal.title === 'string'
              ? modal.title
              : c
                ? modal.title(c)
                : ''
          }
          close={modal.dismiss ?? closeSheet}
        >
          {typeof modal.node === 'function' ? c && modal.node(c) : modal.node}
        </Sheet>
      ))}
      {note && (
        <aside role="status" className="toast">
          {note}
        </aside>
      )}
    </div>
  )
}
