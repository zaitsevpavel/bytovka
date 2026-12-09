import { useState, useEffect } from 'react'
import { shopApi } from './catalog'
import { recipeSections, recipeText } from './recipeText'
import type { Recipe } from './domain'

type Details = { image?: string; description?: string }
const lookups = new Map<string, Promise<Details>>()
function original(raw?: string) {
  try {
    const url = new URL(raw ?? '')
    if (
      url.protocol === 'https:' &&
      ['vkusvill.ru', 'www.vkusvill.ru'].includes(url.hostname)
    )
      return url.pathname.replace(/\/$/, '')
  } catch {}
  return ''
}

export function RecipeSummary({
  recipe,
  preview = false,
}: {
  recipe: Recipe
  preview?: boolean
}) {
  const [extra, setExtra] = useState<Details>({})
  const source = original(recipe.source)
  useEffect(() => {
    let active = true
    setExtra({})
    if (
      !source ||
      (recipe.image && recipe.description) ||
      (preview && recipe.description)
    )
      return
    const cacheKey = source + ' ' + recipe.title
    let response = lookups.get(cacheKey)
    if (!response) {
      response = shopApi('recipes', { q: recipe.title })
        .then((result) => {
          const entry = result.items?.find(
            (r: { url?: string }) => original(r.url) === source,
          )
          return {
            image: entry?.image,
            description: recipeText(entry?.description),
          }
        })
        .catch(() => {
          lookups.delete(cacheKey)
          return {}
        })
      lookups.set(cacheKey, response)
    }
    void response.then((value) => {
      if (active) setExtra(value)
    })
    return () => {
      active = false
    }
  }, [source, recipe.image, recipe.description, recipe.title, preview])
  const image = recipe.image || extra.image,
    description = recipe.description || extra.description
  const sections = recipeSections(recipe)
  return (
    <div
      className={preview ? 'recipe-preview' : undefined}
      aria-live={preview ? 'polite' : undefined}
    >
      {!preview && image && (
        <img
          key={image}
          className="recipe-photo"
          src={image}
          alt={recipe.title}
          onError={(e) => {
            e.currentTarget.hidden = true
          }}
        />
      )}
      {description ? (
        <p>{description}</p>
      ) : (
        preview && (
          <>
            <p>
              {recipe.items.map((i) => i.name).join(', ') || sections.notes}
            </p>
            <p>{sections.steps.split(/\n|(?<=[.!?])\s/)[0]}</p>
          </>
        )
      )}
    </div>
  )
}
