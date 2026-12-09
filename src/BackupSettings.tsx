import { useState } from 'react'
import { humanError, rpc } from './backend'
import type { Controls } from './types'

const groups = {
  tasks: 'Дела',
  recipes: 'Рецепты',
  slots: 'Приёмы пищи',
  stock: 'Позиции запасов',
  work: 'Выполнения дел',
  extra: 'Строки покупок',
  deliveries: 'Доставки',
}
type Counts = Record<keyof typeof groups, number>
type Preview = {
  expected: number
  sourceRevision: number
  created: string
  current: Counts
  saved: Counts
}
type Archive = { payload: string; signature: string }

function message(e: unknown) {
  const reason = humanError(e)
  if (reason.includes('invalid_backup'))
    return 'Формат устарел, файл повреждён или изменился после выгрузки.'
  if (reason.includes('different_home'))
    return 'Копия принадлежит другому дому.'
  if (reason.includes('roster_changed'))
    return 'Состав участников изменился с момента выгрузки.'
  return reason
}

export function BackupSettings({ c }: { c: Controls }) {
  const [busy, setBusy] = useState(false)
  const [status, report] = useState('')
  const [candidate, setCandidate] = useState<{
    archive: Archive
    preview: Preview
  } | null>(null)

  async function download() {
    setBusy(true)
    report('')
    try {
      const archive = await rpc<Archive>('export_home')
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(archive)], { type: 'application/json' }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = 'bytovka-dom-' + c.day + '.json'
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (e) {
      report(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function inspect(file?: File) {
    setCandidate(null)
    report('')
    if (!file) return
    setBusy(true)
    try {
      if (file.size > 4 * 1024 * 1024)
        throw Error('Размер файла превышает 4 МБ.')
      let archive: Archive
      try {
        archive = JSON.parse(await file.text())
      } catch {
        throw Error('Не удалось прочитать файл JSON.')
      }
      if (
        typeof archive?.payload !== 'string' ||
        typeof archive.signature !== 'string'
      )
        throw Error('invalid_backup')
      const preview = await rpc<Preview>('preview_backup', { archive })
      setCandidate({ archive, preview })
    } catch (e) {
      report(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function restore() {
    if (!candidate) return
    setBusy(true)
    try {
      await rpc('restore_home', {
        archive: candidate.archive,
        expected: candidate.preview.expected,
      })
      c.close()
      await c.refresh()
      c.notify('Дом восстановлен из резервной копии.')
    } catch (e) {
      report(message(e) + ' Выберите файл ещё раз для нового предпросмотра.')
      setCandidate(null)
    } finally {
      setBusy(false)
    }
  }
  return (
    <details>
      <summary>Резервная копия дома</summary>
      <fieldset className="stack" disabled={busy}>
        <p>
          Файл содержит общие дела, меню, закупки, запасы и настройки дома.
          Сохраните его в личном хранилище. Восстановление доступно участнику
          того же дома при прежнем составе участников. Личные коды доступа и
          банковские подключения в файл не входят.
        </p>
        <button onClick={download}>Скачать копию</button>
        <label>
          Проверить копию для восстановления
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              void inspect(file)
            }}
          />
        </label>
        {candidate && (
          <>
            <p>
              Копия от{' '}
              {new Date(candidate.preview.created).toLocaleString('ru')}, версия{' '}
              {candidate.preview.sourceRevision}. Восстановление заменит текущие
              общие данные всего дома.
            </p>
            <table>
              <thead>
                <tr>
                  <th>Раздел</th>
                  <th>Сейчас</th>
                  <th>В копии</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(groups) as (keyof Counts)[]).map((key) => (
                  <tr key={key}>
                    <th scope="row">{groups[key]}</th>
                    <td>{candidate.preview.current[key]}</td>
                    <td>{candidate.preview.saved[key]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button onClick={restore}>Заменить данные этой копией</button>
          </>
        )}
        {status && <p role="status">{status}</p>}
      </fieldset>
    </details>
  )
}
