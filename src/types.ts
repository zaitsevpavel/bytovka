import type { ReactNode } from 'react'
import type { Home } from './domain'
import type { View } from './backend'
export type SheetTitle = string | ((current: Controls) => string)
export type Controls = {
  v: View
  day: string
  demo: boolean
  saving: boolean
  save: (edit: (h: Home) => void) => Promise<boolean>
  notify: (s: string) => void
  show: (
    title: SheetTitle,
    node: ReactNode | ((current: Controls) => ReactNode),
    dismiss?: () => void,
  ) => void
  push: Controls['show']
  back: (levels: number) => void
  close: () => void
  refresh: () => Promise<void>
}
