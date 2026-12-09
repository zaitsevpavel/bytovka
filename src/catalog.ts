import { db } from './backend'
export async function shopApi(action: string, data: Record<string, unknown>) {
  const { data: result, error } = await db.functions.invoke(
    'household-catalog',
    { body: { action, ...data } },
  )
  if (error || result?.error) {
    const details =
      error?.context instanceof Response
        ? await error.context.json().catch(() => null)
        : null
    throw Error(
      result?.error ||
        details?.error ||
        'Магазин временно не отвечает. Попробуйте позже.',
    )
  }
  return result
}
