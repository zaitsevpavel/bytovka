export type Context = {
  owner: boolean
  selected: string | null
  tokenTag: string | null
  shared: boolean
  approvedTotal: number | null
  version: number
}
type Selection = Pick<
  Context,
  'selected' | 'tokenTag' | 'shared' | 'approvedTotal'
>
type Money = { currency?: string; units?: string | number; nano?: number }
type BankAccount = {
  id?: string
  name?: string
  type?: string | number
  money?: Money[]
}
type RequestData = {
  action?: string
  total?: number | null
  expected?: number
  selection?: string
  share?: boolean
  reveal?: boolean
}
type Source = {
  context: () => Promise<Context | null>
  save: (expected: number, next: Selection) => Promise<number>
  accounts: () => Promise<BankAccount[]>
  tag: string | null
}
export class BudgetError extends Error {
  status: number
  constructor(code: string, status = 400) {
    super(code)
    this.status = status
  }
}
export async function digest(value: string) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  )
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
}
function rubles(row: Money) {
  const units = String(row.units ?? 0),
    nano = row.nano ?? 0
  if (
    !/^-?\d{1,15}$/.test(units) ||
    !Number.isInteger(nano) ||
    Math.abs(nano) >= 1e9 ||
    !('units' in row || 'nano' in row)
  )
    return null
  const nanos = BigInt(units) * 1_000_000_000n + BigInt(nano)
  // Round down to the amount that can actually be spent in kopecks.
  const minor = Number((nanos - (nanos < 0n ? 9_999_999n : 0n)) / 10_000_000n)
  return Number.isSafeInteger(minor) ? minor : null
}
async function choices(source: Source) {
  if (!source.tag) throw new BudgetError('unavailable', 503)
  const out = []
  for (const a of await source.accounts()) {
    if (
      !a.id ||
      a.id.length > 200 ||
      !['ACCOUNT_TYPE_DEBIT', 5].includes(a.type ?? '') ||
      !Array.isArray(a.money)
    )
      continue
    const amounts = a.money.filter((m) => m.currency?.toLowerCase() === 'rub')
    const amount = amounts.length === 1 ? rubles(amounts[0]) : null
    if (amount === null) continue
    out.push({
      id: a.id,
      key: await digest(source.tag + '\n' + a.id),
      name: (a.name || 'Дебетовый счёт') + ' · ' + a.id.slice(-4),
      amount,
    })
  }
  return out
}
export async function budget(request: RequestData, source: Source) {
  const c = await source.context()
  if (!c) throw new BudgetError('membership_required', 403)
  const total = request.total ?? null
  if (total !== null && (!Number.isSafeInteger(total) || total < 0))
    throw new BudgetError('invalid_total')
  const action = request.action || 'state'
  if (
    !['state', 'options', 'select', 'share', 'disconnect', 'check'].includes(
      action,
    )
  )
    throw new BudgetError('invalid_action')
  const valid = !!c.selected && !!source.tag && c.tokenTag === source.tag
  const state = {
    owner: c.owner,
    configured: c.owner && !!c.selected,
    linked: valid && (c.owner || c.shared),
    shared: valid && c.shared,
    version: c.owner ? c.version : 0,
  }
  if (action === 'state') return state
  if (!c.owner && action !== 'check') throw new BudgetError('forbidden', 403)
  if (c.owner && request.expected !== c.version)
    throw new BudgetError('changed', 409)
  if (action === 'disconnect' || action === 'share') {
    if (action === 'share' && (!valid || typeof request.share !== 'boolean'))
      throw new BudgetError('select_account')
    const clear = action === 'disconnect',
      shared = !clear && request.share === true
    const version = await source.save(c.version, {
      selected: clear ? null : c.selected,
      tokenTag: clear ? null : c.tokenTag,
      shared,
      approvedTotal: null,
    })
    return { ...state, configured: !clear, linked: !clear, shared, version }
  }
  if (action === 'check' && (!valid || (!c.owner && !c.shared)))
    throw new BudgetError('select_account', 403)
  // Household readers can only compare the last basket amount explicitly checked by the owner.
  if (
    action === 'check' &&
    !c.owner &&
    (total === null || total !== c.approvedTotal)
  )
    throw new BudgetError('await_owner', 403)
  const rows = await choices(source)
  const current = await source.context()
  if (
    !current ||
    current.version !== c.version ||
    current.owner !== c.owner ||
    current.selected !== c.selected ||
    current.shared !== c.shared
  )
    throw new BudgetError('changed', 409)
  if (action === 'options')
    return {
      ...state,
      options: rows.map((a) => ({
        key: a.key,
        name: a.name,
        amount: a.amount,
        previous: a.id === c.selected,
      })),
    }
  if (action === 'select') {
    const picked = rows.find((a) => a.key === request.selection)
    if (!picked) throw new BudgetError('select_account')
    const version = await source.save(c.version, {
      selected: picked.id,
      tokenTag: source.tag,
      shared: false,
      approvedTotal: null,
    })
    return { ...state, configured: true, linked: true, shared: false, version }
  }
  const account = rows.find((a) => a.id === c.selected)
  if (!account) throw new BudgetError('unavailable', 503)
  let version = state.version
  if (c.owner && c.shared && c.approvedTotal !== total)
    version = await source.save(c.version, { ...c, approvedTotal: total })
  return {
    ...state,
    version,
    enough: total === null ? null : account.amount >= total,
    checkedAt: new Date().toISOString(),
    ...(c.owner && request.reveal === true ? { amount: account.amount } : {}),
  }
}
