import { PhotoStockReview } from './PhotoStockReview'
import { useCallback, useEffect, useRef, useState } from 'react'
import { db } from './backend'
import { id, type Recipe } from './domain'
import { adaptDairy } from './diet'
import { usePersonal } from './PersonalSettings'
import type { Controls } from './types'

type Quota = { limit: number; remaining: number; resetAt: string }
async function request(action: string, payload: Record<string, unknown> = {}) {
  const { data, error } = await db.functions.invoke(
    'household-food-assistant',
    { body: { action, ...payload } },
  )
  if (!error) return data
  if (error.context instanceof Response) {
    const details = await error.context.json().catch(() => null)
    if (details?.error) return details
  }
  throw Error('Нет ответа от помощника.')
}
const moscowTime = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Moscow',
})
async function photoData(file: File) {
  if (file.size > 20_000_000) throw Error('Выберите снимок размером до 20 МБ.')
  const url = URL.createObjectURL(file)
  try {
    const photo = new Image()
    photo.src = url
    await photo.decode()
    const scale = Math.min(
      1,
      960 / Math.max(photo.naturalWidth, photo.naturalHeight),
    )
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw Error('Не удалось подготовить фото.')
    context.drawImage(photo, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.72)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function AssistantFood({
  c,
  edit,
  initialMode = 'dish',
}: {
  c: Controls
  edit?: (recipe: Recipe) => void
  initialMode?: 'dish' | 'photo'
}) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [names, setNames] = useState<string[] | null>(null)
  const [dish, setDish] = useState<Recipe | null>(null)
  const [mode, select] = useState(initialMode as string)
  const [photos, setPhotos] = useState<File[]>([])
  const { profile } = usePersonal(c)
  const [quota, setQuota] = useState<Quota | null>(null)
  const [quotaError, setQuotaError] = useState('')
  const statusRequest = useRef(0)
  const sending = useRef(false)
  const refresh = useCallback(async () => {
    if (sending.current) return
    const generation = ++statusRequest.current
    try {
      const result = await request('status')
      if (generation !== statusRequest.current) return
      if (result?.error || !result?.quota)
        throw Error(result?.error || 'Не удалось проверить лимит помощника.')
      setQuota(result.quota)
      setEnabled(result.enabled === true)
      setQuotaError('')
    } catch (e) {
      if (generation === statusRequest.current) {
        setQuota(null)
        setQuotaError(
          e instanceof Error
            ? e.message
            : 'Не удалось проверить лимит помощника.',
        )
      }
    }
  }, [])
  useEffect(() => {
    void refresh()
    const visible = () => {
      if (!document.hidden) void refresh()
    }
    const timer = window.setInterval(visible, 30000)
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('focus', visible)
    return () => {
      ++statusRequest.current
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('focus', visible)
    }
  }, [refresh])
  useEffect(() => {
    if (!quota) return
    const timer = setTimeout(
      () => void refresh(),
      Math.max(500, Date.parse(quota.resetAt) - Date.now() + 150),
    )
    return () => clearTimeout(timer)
  }, [quota, refresh])
  const retryQuota = quotaError && (
    <p role="alert">
      {quotaError}{' '}
      <button type="button" onClick={() => void refresh()}>
        Проверить ещё раз
      </button>
    </p>
  )
  if (enabled === null)
    return retryQuota || <p role="status">Проверяем доступность…</p>
  if (!enabled)
    return (
      <p>
        Подсказки модели выключены. Вы можете добавить свой рецепт и пополнить
        запасы вручную.
      </p>
    )
  return (
    <>
      <div className="tabs">
        {[
          ['dish', 'Придумать блюдо'],
          ['photo', 'Продукты на фото'],
        ]
          .filter(([value]) => value === 'photo' || edit)
          .map(([value, name]) => (
            <button
              key={value}
              aria-pressed={mode === value}
              disabled={busy}
              onClick={() => {
                select(value)
                fail('')
                setDish(null)
                setNames(null)
              }}
            >
              {name}
            </button>
          ))}
      </div>
      <form
        key={mode}
        onSubmit={async (e) => {
          e.preventDefault()
          if (sending.current || !quota || quota.remaining <= 0) return
          sending.current = true
          ++statusRequest.current
          const form = new FormData(e.currentTarget)
          setBusy(true)
          fail('')
          setNames(null)
          setDish(null)
          try {
            const send = async (
              action: string,
              payload: Record<string, unknown>,
            ) => {
              const result = await request(action, payload)
              if (result?.quota) {
                setQuota(result.quota)
                setQuotaError('')
              }
              if (result?.error) throw Error(result.error)
              return result
            }
            if (mode === 'dish') {
              const r = await send('dish', {
                prompt: String(form.get('prompt')).trim(),
              })
              setDish(
                adaptDairy(
                  { ...r.dish, id: id(), meals: ['Обед', 'Ужин'], servings: 1 },
                  profile?.lactoseFree ?? false,
                ),
              )
            } else {
              if (!photos.length) throw Error('Выберите фото.')
              const images: string[] = []
              for (const file of photos) images.push(await photoData(file))
              const r = await send('photo', { images })
              setNames(r.names)
            }
          } catch (ex) {
            fail(
              ex instanceof Error
                ? ex.message
                : 'Не удалось обработать запрос.',
            )
          } finally {
            sending.current = false
            setBusy(false)
            void refresh()
          }
        }}
      >
        {mode === 'dish' ? (
          <label>
            Из чего хотите приготовить?
            <textarea
              name="prompt"
              required
              maxLength={350}
              rows={2}
              placeholder="Продукты и пожелания"
            />
          </label>
        ) : (
          <>
            <p>
              Снимайте так, чтобы каждый продукт был хорошо виден. Если
              продуктов много, сделайте несколько снимков — например, по одному
              на каждую полку. Так помощник точнее распознает продукты.
            </p>
            <label>
              {photos.length
                ? 'Добавить ещё фото'
                : 'Выбрать фотографии (до 6)'}
              <input
                type="file"
                multiple
                accept="image/*"
                disabled={busy}
                onChange={(e) => {
                  const files = Array.from(e.currentTarget.files ?? [])
                  e.currentTarget.value = ''
                  if (!files.length) return
                  if (photos.length + files.length > 6)
                    return fail('За один раз можно распознать до 6 фотографий.')
                  if (files.some((f) => f.size > 20_000_000))
                    return fail('Каждый снимок должен быть не больше 20 МБ.')
                  setPhotos([...photos, ...files])
                  setNames(null)
                  fail('')
                }}
              />
            </label>
            {photos.map((file, index) => (
              <div key={index} className="row">
                <span className="flex">{file.name}</span>
                <button
                  type="button"
                  className="text"
                  disabled={busy}
                  aria-label={'Убрать фото ' + file.name}
                  onClick={() => {
                    setPhotos(photos.filter((_, n) => n !== index))
                    setNames(null)
                  }}
                >
                  Убрать
                </button>
              </div>
            ))}
          </>
        )}
        <p className="byline">
          {mode === 'dish'
            ? 'Текст запроса будет отправлен'
            : 'Уменьшенные снимки будут отправлены'}{' '}
          в OpenAI. Бытовка сохранит только то, что вы подтвердите.
        </p>
        {quota && (
          <p className="byline" role="status">
            Осталось {quota.remaining} из {quota.limit} попыток на дом ·
            обновится в {moscowTime.format(new Date(quota.resetAt))} МСК
          </p>
        )}
        {retryQuota}
        <button
          className="primary"
          disabled={
            busy ||
            !quota ||
            quota.remaining === 0 ||
            (mode === 'dish' ? !profile : !photos.length)
          }
        >
          {busy
            ? 'Обрабатываем…'
            : mode === 'dish'
              ? 'Предложить рецепт'
              : 'Отправить фото и разобрать'}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {dish && (
        <section>
          <h3>{dish.title}</h3>
          <p>
            {dish.items
              .map((i) => i.name + ' ' + i.qty + ' ' + i.unit)
              .join(', ')}
          </p>
          <p>{dish.steps}</p>
          <button onClick={() => edit?.(dish)}>
            Проверить и сохранить рецепт
          </button>
        </section>
      )}
      {names?.length === 0 && <p>Подходящие продукты на фото не найдены.</p>}
      {!!names?.length && <PhotoStockReview c={c} names={names} />}
    </>
  )
}
