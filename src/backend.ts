import { createClient } from '@supabase/supabase-js'
import { initial, type Home } from './domain'
import { projectUrl, publishableKey } from './publicConfig'
export const db = createClient(projectUrl, publishableKey, {
  auth: { storageKey: 'bytovka-auth-v1', detectSessionInUrl: false },
})
export type Member = { id: string; name: string }
export type View = {
  home: string
  me: string
  revision: number
  members: Member[]
  doc: Home
  recovery?: string
}
export async function rpc<T>(name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await db.rpc('bytovka_' + name, args)
  if (error) throw new Error(error.message)
  return data as T
}
export async function read() {
  const { data, error } = await db.auth.getSession()
  if (error) throw error
  return data.session ? rpc<View | null>('read') : null
}
export async function enter(code: string, name: string, tz: string) {
  if (!(await db.auth.getSession()).data.session) {
    const { error } = await db.auth.signInAnonymously()
    if (error) throw error
  }
  return rpc<View>('enter', { code, display_name: name, seed: initial(tz) })
}
export function humanError(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e)
  if (msg.includes('revision_conflict'))
    return 'Дом уже обновился на другом устройстве. Проверьте изменения и повторите действие.'
  if (msg.includes('invalid_code'))
    return 'Этот код истёк или уже использован. Попросите новое приглашение.'
  if (/anonymous sign-ins are disabled/i.test(msg))
    return 'Вход на этом проекте пока не включён.'
  if (/fetch|network|load failed/i.test(msg))
    return 'Нет ответа от сервера. Попробуйте ещё раз.'
  return msg
}
