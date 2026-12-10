import { useEffect, useId, useRef, type ReactNode } from 'react'
export function Icon({ name, size = 21 }: { name: string; size?: number }) {
  const paths: Record<string, string> = {
    home: 'M3 11l9-8 9 8v9H14v-6h-4v6H3z',
    food: 'M5 3v6q3 3 6 0V3M8 3v19M18 3q-4 5-3 10h4M19 3v19',
    tasks: 'M3 6l2 2 3-4M11 6h10M3 13l2 2 3-4M11 13h10M4 20h3m4 0h10',
    shop: 'M3 8h18l-2 12H5zM8 8l4-6 4 6M9 12v4m6-4v4',
    settings: 'M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M9 15v6',
    plus: 'M12 5v14M5 12h14',
    close: 'M6 6l12 12M18 6L6 18',
    camera: 'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    clock: 'M12 5v7l4 2M12 2a10 10 0 1 0 .1 0',
    leaf: 'M20 3C9 3 3 8 6 15s14 3 14-12zM5 21l11-13',
    check: 'M4 12l5 5L20 6',
    book: 'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1zM12 6v14',
    calendar: 'M3 6h18v14H3zM7 3v6m10-6v6M3 11h18',
    warning: 'M12 3 2 21h20L12 3zM12 9v5m0 3v.2',
    snow: 'M12 2v20M3 7l18 10M3 17L21 7',
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name] || paths.home} />
    </svg>
  )
}
export function Sheet({
  title,
  close,
  children,
  active = true,
}: {
  active?: boolean
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => {
    const el = ref.current
    if (active && !el?.open) el?.showModal()
    return () => {
      el?.close()
    }
  }, [active])
  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section className="sheet">
        <div className="sheethead">
          <h2 id={heading}>{title}</h2>
          <button className="icon" aria-label="Закрыть" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        <div className="sheetbody">{children}</div>
      </section>
    </dialog>
  )
}
export const pretty = (
  date: string,
  format: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' },
) =>
  new Intl.DateTimeFormat('ru-RU', { ...format, timeZone: 'UTC' }).format(
    new Date(date + 'T12:00:00Z'),
  )
export const fd = (f: FormData, k: string) => String(f.get(k) || '').trim()

export function Action({
  variant = 'secondary',
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'secondary' | 'primary' | 'quiet' | 'danger'
}) {
  return (
    <button
      type="button"
      className={['action', variant, className].filter(Boolean).join(' ')}
      {...props}
    >
      {children}
    </button>
  )
}

export function PageHeader({
  title,
  children,
}: {
  title: string
  children?: ReactNode
}) {
  return (
    <div className="sectionhead">
      <h1>{title}</h1>
      {children}
    </div>
  )
}

export function Segments({
  options,
  value,
  onChange,
  label,
}: {
  options: string[]
  value: string
  onChange: (value: string) => void
  label: string
}) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          onClick={() => onChange(option)}
        >
          {option}
        </button>
      ))}
    </div>
  )
}

export function Panel({ children }: { children: ReactNode }) {
  return <div className="card">{children}</div>
}

export function FieldGrid({
  children,
  singleOnMobile = false,
}: {
  children: ReactNode
  singleOnMobile?: boolean
}) {
  return (
    <div className={singleOnMobile ? 'fields meal-date' : 'fields'}>
      {children}
    </div>
  )
}

export function AddAction({ onClick }: { onClick: () => void }) {
  return (
    <Action variant="primary" className="compact" onClick={onClick}>
      <Icon name="plus" size={16} />
      Добавить
    </Action>
  )
}

export function Confirm({
  message,
  accept,
  cancel,
  children,
}: {
  message: string
  accept: () => void
  cancel: () => void
  children?: ReactNode
}) {
  return (
    <section className="stack">
      <p>{message}</p>
      {children}
      <div className="actions">
        <Action onClick={cancel}>Отмена</Action>
        <Action variant="primary" onClick={accept}>
          Да
        </Action>
      </div>
    </section>
  )
}
