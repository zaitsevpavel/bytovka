import { ingredients, type Ingredient, type Recipe } from './domain.ts'

// Render supplier markup as plain text. Paragraph and list boundaries separate instructions.
export function recipeText(value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  return String(value)
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/<\s*(?:br\s*\/?|\/(?:p|li|div))\s*>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim()
}

export function importedParts(rows: { name?: unknown; quantity?: unknown }[]) {
  const items: Ingredient[] = []
  const notes: string[] = []
  let group = ''
  for (const row of rows) {
    const name = recipeText(row.name)
    const quantity = recipeText(row.quantity)
    if (!name) continue
    if (!quantity && name.endsWith(':')) {
      group = name
      continue
    }
    try {
      const [item] = ingredients(name + ' ' + quantity)
      items.push({ ...item, ...(group && { group }) })
    } catch {
      if (group && !notes.includes(group)) notes.push(group)
      notes.push([name, quantity].filter(Boolean).join(' '))
    }
  }
  return { items, ingredientNotes: notes.join('\n') }
}

export function recipeSections(r: Recipe) {
  const vv = /^https?:\/\/(?:[\w-]+\.)*vkusvill\.ru(?:\/|$)/i.test(
    r.source ?? '',
  )
  if (!vv) return { steps: r.steps, notes: r.ingredientNotes ?? '' }
  const marker = /(?:^|\n)Уточнить количество:\s*/
  const match = marker.exec(r.steps)
  const steps = match ? r.steps.slice(0, match.index) : r.steps
  const legacy = match
    ? r.steps
        .slice(match.index + match[0].length)
        .split(/,\s+(?!\d)/)
        .map((s) =>
          recipeText(s)
            .replace(/\s+null$/i, '')
            .trim(),
        )
        .filter(Boolean)
        .join('\n')
    : ''
  return {
    steps: recipeText(steps),
    notes: [r.ingredientNotes, legacy].filter(Boolean).join('\n'),
  }
}
