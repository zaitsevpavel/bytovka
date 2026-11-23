import { useState } from 'react'
import { rpc } from './backend'
import type { Controls } from './types'
import { fd } from './ui'
import { vapidPublic } from './vapidPublic'
function bytes(input: string) {
  const normal = input.replaceAll('-', '+').replaceAll('_', '/')
  return Uint8Array.from(
    atob(normal + '='.repeat((4 - (normal.length % 4)) % 4)),
    (s) => s.charCodeAt(0),
  )
}
export function Settings({ c, leave }: { c: Controls; leave: () => void }) {
  const [invite, showInvite] = useState(''),
    [msg, set] = useState(''),
    [working, wait] = useState(false)
  const push = async () => {
    if (
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    ) {
      set(
        'На iPhone добавьте Бытовку на экран «Домой» через меню «Поделиться» и откройте с иконки.',
      )
      return
    }
    if (
      Notification.permission !== 'granted' &&
      (await Notification.requestPermission()) !== 'granted'
    ) {
      set('Уведомления выключены. Их можно разрешить в настройках устройства.')
      return
    }
    wait(true)
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, r) =>
          setTimeout(
            () =>
              r(
                Error(
                  'Откройте установленное приложение и попробуйте ещё раз.',
                ),
              ),
            7000,
          ),
        ),
      ])
      const sub =
        (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: bytes(vapidPublic),
        }))
      await rpc('push_sub', { subscription: sub.toJSON() })
      set('Уведомления включены на этом устройстве.')
    } catch (e) {
      set((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <h3>Участники</h3>
      <p>
        {c.v.members
          .map((m) => m.name + (m.id === c.v.me ? ' (вы)' : ''))
          .join(' · ')}
      </p>
      {!c.demo && (
        <div className="stack">
          <button
            onClick={async () => {
              try {
                const code = await rpc<string>('invite')
                showInvite(
                  location.origin + location.pathname + '#invite=' + code,
                )
              } catch {
                set('Не удалось получить приглашение.')
              }
            }}
          >
            Пригласить участника
          </button>
          {invite && (
            <>
              <label>
                Одноразовая ссылка на 3 дня
                <input
                  readOnly
                  value={invite}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </label>
              <button
                onClick={() =>
                  navigator.clipboard
                    .writeText(invite)
                    .then(() => set('Ссылка скопирована'))
                    .catch(() => set('Выделите и скопируйте ссылку выше.'))
                }
              >
                Скопировать приглашение
              </button>
            </>
          )}
        </div>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget),
            tz = fd(f, 'tz'),
            start = Number(f.get('start')),
            end = Number(f.get('end'))
          try {
            new Intl.DateTimeFormat('ru', { timeZone: tz })
          } catch {
            set('Укажите часовой пояс, например Europe/Moscow.')
            return
          }
          if (start >= end) {
            set('Конец окна должен быть позже начала.')
            return
          }
          if (
            await c.save((h) => {
              h.tz = tz
              h.quietStart = start
              h.quietEnd = end
              h.weightBias = Number(f.get('bias'))
            })
          )
            c.close()
        }}
      >
        <label>
          Часовой пояс дома
          <input name="tz" defaultValue={c.v.doc.tz} required />
        </label>
        <div className="fields">
          <label>
            Пуши с, час
            <input
              name="start"
              type="number"
              min="0"
              max="23"
              required
              defaultValue={c.v.doc.quietStart}
            />
          </label>
          <label>
            До, час
            <input
              name="end"
              type="number"
              min="1"
              max="24"
              required
              defaultValue={c.v.doc.quietEnd}
            />
          </label>
        </div>
        <label>
          Распределение нагрузки
          <select name="bias" defaultValue={c.v.doc.weightBias ?? 1}>
            <option value="1">Баллы и число дел</option>
            <option value="3">Больше учитывать вес</option>
            <option value="0">Только число дел</option>
          </select>
        </label>
        <button>Сохранить настройки</button>
      </form>
      {!c.demo && (
        <button className="wide" disabled={working} onClick={push}>
          Включить уведомления
        </button>
      )}
      {msg && <p role="status">{msg}</p>}
      <button className="text" onClick={leave}>
        {c.demo ? 'Закрыть пример' : 'Выйти на этом устройстве'}
      </button>
    </>
  )
}
