import { useEffect, useRef, useState } from 'react'
import { humanError, rpc } from './backend'
import { shopApi } from './catalog'
import { Action, fd } from './ui'

type Store = { id: string; address: string; format?: string }
type Match = Store & { distance?: number }
const formats: Record<string, string> = {
  super: 'Супер Лента',
  hyper: 'Гипер Лента',
  mm: 'Мини Лента',
  econom: 'Лента Эконом',
}

export function StorePicker({ onSelect }: { onSelect: (id: string) => void }) {
  const [saved, setSaved] = useState<Store | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, wait] = useState(false)
  const [message, report] = useState('Загружаем ваш магазин…')
  const [denied, setDenied] = useState(false)
  const [matches, setMatches] = useState<Match[]>([])
  const sequence = useRef(0)
  useEffect(() => {
    const request = ++sequence.current
    rpc<Store | null>('my_store')
      .then((store) => {
        if (request !== sequence.current) return
        setSaved(store)
        onSelect(store?.id ?? '')
        setOpen(!store)
        report('')
      })
      .catch((e) => {
        if (request === sequence.current) {
          report(humanError(e))
          setOpen(true)
        }
      })
    return () => {
      ++sequence.current
    }
  }, [onSelect])

  async function search(criteria: Record<string, unknown>, request: number) {
    if (request !== sequence.current) return
    wait(true)
    setDenied(false)
    setMatches([])
    report('Ищем ближайшие магазины…')
    try {
      const result = await shopApi('nearest', criteria)
      if (request !== sequence.current) return
      const stores: Match[] = result.stores.filter(
        (store: Match) => !criteria.nearAddress || store.id !== saved?.id,
      )
      setMatches(stores)
      report(
        stores.length
          ? result.addressUsed || 'Ближайшие магазины'
          : 'Магазинов рядом не найдено. Уточните адрес.',
      )
    } catch (e) {
      if (request === sequence.current) report(humanError(e))
    } finally {
      if (request === sequence.current) wait(false)
    }
  }
  function locate() {
    const request = ++sequence.current
    setDenied(false)
    setMatches([])
    if (!navigator.geolocation) {
      report('Это устройство не сообщает геопозицию. Введите город и улицу.')
      return
    }
    wait(true)
    report('Определяем местоположение…')
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        void search(
          { lat: pos.coords.latitude, lon: pos.coords.longitude },
          request,
        ),
      (error) => {
        if (request !== sequence.current) return
        wait(false)
        setDenied(error.code === 1)
        report(
          error.code === 1
            ? 'Доступ к геопозиции выключен. Разрешите его или введите адрес.'
            : error.code === 3
              ? 'Устройство не успело определить координаты. Попробуйте ещё раз или введите адрес.'
              : 'Не удалось определить местоположение. Введите адрес или повторите поиск.',
        )
      },
      { timeout: 10000 },
    )
  }
  async function choose(store: Match) {
    wait(true)
    try {
      const value = {
        id: store.id,
        address: store.address,
        format: store.format,
      }
      await rpc('set_my_store', { selection: value })
      setSaved(value)
      onSelect(value.id)
      setOpen(false)
      setMatches([])
      report('')
      setDenied(false)
    } catch (e) {
      report(humanError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="settings-group">
      <h3>Магазин доставки</h3>
      {saved && (
        <div className="row">
          <span className="flex">
            <strong>{formats[saved.format ?? ''] || 'Лента'}</strong>
            <small>{saved.address}</small>
          </span>
          <Action
            variant="quiet"
            disabled={busy}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Закрыть выбор' : 'Сменить'}
          </Action>
        </div>
      )}
      {open && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              void search(
                { city: fd(f, 'city'), q: fd(f, 'street') },
                ++sequence.current,
              )
            }}
          >
            <label>
              Город
              <input
                name="city"
                autoComplete="address-level2"
                required
                maxLength={80}
              />
            </label>
            <label>
              Улица или адрес
              <input
                name="street"
                autoComplete="street-address"
                placeholder="Например, Уральская улица"
                required
                maxLength={90}
              />
            </label>
            <button disabled={busy}>Найти по адресу</button>
          </form>
          <div className="actions">
            <Action disabled={busy} onClick={locate}>
              Найти рядом со мной
            </Action>
            {saved && (
              <Action
                disabled={busy}
                onClick={() =>
                  search({ nearAddress: saved.address }, ++sequence.current)
                }
              >
                Рядом с этим магазином
              </Action>
            )}
          </div>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {denied && (
        <details open>
          <summary>Как разрешить геопозицию</summary>
          <p>
            На iPhone откройте Бытовку в Safari. В меню страницы выберите
            «Настройки сайта» → «Геопозиция» → «Спрашивать» или «Разрешить». В
            настройках iPhone проверьте «Конфиденциальность и безопасность» →
            «Службы геолокации» → «Сайты Safari».
          </p>
          <p>
            В Chrome откройте настройки сайта рядом с адресной строкой и
            разрешите доступ к местоположению. Затем повторите поиск.
          </p>
        </details>
      )}
      {open &&
        matches.map((store) => (
          <button
            className="product"
            key={store.id}
            disabled={busy}
            onClick={() => choose(store)}
          >
            <span>
              <strong>{formats[store.format ?? ''] || 'Лента'}</strong>
              <small>{store.address}</small>
            </span>
            {typeof store.distance === 'number' && (
              <small>
                {new Intl.NumberFormat('ru', {
                  maximumFractionDigits: 1,
                }).format(store.distance / 1000)}{' '}
                км
              </small>
            )}
          </button>
        ))}
    </section>
  )
}
