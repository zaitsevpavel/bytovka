import { useEffect, useState } from 'react'
import { humanError, rpc } from './backend'
import type { Recipe } from './domain'
import type { Controls } from './types'
import {
  collectionRows,
  connectCollection,
  removeLibraryRecipes,
} from './collection'
import { Action } from './ui'

type Preset = { title: string; recipes: Recipe[] }
type Profile = {
  lactoseFree: boolean
  preset: Preset | null
  legacyCollection?: boolean
  bankOwner: boolean
}
const demoKey = 'bytovka-example-diet'
const changed = 'bytovka-personal-changed'

export function usePersonal(c: Controls) {
  const [profile, set] = useState<Profile | null>(null)
  const [error, fail] = useState('')
  useEffect(() => {
    let active = true
    let generation = 0
    const load = async () => {
      const current = ++generation
      try {
        const value = c.demo
          ? {
              lactoseFree: localStorage.getItem(demoKey) === '1',
              preset: null,
              bankOwner: false,
            }
          : await rpc<Profile>('personal')
        if (active && current === generation) {
          set(value)
          fail('')
        }
      } catch (e) {
        if (active && current === generation) fail(humanError(e))
      }
    }
    set(null)
    void load()
    window.addEventListener(changed, load)
    window.addEventListener('online', load)
    return () => {
      active = false
      window.removeEventListener(changed, load)
      window.removeEventListener('online', load)
    }
  }, [c.v.me, c.demo])
  return { profile, error }
}

function RemoveCollection({
  c,
  recipes,
  legacy,
}: {
  c: Controls
  recipes: Recipe[]
  legacy?: boolean
}) {
  const rows = collectionRows(c.v.doc, recipes, legacy)
  const [picked, setPicked] = useState(new Set<string>())
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const edited = rows.filter((row) => row.edited && picked.has(row.recipe.id))
  async function remove(ids: Set<string>) {
    if (busy) return
    setBusy(true)
    try {
      if (!ids.size || (await c.save((h) => removeLibraryRecipes(h, ids)))) {
        c.close()
        c.notify(
          ids.size
            ? 'Убрано из библиотеки: ' + ids.size
            : 'Изменённые рецепты сохранены.',
        )
      }
    } finally {
      setBusy(false)
    }
  }
  if (confirm)
    return (
      <section className="stack">
        <h3>У этих рецептов есть ваши правки</h3>
        <ul>
          {edited.map(({ recipe }) => (
            <li key={recipe.id}>{recipe.title}</li>
          ))}
        </ul>
        <p>Если убрать их из библиотеки, правки будут потеряны.</p>
        <div className="actions">
          <Action
            variant="secondary"
            disabled={busy}
            onClick={() =>
              remove(
                new Set(
                  [...picked].filter(
                    (id) => !edited.some((row) => row.recipe.id === id),
                  ),
                ),
              )
            }
          >
            Сохранить изменённые
          </Action>
          <Action
            variant="danger"
            disabled={busy}
            onClick={() => remove(picked)}
          >
            Убрать вместе с правками
          </Action>
          <Action
            variant="quiet"
            disabled={busy}
            onClick={() => setConfirm(false)}
          >
            Назад к выбору
          </Action>
        </div>
      </section>
    )
  return (
    <section className="stack">
      <p>
        Отметьте рецепты, которые хотите убрать из библиотеки дома.
        Запланированные приёмы пищи сохранятся.
      </p>
      <div className="selection-tools">
        <Action
          variant="quiet"
          onClick={() =>
            setPicked(
              picked.size === rows.length
                ? new Set()
                : new Set(rows.map((r) => r.recipe.id)),
            )
          }
        >
          {picked.size === rows.length ? 'Снять выбор' : 'Выбрать всё'}
        </Action>
        <small aria-live="polite">
          Выбрано {picked.size} из {rows.length}
        </small>
      </div>
      <div className="choice-list">
        {rows.map(({ recipe, legacy, edited }) => (
          <label key={recipe.id} className="draftcheck collection-choice">
            <input
              type="checkbox"
              checked={picked.has(recipe.id)}
              onChange={(e) => {
                const next = new Set(picked)
                if (e.target.checked) next.add(recipe.id)
                else next.delete(recipe.id)
                setPicked(next)
              }}
            />
            <span>
              {recipe.title}
              {edited && (
                <small className="danger">
                  Рецепт изменён. При удалении правки будут потеряны.
                </small>
              )}
              {legacy && (
                <small>
                  Совпадает с подборкой. История подключения неизвестна.
                </small>
              )}
            </span>
          </label>
        ))}
      </div>
      <Action
        variant="danger"
        disabled={busy || !picked.size}
        onClick={() => (edited.length ? setConfirm(true) : remove(picked))}
      >
        Убрать выбранные ({picked.size})
      </Action>
    </section>
  )
}

