import { useEffect, useState } from 'react'
import { humanError, rpc } from './backend'
import type { Controls } from './types'
import { fd, FieldGrid } from './ui'
import { AccessSettings } from './AccessSettings'
import { BackupSettings } from './BackupSettings'
import { PersonalSettings } from './PersonalSettings'
import { vapidPublic } from './vapidPublic'
function bytes(input: string) {
  const normal = input.replaceAll('-', '+').replaceAll('_', '/')
  return Uint8Array.from(
    atob(normal + '='.repeat((4 - (normal.length % 4)) % 4)),
    (s) => s.charCodeAt(0),
  )
}
function LeaveDevice({
  leave,
  close,
}: {
  leave: () => void
  close: () => void
}) {
  const [message, setMessage] = useState('')
  const [busy, wait] = useState(false)
  const [hasOther, setHasOther] = useState(false)
  const [checkedOther, checkOther] = useState(false)
  useEffect(() => {
    let active = true
    rpc<{ devices: { current: boolean }[] }>('access')
      .then((access) => {
        if (active)
          setHasOther(!!access?.devices?.some((device) => !device.current))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const code = fd(new FormData(e.currentTarget), 'recovery')
        wait(true)
        try {
          if (
            (hasOther && checkedOther) ||
            (await rpc<boolean>('check_recovery', { code }))
          )
            await leave()
          else
            setMessage(
              'Код не подходит. Вернитесь в настройки, получите новый код и сохраните его.',
            )
        } catch (error) {
          setMessage(humanError(error))
        } finally {
          wait(false)
        }
      }}
    >
      <p>
        Дом и общие данные сохранятся на сервере. На этом устройстве завершится
        сеанс и будет очищена локальная копия. Чтобы вернуться под своим именем,
        понадобится действующий код восстановления.
      </p>
      <p>
        Перед выходом вставьте код из вашего хранилища. Проверка не расходует
        код. Если вы его не сохранили, нажмите «Отмена» и получите новый в
        разделе «Доступ к дому».
      </p>
      {hasOther && (
        <label className="draftcheck">
          <input
            type="checkbox"
            checked={checkedOther}
            onChange={(e) => checkOther(e.target.checked)}
          />
          Я проверил, что мой профиль открыт на другом устройстве
        </label>
      )}
      {!checkedOther && (
        <label>
          Сохранённый код восстановления
          <input
            type="password"
            name="recovery"
            required
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
      )}
      {message && <p role="alert">{message}</p>}
      <div className="actions">
        <button type="button" disabled={busy} onClick={close}>
          Отмена
        </button>
        <button disabled={busy}>
          {checkedOther ? 'Выйти' : 'Проверить код и выйти'}
        </button>
      </div>
    </form>
  )
}

export function Settings({ c, leave }: { c: Controls; leave: () => void }) {
  const [msg, set] = useState(''),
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
      <PersonalSettings c={c} />
      <h3>Участники</h3>
      <p>
        {c.v.members
          .map((m) => m.name + (m.id === c.v.me ? ' (вы)' : ''))
          .join(' · ')}
      </p>
      {!c.demo && <AccessSettings />}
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
              h.cleanupAfterCooking = f.has('cleanup')
              h.tz = tz
              h.quietStart = start
              h.quietEnd = end
              if (f.has('bias')) h.weightBias = Number(f.get('bias'))
            })
          )
            c.close()
        }}
      >
        <label className="draftcheck">
          <input
            type="checkbox"
            name="cleanup"
            defaultChecked={!!c.v.doc.cleanupAfterCooking}
          />
          После готовки добавлять дело «Убрать кухню и помыть посуду»
        </label>
        <label>
          Часовой пояс дома
          <input name="tz" defaultValue={c.v.doc.tz} required />
        </label>
        <FieldGrid>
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
        </FieldGrid>
        {c.v.members.length > 1 && (
          <label>
            Распределение нагрузки
            <select name="bias" defaultValue={c.v.doc.weightBias ?? 1}>
              <option value="1">Баллы и число дел</option>
              <option value="3">Больше учитывать вес</option>
              <option value="0">Только число дел</option>
            </select>
          </label>
        )}
        <button>Сохранить настройки</button>
      </form>
      {!c.demo && (
        <button className="wide" disabled={working} onClick={push}>
          Включить уведомления
        </button>
      )}
      {msg && <p role="status">{msg}</p>}
      {!c.demo && <BackupSettings c={c} />}
      <button
        className="text"
        onClick={() => {
          const back = () =>
            c.show('Дом и участники', <Settings c={c} leave={leave} />)
          if (c.demo) leave()
          else
            c.show(
              'Выйти на этом устройстве?',
              <LeaveDevice leave={leave} close={back} />,
              back,
            )
        }}
      >
        {c.demo ? 'Закрыть пример' : 'Выйти на этом устройстве'}
      </button>
    </>
  )
}
