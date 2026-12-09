import { useEffect, useState } from 'react'
import { humanError, rpc } from './backend'
import type { Recipe } from './domain'
import type { Controls } from './types'
import { Icon } from './ui'

type Preset = { title: string; recipes: Recipe[] }
type Profile = {
  lactoseFree: boolean
  preset: Preset | null
  showPreset: boolean
  bankOwner: boolean
}
const demoKey = 'bytovka-example-diet'
const changed = 'bytovka-personal-changed'

function usePresetVisibility(c: Controls) {
  const [saving, wait] = useState(false)
  async function setVisible(enabled: boolean) {
    wait(true)
    try {
      await rpc('set_preset_visibility', { enabled })
      window.dispatchEvent(new Event(changed))
    } catch (e) {
      c.notify(humanError(e))
    } finally {
      wait(false)
    }
  }
  return { saving, setVisible }
}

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
              showPreset: true,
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

export function PersonalSettings({ c }: { c: Controls }) {
  const { profile, error } = usePersonal(c)
  const [busy, wait] = useState(false)
  const { saving, setVisible } = usePresetVisibility(c)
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
          {!!profile.preset?.recipes.length && (
            <label className="draftcheck">
              <input
                type="checkbox"
                disabled={saving}
                checked={profile.showPreset}
                onChange={(e) => setVisible(e.target.checked)}
              />
              Показывать личную подборку в рецептах
            </label>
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

export function PresetLibrary({ c }: { c: Controls }) {
  const { profile } = usePersonal(c)
  const { saving, setVisible } = usePresetVisibility(c)
  const preset = profile?.preset
  const [busy, wait] = useState(false)
  const [onlyPreset, prefer] = useState(false)
  if (profile?.showPreset === false || !preset?.recipes.length) return null
  const missing = preset.recipes.filter(
    (r) => !c.v.doc.recipes.some((x) => x.id === r.id),
  )
  const connect = async () => {
    wait(true)
    try {
      const ok = await c.save((h) => {
        for (const recipe of preset.recipes)
          if (!h.recipes.some((r) => r.id === recipe.id))
            h.recipes.push(structuredClone(recipe))
        if (onlyPreset) {
          const included = new Set(preset.recipes.map((r) => r.id))
          h.excludedRecipes = h.recipes
            .filter((r) => !included.has(r.id))
            .map((r) => r.id)
        }
      })
      if (ok) c.notify('Рецепты добавлены в библиотеку дома.')
    } finally {
      wait(false)
    }
  }
  return (
    <section className="card store">
      <div className="sheethead">
        <h3>{preset.title}</h3>
        <button
          className="icon"
          disabled={saving}
          aria-label="Скрыть личную подборку"
          onClick={() => setVisible(false)}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
      <p>
        {preset.recipes.length} рецептов в личной подборке. После подключения
        блюда появятся в библиотеке вашего дома.
      </p>
      {missing.length > 0 && (
        <label className="draftcheck">
          <input
            type="checkbox"
            checked={onlyPreset}
            onChange={(e) => prefer(e.target.checked)}
          />
          Предлагать в новых меню только блюда из подборки
        </label>
      )}
      <button disabled={busy || !missing.length} onClick={connect}>
        {missing.length ? 'Подключить подборку' : 'Подборка подключена'}
      </button>
    </section>
  )
}
