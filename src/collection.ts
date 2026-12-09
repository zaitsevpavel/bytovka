import type { Home, Recipe } from './domain'

export function connectCollection(h: Home, recipes: Recipe[], legacy = false) {
  // Existing library entries predate this connection and remain separately owned.
  h.collectionExisting ??= legacy
    ? []
    : h.recipes
        .filter((r) => recipes.some((x) => x.id === r.id))
        .map((r) => r.id)
  h.collectionImports ??= {}
  for (const recipe of recipes) {
    if (h.recipes.some((r) => r.id === recipe.id)) continue
    h.collectionExisting = h.collectionExisting.filter((id) => id !== recipe.id)
    h.recipes.push(structuredClone(recipe))
    h.collectionImports[recipe.id] = structuredClone(recipe)
  }
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)]),
    )
  return value
}
export function collectionRows(h: Home, offered: Recipe[], legacy = false) {
  return h.recipes.flatMap((recipe) => {
    const imported = h.collectionImports?.[recipe.id]
    const reference =
      imported ?? (legacy && offered.find((r) => r.id === recipe.id))
    if (!reference || h.collectionExisting?.includes(recipe.id)) return []
    return [
      {
        recipe,
        legacy: !imported,
        edited:
          JSON.stringify(canonical(reference)) !==
          JSON.stringify(canonical(recipe)),
      },
    ]
  })
}
export function removeLibraryRecipes(h: Home, ids: Set<string>) {
  h.recipes = h.recipes.filter((r) => !ids.has(r.id))
  for (const id of ids) if (h.collectionImports) delete h.collectionImports[id]
  if (h.collectionExisting)
    h.collectionExisting = h.collectionExisting.filter((id) => !ids.has(id))
  if (h.excludedRecipes)
    h.excludedRecipes = h.excludedRecipes.filter((id) => !ids.has(id))
  for (const weeks of [h.weekIncludedRecipes, h.weekExcludedRecipes])
    for (const [week, list] of Object.entries(weeks ?? {}))
      weeks![week] = list.filter((id) => !ids.has(id))
}
