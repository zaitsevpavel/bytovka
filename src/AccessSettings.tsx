import { useEffect, useState } from 'react'
import { humanError, rpc } from './backend'

type Device = {
  id: string
  label: string | null
  current: boolean
  added: string | null
}
type Access = { devices: Device[]; invites: { id: string; expires: string }[] }

export function AccessSettings() {
  const [access, setAccess] = useState<Access | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [share, setShare] = useState('')
  const [recovery, setRecovery] = useState('')
  useEffect(() => {
    let active = true
    rpc<Access | null>('access')
      .then((result) => {
        if (active) setAccess(result)
      })
      .catch((e) => {
        if (active) setMessage(humanError(e))
      })
    return () => {
      active = false
    }
  }, [])

  async function change(action: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try {
      await action()
      setAccess(await rpc<Access | null>('access'))
    } catch (e) {
      setMessage(humanError(e))
    } finally {
      setBusy(false)
    }
  }
  function copy(value: string) {
    navigator.clipboard
      .writeText(value)
      .then(() => setMessage('Скопировано'))
      .catch(() => setMessage('Выделите значение в поле и скопируйте вручную.'))
  }

  return (
    <fieldset className="stack" disabled={busy}>
      <legend>Доступ к дому</legend>
      <button
        onClick={() =>
          change(async () => {
            const code = await rpc<string>('invite')
            setShare(location.origin + location.pathname + '#invite=' + code)
          })
        }
      >
        Пригласить участника
      </button>
      {share && (
        <>
          <label>
            Одноразовая ссылка на 3 дня
            <input
              readOnly
              value={share}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <button onClick={() => copy(share)}>Скопировать приглашение</button>
        </>
      )}
      {access?.invites.map((invite) => (
        <div className="row" key={invite.id}>
          <span className="flex">
            Приглашение {invite.id.slice(0, 6)} · до{' '}
            {new Date(invite.expires).toLocaleString('ru', {
              dateStyle: 'short',
              timeStyle: 'short',
            })}
          </span>
          <button
            onClick={() =>
              change(async () => {
                await rpc('cancel_invite', { invite_id: invite.id })
                setShare('')
                setMessage('Приглашение отозвано.')
              })
            }
          >
            Отозвать
          </button>
        </div>
      ))}
      {access && <h3>Мои устройства</h3>}
      {access?.devices.map((device) => {
        const name = device.label || 'Устройство ' + device.id.slice(0, 6)
        return device.current ? (
          <form
            key={device.id}
            onSubmit={(e) => {
              e.preventDefault()
              const label = String(
                new FormData(e.currentTarget).get('device') || '',
              ).trim()
              void change(async () => {
                await rpc('name_device', { device_label: label })
                setMessage('Название сохранено.')
              })
            }}
          >
            <label>
              Это устройство
              <input
                name="device"
                defaultValue={device.label || ''}
                placeholder={name}
                maxLength={60}
              />
            </label>
            <button>Сохранить название</button>
          </form>
        ) : (
          <div className="row" key={device.id}>
            <span className="flex">
              {name}
              {device.added && (
                <small>
                  Подключено {new Date(device.added).toLocaleDateString('ru')}
                </small>
              )}
            </span>
            <button
              onClick={() => {
                if (
                  !window.confirm(
                    'Отключить «' +
                      name +
                      '»? Старый код восстановления перестанет действовать.',
                  )
                )
                  return
                void change(async () => {
                  await rpc('revoke_device', { device_id: device.id })
                  setRecovery('')
                  setShare('')
                  setMessage(
                    'Устройство отключено. Получите новый код восстановления ниже.',
                  )
                })
              }}
            >
              Отключить
            </button>
          </div>
        )
      })}
      <button
        onClick={() =>
          change(async () => {
            setRecovery(await rpc<string>('recovery'))
            setMessage(
              'Сохраните новый код для входа в свой профиль на другом устройстве.',
            )
          })
        }
      >
        Получить новый код восстановления
      </button>
      {recovery && (
        <>
          <label>
            Код восстановления
            <input
              readOnly
              value={recovery}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <button onClick={() => copy(recovery)}>Скопировать код</button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </fieldset>
  )
}
