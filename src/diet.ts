import type { Recipe } from './domain'

const dairyNames: Record<string, string> = {
  молоко: 'Молоко безлактозное',
  творог: 'Творог безлактозный',
  сливки: 'Сливки безлактозные',
  сметана: 'Сметана безлактозная',
  йогурт: 'Йогурт безлактозный',
  кефир: 'Кефир безлактозный',
}

// Only substitute products with an explicit one-to-one equivalent.
export function adaptDairy(recipe: Recipe, lactoseFree: boolean): Recipe {
  if (!lactoseFree) return recipe
  return {
    ...recipe,
    items: recipe.items.map((item) => ({
      ...item,
      name: dairyNames[item.name.trim().toLocaleLowerCase('ru')] ?? item.name,
    })),
  }
}
