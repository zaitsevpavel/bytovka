import { useState } from 'react'
import {
  chooseOwner,
  finish,
  id,
  monday,
  plus,
  rollover,
  type Task,
} from './domain'
import type { Controls } from './types'
import { fd, Icon, pretty } from './ui'
import { TaskImport } from './TaskImport'
import { periods } from './taskDraft'
export function TaskEditor({ c, task }: { c: Controls; task?: Task }) {
  const { v, save, close, day } = c,
    members = v.members,
    shared = members.length > 1
  const [error, setError] = useState('')
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget),
          cap = shared ? f.getAll('can').map(String) : [v.me],
          wants = f.getAll('want').map(String)
        const pinned = fd(f, 'pin'),
          currentAssignment = fd(f, 'current'),
          date = fd(f, 'date'),
          soft = fd(f, 'soft')
        if (soft && soft > date) {
          setError('Мягкий срок должен быть раньше жёсткого или в тот же день.')
          return
        }
        if (pinned && !cap.includes(pinned)) {
          setError('Закрепить можно только за тем, кто может выполнить дело.')
          return
        }
        if (currentAssignment && !cap.includes(currentAssignment)) {
          setError(
            'На этот раз тоже нужен участник, который может выполнить дело.',
          )
          return
        }
        const updated: Task = {
          ...task,
          id: task?.id || id(),
          title: fd(f, 'title'),
          notes: fd(f, 'notes'),
          owner: chooseOwner(
            v.doc,
            members.map((p) => p.id),
            cap,
            wants,
            pinned,
          ),
          pinned: !!pinned,
          capable: shared ? cap : undefined,
          preferred: wants,
          weight: shared ? Number(f.get('weight')) : task?.weight || 1,
          repeat: fd(f, 'repeat') as Task['repeat'],
          priority: fd(f, 'priority') as Task['priority'],
          date,
          time: fd(f, 'time'),
          soft,
          assigned: currentAssignment,
          assignedManually:
            currentAssignment === task?.assigned
              ? task?.assignedManually
              : !!currentAssignment,
          done: task?.done || false,
          skip: task?.skip || 0,
        }
        if (
          await save((h) => {
            if (task) {
              const target = h.tasks.find((t) => t.id === task.id)
              if (target) Object.assign(target, updated)
            } else h.tasks.push(updated)
          })
        )
          close()
      }}
    >
      <label>
        Название
        <input
          name="title"
          required
          maxLength={100}
          defaultValue={task?.title}
          placeholder="Например, разобрать стирку"
        />
      </label>
      <label>
        Подробности
        <textarea
          name="notes"
          defaultValue={task?.notes || ''}
          maxLength={6000}
          rows={2}
        />
      </label>
      <div className="fields">
        <label>
          Повтор
          <select name="repeat" defaultValue={task?.repeat || 'weekly'}>
            {Object.entries(periods).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {shared && (
          <label>
            Вес
            <input
              name="weight"
              type="number"
              min="1"
              max="100"
              required
              defaultValue={task?.weight || 1}
            />
          </label>
        )}
      </div>
      <label>
        Если срок прошёл
        <select name="priority" defaultValue={task?.priority || 'Важно'}>
          {['Обязательно', 'Важно', 'По возможности'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <div className="fields">
        <label>
          Жёсткий срок
          <input
            type="date"
            name="date"
            required
            defaultValue={task?.date || plus(monday(day), 6)}
          />
        </label>
        <label>
          Время
          <input
            type="time"
            name="time"
            required
            defaultValue={task?.time || '22:00'}
          />
        </label>
      </div>
      <label>
        Мягкий срок
        <input type="date" name="soft" defaultValue={task?.soft} />
      </label>
      {shared && (
        <>
          <fieldset>
            <legend>Предпочтения</legend>
            {members.map((p) => (
              <div className="person" key={p.id}>
                <strong>{p.name}</strong>
                <label>
                  <input
                    type="checkbox"
                    name="can"
                    value={p.id}
                    defaultChecked={
                      task?.capable ? task.capable.includes(p.id) : true
                    }
                  />
                  Может
                </label>
                <label>
                  <input
                    type="checkbox"
                    name="want"
                    value={p.id}
                    defaultChecked={task?.preferred?.includes(p.id)}
                  />
                  Хочет
                </label>
              </div>
            ))}
          </fieldset>
          <label>
            Закрепить на постоянку
            <select name="pin" defaultValue={task?.pinned ? task.owner : ''}>
              <option value="">Распределять автоматически</option>
              {members.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Кто делает на этот раз
            <select name="current" defaultValue={task?.assigned || ''}>
              <option value="">По распределению</option>
              {members.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary">Сохранить</button>
    </form>
  )
}
export function TaskRow({ c, t }: { c: Controls; t: Task }) {
  const { v, day, save, show } = c,
    shared = v.members.length > 1,
    who = t.assigned || t.owner
  const late =
    t.date < day ||
    (t.date === day &&
      new Intl.DateTimeFormat('en-GB', {
        timeZone: v.doc.tz,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(new Date()) >= t.time)
  const name = v.members.find((m) => m.id === who)?.name || 'Нужен исполнитель'
  return (
    <article
      id={'task-' + t.id}
      tabIndex={-1}
      className={'row task ' + (late && !t.done ? 'late' : '')}
    >
      <button
        className={'check ' + (t.done ? 'checked' : '')}
        aria-label={'Выполнить: ' + t.title}
        disabled={
          t.done || (shared && !!t.capable && !t.capable.includes(v.me))
        }
        onClick={() =>
          save((h) =>
            finish(
              h,
              t.id,
              v.me,
              day,
              v.members.map((m) => m.id),
            ),
          )
        }
      >
        {t.done && <Icon name="check" size={15} />}
      </button>
      <div className="flex">
        <button
          className="linktitle"
          onClick={() => show('Настройки дела', <TaskEditor c={c} task={t} />)}
        >
          {t.title}
        </button>
        <p>
          {shared && name + ' · '}
          {pretty(t.date)} в {t.time}
          {shared && t.assigned
            ? t.assignedManually
              ? ' · на этот раз'
              : ' · подхват'
            : ''}
        </p>
        {t.skip > 0 && <small>Пропущено периодов: {t.skip}</small>}
        {late && !t.done && <small className="danger">Срок прошёл</small>}
        {!t.done && (
          <div className="actions">
            {shared &&
              (t.assigned === v.me ? (
                <button
                  onClick={() =>
                    save((h) => {
                      const x = h.tasks.find((a) => a.id === t.id)!
                      x.assigned = ''
                    })
                  }
                >
                  Вернуть дело
                </button>
              ) : (
                !t.assigned &&
                who !== v.me &&
                (!t.capable || t.capable.includes(v.me)) && (
                  <button
                    onClick={() =>
                      save((h) => {
                        const x = h.tasks.find((a) => a.id === t.id)!
                        x.assigned = v.me
                        x.assignedManually = false
                      })
                    }
                  >
                    Подхватить
                  </button>
                )
              ))}
            {late && t.priority === 'Важно' && t.repeat !== 'once' && (
              <button
                onClick={() =>
                  save((h) => rollover(h.tasks.find((a) => a.id === t.id)!))
                }
              >
                Перенести
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  )
}
export function Tasks({ c }: { c: Controls }) {
  const [selected, set] = useState('Все')
  const shared = c.v.members.length > 1
  const tabs = shared ? ['Все', 'Мои', 'Готово'] : ['Все', 'Готово']
  const filter = tabs.includes(selected) ? selected : 'Все'
  const list = c.v.doc.tasks
    .filter((t) =>
      filter === 'Готово'
        ? t.done
        : !t.done && (filter !== 'Мои' || (t.assigned || t.owner) === c.v.me),
    )
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  return (
    <>
      <div className="sectionhead">
        <h1>Дела</h1>
        <button
          className="primary compact"
          onClick={() => c.show('Новое дело', <TaskEditor c={c} />)}
        >
          <Icon name="plus" size={17} />
          Добавить
        </button>
      </div>
      <div className="tabs">
        {tabs.map((f) => (
          <button key={f} aria-pressed={f === filter} onClick={() => set(f)}>
            {f}
          </button>
        ))}
      </div>
      <div className="card">
        {list.length ? (
          list.map((t) => <TaskRow key={t.id} c={c} t={t} />)
        ) : (
          <p className="empty">
            {filter === 'Готово'
              ? 'Выполненные дела появятся здесь.'
              : 'На этот период дел пока нет.'}
          </p>
        )}
      </div>
      <button
        className="text"
        onClick={() => c.show('Импорт домашних дел', <TaskImport c={c} />)}
      >
        Импорт из черновика
      </button>
    </>
  )
}
