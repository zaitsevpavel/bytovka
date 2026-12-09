import type { ReactNode } from 'react'
import type { Home } from './domain'
import type { View } from './backend'
export type Controls = {
  v: View
  day: string
  demo: boolean
  save: (edit: (h: Home) => void) => Promise<boolean>
  notify: (s: string) => void
  show: (
    title: string,
    node: ReactNode | ((current: Controls) => ReactNode),
    dismiss?: () => void,
  ) => void
  close: () => void
  refresh: () => Promise<void>
}
