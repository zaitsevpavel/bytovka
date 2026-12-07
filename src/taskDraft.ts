import {
  chooseOwner,
  id,
  monday,
  plus,
  type Home,
  type Task,
} from './domain.ts'
export const periods: Record<Task['repeat'], string> = {
  once: 'Один раз',
  daily: 'Каждый день',
  weekly: 'Каждую неделю',
  biweekly: 'Раз в две недели',
  monthly: 'Раз в месяц',
}

export type Source = {
  key: string
  title: string
  owner: string
  schedule: string
  duration: string
  notes: string
}
export function readDraft(text: string): Source[] {
  const data = JSON.parse(text)
  if (
    data?.format !== 'bytovka-tasks-v1' ||
    !Array.isArray(data.rows) ||
    !data.rows.length ||
    data.rows.length > 100
  )
    throw Error()
  const keys = new Set<string>()
  return data.rows.map((row: Record<string, unknown>) => {
    if (
      typeof row.key !== 'string' ||
      !/^[a-zA-Z0-9._-]{1,80}$/.test(row.key) ||
      keys.has(row.key) ||
      typeof row.title !== 'string' ||
      !row.title.trim() ||
      row.title.length > 100
    )
      throw Error()
    for (const field of ['owner', 'schedule', 'duration', 'notes'])
      if (
        row[field] !== undefined &&
        (typeof row[field] !== 'string' || (row[field] as string).length > 2000)
      )
        throw Error()
    keys.add(row.key)
    return {
      owner: '',
      schedule: '',
      duration: '',
      notes: '',
      ...row,
    } as Source
  })
}
export const simpleSchedule: Record<string, Task['repeat']> = {
  ежедневно: 'daily',
  '1 раз/нед': 'weekly',
  '1 раз/2нед': 'biweekly',
  '1 раз/мес': 'monthly',
}
export type Option = {
  selected: boolean
  repeat: Task['repeat'] | ''
  owner: string
}
export function importTasks(
  home: Home,
  chosen: Source[],
  options: Record<string, Option>,
  people: string[],
  day: string,
) {
  for (const row of chosen) {
    if (home.tasks.some((t) => t.importKey === row.key)) continue
    const opt = options[row.key]
    if (!opt?.selected || !opt.repeat) continue
    const date = opt.repeat === 'daily' ? day : plus(monday(day), 6)
    home.tasks.push({
      id: id(),
      title: row.title.trim(),
      importKey: row.key,
      notes: [row.schedule, row.duration, row.notes]
        .filter(Boolean)
        .join(' · '),
      owner: chooseOwner(home, people, people, [], opt.owner),
      pinned: people.length > 1 && !!opt.owner,
      capable: people.length > 1 ? people : undefined,
      weight: 1,
      date,
      time: '22:00',
      soft: '',
      repeat: opt.repeat,
      priority: 'Важно',
      done: false,
      assigned: '',
      skip: 0,
    })
  }
}