function CleanupSetting({ c }: { c: Controls }) {
  const [pendingCleanup, setPendingCleanup] = useState<boolean | null>(null)
  return (
    <label className="draftcheck">
      <input
        type="checkbox"
        name="cleanup"
        checked={pendingCleanup ?? !!c.v.doc.cleanupAfterCooking}
        disabled={pendingCleanup !== null}
        onChange={async (e) => {
          const checked = e.target.checked
          setPendingCleanup(checked)
          try {
            await c.save((h) => {
              h.cleanupAfterCooking = checked
            })
          } finally {
            setPendingCleanup(null)
          }
        }}
      />
      После готовки добавлять дело «Убрать кухню и помыть посуду»
    </label>
  )
}

export function PersonalSettings({ c }: { c: Controls }) {
  const { profile, error } = usePersonal(c)
  const [busy, wait] = useState(false)
  const change = async (enabled: boolean) => {
    wait(true)
    try {
      if (c.demo) localStorage.setItem(demoKey, enabled ? '1' : '0')
      else await rpc('set_diet', { enabled })
      window.dispatchEvent(new Event(changed))
    } catch (e) {
      c.notify(humanError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section>
      <h3>Моё питание</h3>
      {profile ? (
        <>
          <label className="draftcheck">
            <input
              type="checkbox"
              checked={profile.lactoseFree}
              disabled={busy}
              onChange={(e) => void change(e.target.checked)}
            />{' '}
            Непереносимость лактозы
          </label>
          <p className="byline">
            При планировании заменять обычное молоко и творог на безлактозные.
            Состав остальных продуктов можно уточнить в рецепте.
          </p>
          <CleanupSetting c={c} />
          {!!profile.preset?.recipes.length && (
            <CollectionSettings
              c={c}
              preset={profile.preset}
              legacy={profile.legacyCollection}
            />
          )}
        </>
      ) : (
        <p role="status">
          {error
            ? 'Не удалось загрузить личные настройки.'
            : 'Загружаем настройки…'}
        </p>
      )}
    </section>
  )
}

function CollectionSettings({
  c,
  preset,
  legacy,
}: {
  c: Controls
  preset: Preset
  legacy?: boolean
}) {
  const [busy, wait] = useState(false)
  const rows = collectionRows(c.v.doc, preset.recipes, legacy)
  const missing = preset.recipes.filter(
    (r) => !c.v.doc.recipes.some((x) => x.id === r.id),
  )
  const connect = async () => {
    wait(true)
    try {
      const ok = await c.save((h) => {
        connectCollection(h, preset.recipes, legacy)
      })
      if (ok) {
        c.close()
        c.notify('Рецепты добавлены в библиотеку дома.')
      }
    } finally {
      wait(false)
    }
  }
  return (
    <section className="settings-group">
      <h3>Авторская подборка</h3>
      <p>
        Рецепты от создателя приложения. В библиотеке дома{' '}
        {preset.recipes.length - missing.length} из {preset.recipes.length}.
      </p>
      <div className="actions">
        {missing.length > 0 && (
          <Action disabled={busy} onClick={connect}>
            {rows.length ? 'Добавить недостающие' : 'Подключить подборку'}
          </Action>
        )}
        {!!rows.length && (
          <Action
            variant="quiet"
            onClick={() =>
              c.show(
                'Убрать блюда подборки',
                <RemoveCollection
                  c={c}
                  recipes={preset.recipes}
                  legacy={legacy}
                />,
              )
            }
          >
            Убрать…
          </Action>
        )}
      </div>
    </section>
  )
}
