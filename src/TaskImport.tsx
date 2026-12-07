import { useState } from 'react'
import type { Controls } from './types'
import type { Task } from './domain'
import {
  importTasks,
  periods,
  readDraft,
  simpleSchedule,
  type Source,
  type Option,
} from './taskDraft'

export function TaskImport({ c }: { c: Controls }) {
  const [rows, setRows] = useState<Source[]>([])
  const [options, setOptions] = useState<Record<string, Option>>({})
  const [message, report] = useState('')
  const chosen = rows.filter((r) => options[r.key]?.selected)
  const { v } = c
  const shared = v.members.length > 1
  const change = (key: string, edit: Partial<Option>) =>
    setOptions((prev) => ({ ...prev, [key]: { ...prev[key], ...edit } }))
  const loadFile = async (file?: File) => {
    if (!file) return
    try {
      if (file.size > 350000) throw Error()
      const all = readDraft(await file.text())
      const fresh = all.filter(
        (row) => !v.doc.tasks.some((t) => t.importKey === row.key),
      )
      setRows(fresh)
      setOptions(
        Object.fromEntries(
          fresh.map((row) => [
            row.key,
            {
              selected: false,
              repeat: simpleSchedule[row.schedule.trim().toLowerCase()] || '',
              owner: '',
            },
          ]),
        ),
      )
      report(
        fresh.length
          ? all.length > fresh.length
            ? 'Ранее импортированные строки пропущены.'
            : ''
          : 'Все строки этого файла уже добавлены.',
      )
    } catch {
      setRows([])
      setOptions({})
      report('Нужен файл черновика Бытовки в формате JSON.')
    }
  }
  const submit = async () => {
    if (!chosen.length || chosen.some((row) => !options[row.key].repeat)) return
    const people = v.members.map((m) => m.id)
    const ok = await c.save((home) => {
      importTasks(home, chosen, options, people, c.day)
    })
    if (ok) {
      c.close()
      c.notify('Добавлено дел: ' + chosen.length)
    }
  }
  return (
    <>
      <p>Выберите JSON-черновик и отметьте дела для импорта.</p>
      <label>
        Файл черновика
        <input
          type="file"
          accept=".json,application/json"
          onChange={(e) => void loadFile(e.target.files?.[0])}
        />
      </label>
      {message && <p role="status">{message}</p>}
      {rows.length > 0 && (
        <p>
          Первый срок для ежедневных дел — сегодня в 22:00, для остальных — в
          воскресенье в 22:00. Сроки можно изменить в карточке дела.
        </p>
      )}
      {rows.map((row) => (
        <article className="draftrow" key={row.key}>
          <label className="draftcheck">
            <input
              type="checkbox"
              checked={options[row.key].selected}
              onChange={(e) => change(row.key, { selected: e.target.checked })}
            />
            <strong>{row.title}</strong>
          </label>
          <p>
            {[shared && row.owner, row.schedule, row.duration]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {options[row.key].selected && (
            <>
              {row.notes && <p>{row.notes}</p>}
              <label>
                Повтор
                <select
                  value={options[row.key].repeat}
                  onChange={(e) =>
                    change(row.key, {
                      repeat: e.target.value as Task['repeat'],
                    })
                  }
                >
                  <option value="">Уточните расписание</option>
                  {Object.entries(periods).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {shared && (
                <label>
                  Закрепить за участником
                  <select
                    value={options[row.key].owner}
                    onChange={(e) => change(row.key, { owner: e.target.value })}
                  >
                    <option value="">Распределять автоматически</option>
                    {v.members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
        </article>
      ))}
      {!!rows.length && (
        <button
          className="primary wide"
          disabled={
            !chosen.length || chosen.some((r) => !options[r.key].repeat)
          }
          onClick={submit}
        >
          Добавить ({chosen.length})
        </button>
      )}
    </>
  )
}
