import { useState } from 'react'
import {
  availableRecipes,
  batchBalance,
  batchItems,
  changeWeekRecipe,
  cookBatch,
  undoCooking,
  finishServing,
  setFreezer,
  displayQty,
  id,
  ingredients,
  invalidateBatch,
  key,
  portionItems,
  meals,
  monday,
  newSlot,
  recipeMeals,
  removeSlots,
  replaceBatch,
  resetWeekDraft,
  weekDraftIds,
  suggestMenu,
  plus,
  type Meal,
  type Recipe,
  type Slot,
} from './domain'
import {
  menuDays,
  overdueBatch,
  relatedServings,
  replacementOptions,
  replaceMeal,
} from './menu'
import {
  Action,
  Confirm,
  Icon,
  fd,
  pretty,
  FieldGrid,
  AddAction,
  PageHeader,
  Segments,
  Panel,
} from './ui'
import type { Controls } from './types'
import { shopApi } from './catalog'
import { RecipeSummary } from './RecipeSummary'
import { usePersonal } from './PersonalSettings'
import { importedParts, recipeSections, recipeText } from './recipeText'
import { collectionRows, removeLibraryRecipes } from './collection'
import { adaptDairy } from './diet'
import { AssistantFood } from './AssistantFood'
function RecipeEditor({ c, recipe }: { c: Controls; recipe?: Recipe }) {
  const [err, fail] = useState('')
  const sections = recipe && recipeSections(recipe)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        try {
          const r: Recipe = {
            id: recipe?.id || id(),
            title: fd(f, 'title'),
            servings: Number(f.get('portions')),
            items: [
              ...ingredients(fd(f, 'items')),
              ...ingredients(fd(f, 'optional')).map((i) => ({
                ...i,
                optional: true,
              })),
            ],
            frequency: f.has('rare') ? 'редко' : undefined,
            fresh: f.has('fresh'),
            steps: fd(f, 'steps'),
            ...(fd(f, 'notes') && { ingredientNotes: fd(f, 'notes') }),
            source: recipe?.source,
            image: recipe?.image,
            description: fd(f, 'description') || undefined,
            meals: f.getAll('meals').map(String) as Meal[],
          }
          for (const item of r.items) {
            const previous = recipe?.items.find((i) => key(i) === key(item))
            if (previous?.group) item.group = previous.group
            if (previous?.alternatives)
              item.alternatives = previous.alternatives
          }
          if (new Set(r.items.map(key)).size !== r.items.length)
            throw Error('Объедините повторяющийся ингредиент в одну строку.')
          if (!r.items.length && !r.ingredientNotes)
            throw Error('Добавьте хотя бы один ингредиент.')
          if (
            await c.save((h) => {
              const i = h.recipes.findIndex((x) => x.id === r.id)
              if (i >= 0) h.recipes[i] = r
              else h.recipes.push(r)
            })
          )
            c.close()
        } catch (ex) {
          fail((ex as Error).message)
        }
      }}
    >
      <label>
        Название
        <input
          name="title"
          required
          defaultValue={recipe?.title}
          maxLength={100}
        />
      </label>
      <label>
        Краткое описание
        <textarea
          name="description"
          rows={2}
          maxLength={1500}
          defaultValue={recipe?.description}
        />
      </label>
      <label>
        Рецепт на столько порций
        <input
          name="portions"
          type="number"
          min="1"
          max="100"
          required
          defaultValue={recipe?.servings || 2}
        />
      </label>
      <label>
        Ингредиенты, по одному в строке
        <textarea
          name="items"
          required={!sections?.notes}
          rows={4}
          placeholder={'Рис 300 г\nЯйца 2 шт'}
          defaultValue={recipe?.items
            .filter((i) => !i.optional)
            .map((i) => i.name + ' ' + i.qty + ' ' + i.unit)
            .join('\n')}
        />
      </label>
      <label>
        Добавки по желанию
        <textarea
          name="optional"
          rows={2}
          placeholder="Продукт, количество и единица"
          defaultValue={recipe?.items
            .filter((i) => i.optional)
            .map((i) => i.name + ' ' + i.qty + ' ' + i.unit)
            .join('\n')}
        />
      </label>
      <label className="draftcheck">
        <input
          type="checkbox"
          name="rare"
          defaultChecked={recipe?.frequency === 'редко'}
        />{' '}
        Предлагать реже
      </label>
      <label className="draftcheck">
        <input type="checkbox" name="fresh" defaultChecked={recipe?.fresh} />{' '}
        Готовить только на один приём
      </label>
      <fieldset>
        <legend>Предлагать на</legend>
        {meals.map((meal) => (
          <label key={meal} className="draftcheck">
            <input
              type="checkbox"
              name="meals"
              value={meal}
              defaultChecked={(recipe
                ? recipeMeals(recipe)
                : ['Обед', 'Ужин']
              ).includes(meal)}
            />
            {meal}
          </label>
        ))}
      </fieldset>
      {sections?.notes && (
        <label>
          Дополнительные ингредиенты
          <textarea name="notes" rows={4} defaultValue={sections.notes} />
        </label>
      )}
      <label>
        Как готовить
        <textarea name="steps" rows={3} defaultValue={sections?.steps} />
      </label>
      {err && <p role="alert">{err}</p>}
      <button className="primary">Сохранить рецепт</button>
    </form>
  )
}
function SlotEditor({
  c,
  date,
  known,
  existing,
  onSaved,
}: {
  c: Controls
  date: string
  known?: Recipe
  existing?: Slot
  onSaved?: () => void
}) {
  const h = c.v.doc
  const { profile, error } = usePersonal(c)
  const [day, setDay] = useState(existing?.date || date)
  const [source, setSource] = useState(
    existing?.mode === 'Доготовить заготовку'
      ? 'prep'
      : existing?.mode === 'Из морозилки'
        ? 'frozen'
        : existing?.mode === 'Разогреть'
          ? 'left'
          : 'new',
  )
  const [recipeId, chooseRecipe] = useState(
    known?.id || existing?.recipe.id || '',
  )
  const [batchId, chooseBatch] = useState(existing?.batch || '')
  const [err, fail] = useState('')
  const recipes = availableRecipes(h, day || date)
  const original = recipes.find((r) => r.id === recipeId) ?? recipes[0]
  const recipe =
    original && profile ? adaptDairy(original, profile.lactoseFree) : undefined
  const batches = h.slots.filter((s) => {
    if (s.mode !== 'Готовить' || s.id === existing?.id || s.date > day)
      return false
    const left = batchBalance(h.slots, s, existing?.id)
    return (
      (source === 'prep'
        ? left.prep
        : source === 'frozen'
          ? left.frozen
          : left.fresh) > 0
    )
  })
  const batch = batches.find((s) => s.batch === batchId) || batches[0]
  const related =
    existing?.mode === 'Готовить'
      ? h.slots.filter(
          (s) => s.batch === existing.batch && s.id !== existing.id,
        )
      : []
  const shown = source === 'new' ? recipe : batch?.recipe
  const people = c.v.members.length || 1
  const editableItems = source === 'new' || !batch?.cooked
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const meal = fd(f, 'meal') as Meal
        const servings = Number(f.get('servings'))
        const cook = people === 1 ? c.v.me : fd(f, 'cook')
        if (!shown) return
        let slot: Slot
        if (source === 'new' && recipe) {
          slot = newSlot(day, meal, recipe, servings, cook)
          slot.yield = Number(f.get('yield'))
          if (slot.yield < servings)
            return fail(
              'Приготовьте не меньше порций, чем запланировано на этот приём.',
            )
        } else {
          if (!batch) return fail('Выберите готовую партию.')
          const balance = batchBalance(h.slots, batch, existing?.id)
          const left =
            source === 'prep'
              ? balance.prep
              : source === 'frozen'
                ? balance.frozen
                : balance.fresh
          if (servings > left) return fail('Доступно порций: ' + left)
          slot = {
            ...batch,
            id: id(),
            date: day,
            meal,
            servings,
            served: false,
            mode:
              source === 'prep'
                ? 'Доготовить заготовку'
                : source === 'frozen'
                  ? 'Из морозилки'
                  : 'Разогреть',
            cook,
          }
        }
        if (editableItems) {
          const included = f.getAll('item').map(String)
          if (!included.length) return fail('Оставьте хотя бы один ингредиент.')
          slot.omitted = shown.items
            .map(key)
            .filter((k) => !included.includes(k))
        }
        if (existing?.mode === 'Готовить' && existing.cooked)
          return fail('Партия уже приготовлена.')
        if (
          await c.save((d) => {
            if (
              existing?.mode === 'Готовить' &&
              (related.length || existing.frozenYield || existing.prepYield)
            ) {
              replaceBatch(d, existing, slot, c.day)
              return
            }
            if (existing) {
              slot.id = existing.id
              invalidateBatch(d, existing, c.day)
              removeSlots(d, new Set([existing.id]), slot, c.day)
            }
            d.slots.push(slot)
            invalidateBatch(d, slot, c.day)
          })
        )
          (onSaved ?? c.close)()
      }}
    >
      <FieldGrid singleOnMobile>
        <label>
          День
          <input
            type="date"
            name="date"
            required
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </label>
        <label>
          Приём пищи
          <select
            name="meal"
            defaultValue={
              existing?.meal || (known && recipeMeals(known)[0]) || 'Ужин'
            }
          >
            {meals.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      </FieldGrid>
      <label>
        Что сделать
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="new">Приготовить</option>
          <option value="left">Разогреть порции</option>
          <option value="frozen">Разогреть замороженную порцию</option>
          <option value="prep">Доготовить замороженную заготовку</option>
        </select>
      </label>
      {source === 'new' ? (
        <label>
          Рецепт
          <select
            required
            value={original?.id || ''}
            onChange={(e) => chooseRecipe(e.target.value)}
          >
            {recipes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label>
          Партия
          <select
            required
            value={batch?.batch || ''}
            onChange={(e) => chooseBatch(e.target.value)}
          >
            {batches.map((s) => (
              <option key={s.id} value={s.batch}>
                {s.recipe.title} · {pretty(s.date)}
              </option>
            ))}
          </select>
        </label>
      )}
      {source === 'prep' && batch && <p>Оставшийся шаг · {batch.prepStep}</p>}
      {!shown && (
        <p role="status">
          {source === 'new'
            ? error ||
              (profile
                ? 'Добавьте подходящие рецепты в библиотеку и включите их на эту неделю.'
                : 'Загружаем настройки…')
            : 'На выбранный день нет свободных порций.'}
        </p>
      )}
      <FieldGrid>
        <label>
          Порций на приём
          <input
            type="number"
            name="servings"
            min="1"
            max="100"
            required
            defaultValue={existing?.servings ?? people}
          />
        </label>
        {source === 'new' && recipe && (
          <label>
            Всего порций
            <input
              key={recipe?.id}
              type="number"
              name="yield"
              min="1"
              max="100"
              required
              defaultValue={
                existing?.yield ??
                (recipe?.fresh
                  ? people
                  : Math.max(people, recipe?.servings ?? 1))
              }
            />
          </label>
        )}
      </FieldGrid>
      {shown && editableItems && (
        <IngredientChoices
          key={source + shown.id + (batch?.id ?? '') + profile?.lactoseFree}
          recipe={shown}
          omitted={
            existing?.recipe.id === shown.id
              ? existing.omitted
              : source === 'new'
                ? shown.items.filter((i) => i.optional).map(key)
                : batch?.omitted
          }
        />
      )}
      {people > 1 && (
        <label>
          Кто отвечает
          <select name="cook" defaultValue={existing?.cook || c.v.me}>
            {c.v.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {!!related.length && (
        <p>
          Замена готовки обновит все связанные приёмы этой партии (
          {related.length}). Затем утвердите изменённые недели.
        </p>
      )}
      {err && <p role="alert">{err}</p>}
      <button className="primary" disabled={!shown}>
        Сохранить в меню
      </button>
    </form>
  )
}
function ReplaceMeal({ c, slot }: { c: Controls; slot: Slot }) {
  const { profile, error } = usePersonal(c)
  const options = replacementOptions(c.v.doc, slot)
  const related = relatedServings(c.v.doc, slot)
  const [picked, choose] = useState('')
  const [busy, setBusy] = useState(false)
  const chosen = options.find((r) => r.id === picked)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!profile || !chosen || busy) return
        setBusy(true)
        try {
          if (
            await c.save((h) =>
              replaceMeal(
                h,
                slot,
                adaptDairy(chosen, profile.lactoseFree),
                c.day,
              ),
            )
          )
            c.close()
        } finally {
          setBusy(false)
        }
      }}
    >
      <p>
        {pretty(slot.date)} · {slot.meal} · {slot.servings} порц.
      </p>
      <p>Выберите, что приготовить вместо «{slot.recipe.title}».</p>
      {options.length ? (
        <fieldset className="choice-list">
          <legend>Блюда на эту неделю</legend>
          {options.map((r) => (
            <div key={r.id}>
              <label className="draftcheck">
                <input
                  type="radio"
                  name="replacement"
                  value={r.id}
                  checked={picked === r.id}
                  onChange={() => choose(r.id)}
                />
                {r.title}
              </label>
              {picked === r.id && <RecipeSummary recipe={r} preview />}
            </div>
          ))}
        </fieldset>
      ) : (
        <p>В пожеланиях на эту неделю пока нет другой подходящей замены.</p>
      )}
      {!!related.length && (
        <div>
          <strong>Замена также обновит</strong>
          <ul>
            {related.map((s) => (
              <li key={s.id}>
                {pretty(s.date)} · {s.meal}
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!profile || !chosen || busy}>
        Сохранить замену
      </button>
      <Action
        variant="quiet"
        onClick={() =>
          c.push(
            'Изменить приём пищи',
            <SlotEditor
              c={c}
              date={slot.date}
              existing={slot}
              onSaved={() => c.back(2)}
            />,
          )
        }
      >
        Изменить дату, порции или способ приготовления
      </Action>
    </form>
  )
}

function openMeal(c: Controls, slot: Slot) {
  c.push(
    (current) =>
      current.v.doc.slots.find((s) => s.id === slot.id)?.recipe.title ??
      slot.recipe.title,
    (current) => {
      const row = current.v.doc.slots.find((s) => s.id === slot.id)
      return row ? (
        <RecipeView
          key={row.id + current.v.revision}
          c={current}
          r={row.recipe}
          date={row.date}
          slot={row}
        />
      ) : (
        <p>Приём пищи уже убран из меню.</p>
      )
    },
  )
}

function MealRow({ c, slot }: { c: Controls; slot: Slot }) {
  const past = slot.date < c.day
  const root = overdueBatch(c.v.doc.slots, slot, c.day)
  const status =
    slot.mode === 'Готовить'
      ? slot.cooked
        ? 'Приготовлено'
        : past
          ? 'Готовка не подтверждена'
          : 'Готовить'
      : slot.served
        ? 'Подано'
        : slot.mode
  return (
    <button
      className={'meal-row' + (past ? ' past' : '')}
      onClick={() => openMeal(c, slot)}
    >
      <span className="meal-label">{slot.meal}</span>
      <strong>{slot.recipe.title}</strong>
      <small>
        {status} · {slot.servings} порц.
      </small>
      {root && (
        <span className="batch-warning">
          <Icon name="warning" size={16} />
          Готовка за {pretty(root.date)} не подтверждена
        </span>
      )}
    </button>
  )
}

function IngredientChoices({
  recipe,
  omitted = [],
}: {
  recipe: Recipe
  omitted?: string[]
}) {
  return (
    <fieldset>
      <legend>Состав на этот день</legend>
      {recipe.items.map((i) => (
        <label key={key(i)} className="draftcheck">
          <input
            type="checkbox"
            name="item"
            value={key(i)}
            defaultChecked={!omitted.includes(key(i))}
          />
          {i.name}
          {i.optional ? ' · по желанию' : ''}
        </label>
      ))}
    </fieldset>
  )
}
function Composition({ c, slot }: { c: Controls; slot: Slot }) {
  const [error, fail] = useState('')
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const included = new FormData(e.currentTarget)
          .getAll('item')
          .map(String)
        if (!included.length) return fail('Оставьте хотя бы один ингредиент.')
        if (
          await c.save((h) => {
            const row = h.slots.find((s) => s.id === slot.id)!
            row.omitted = row.recipe.items
              .map(key)
              .filter((k) => !included.includes(k))
            invalidateBatch(h, row, c.day)
          })
        )
          c.close()
      }}
    >
      <IngredientChoices recipe={slot.recipe} omitted={slot.omitted} />
      {error && <p role="alert">{error}</p>}
      <button className="primary">Сохранить состав</button>
    </form>
  )
}
function RecipeView({
  c,
  r,
  date,
  slot,
}: {
  c: Controls
  r: Recipe
  date: string
  slot?: Slot
}) {
  const h = c.v.doc
  const { profile: personal } = usePersonal(c)
  const [freezerError, failFreezer] = useState('')
  const root =
    slot && h.slots.find((s) => s.batch === slot.batch && s.mode === 'Готовить')
  const missingCook = slot && overdueBatch(h.slots, slot, c.day)
  const owner =
    c.v.members.length > 1 && c.v.members.find((m) => m.id === slot?.cook)?.name
  const items = slot ? portionItems(slot) : r.items
  const sections = recipeSections(r)
  const balance = root && batchBalance(h.slots, root)
  const week = monday(date)
  const excluded = h.excludedRecipes?.includes(r.id) ?? false
  return (
    <>
      <p className="byline">
        {slot
          ? [slot.meal, owner, slot.mode, slot.servings + ' порц.']
              .filter(Boolean)
              .join(' · ')
          : r.servings + ' порц.'}
      </p>
      <RecipeSummary key={r.id} recipe={r} />
      {missingCook && (
        <div className="settings-group">
          <span className="batch-warning">
            <Icon name="warning" size={16} />
            Готовка за {pretty(missingCook.date)} не подтверждена
          </span>
          <div>
            <Action variant="quiet" onClick={() => openMeal(c, missingCook)}>
              Открыть готовку
            </Action>
          </div>
        </div>
      )}
      <h3>{slot ? 'На этот приём пищи' : 'Ингредиенты'}</h3>
      <ul className="ingredient">
        {items.flatMap((i, n) => [
          ...(i.group && i.group !== items[n - 1]?.group
            ? [
                <li key={'group' + n}>
                  <b>{i.group}</b>
                </li>,
              ]
            : []),
          <li key={n}>
            <span>
              {i.name}
              {!slot && i.optional ? ' · по желанию' : ''}
            </span>
            <strong>
              {displayQty(i.qty)} {i.unit}
            </strong>
          </li>,
        ])}
        {sections.notes
          .split('\n')
          .filter(Boolean)
          .map((text, n) => (
            <li key={'note' + n}>
              {text.endsWith(':') ? <b>{text}</b> : text}
            </li>
          ))}
      </ul>
      {slot?.mode === 'Готовить' && slot.yield !== slot.servings && (
        <details>
          <summary>На всю готовку · {slot.yield} порц.</summary>
          <ul className="ingredient">
            {batchItems(h.slots, slot).map((i, n) => (
              <li key={n}>
                <span>{i.name}</span>
                <strong>
                  {displayQty(i.qty)} {i.unit}
                </strong>
              </li>
            ))}
          </ul>
        </details>
      )}
      {slot?.mode === 'Доготовить заготовку' && (
        <>
          <h3>После размораживания</h3>
          <p>{slot.prepStep}</p>
        </>
      )}
      <h3>Как готовить</h3>
      {sections.steps ? (
        <ol className="recipe-steps">
          {sections.steps
            .split(/\n+/)
            .filter(Boolean)
            .map((step, i) => (
              <li key={i}>{step}</li>
            ))}
        </ol>
      ) : (
        <p>Шаги пока не добавлены.</p>
      )}
      {r.source && (
        <a href={r.source} target="_blank" rel="noreferrer">
          Открыть оригинал рецепта
        </a>
      )}
      <div className="stack">
        {slot ? (
          <>
            {!root?.cooked && (
              <button
                onClick={() =>
                  c.push(
                    'Состав на этот день',
                    <Composition c={c} slot={slot} />,
                  )
                }
              >
                Изменить состав на этот день
              </button>
            )}
            {slot.mode === 'Готовить' && balance && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  const f = new FormData(e.currentTarget)
                  const ready = Number(f.get('frozen')),
                    prep = Number(f.get('prep'))
                  if (ready + prep > slot.yield - balance.freshUsed) {
                    failFreezer(
                      'На заморозку осталось порций: ' +
                        (slot.yield - balance.freshUsed),
                    )
                    return
                  }
                  if (prep > 0 && !fd(f, 'prepStep')) {
                    failFreezer(
                      'Укажите, как доготовить замороженную заготовку.',
                    )
                    return
                  }
                  if (
                    await c.save((d) => {
                      const batch = d.slots.find((s) => s.id === slot.id)!
                      setFreezer(
                        d,
                        batch,
                        ready,
                        prep,
                        fd(f, 'prepStep'),
                        c.day,
                      )
                    })
                  )
                    c.close()
                }}
              >
                <p>
                  Свободные порции · {balance.fresh} для разогрева,{' '}
                  {balance.frozen} готовых замороженных и {balance.prep}{' '}
                  заготовок
                </p>
                {slot.yield > balance.freshUsed && (
                  <fieldset>
                    <legend>Оставить в морозилке</legend>
                    <label>
                      Готовых порций для разогрева
                      <input
                        type="number"
                        min={balance.frozenUsed}
                        max={slot.yield - balance.freshUsed}
                        defaultValue={balance.frozenTotal}
                        name="frozen"
                        required
                      />
                    </label>
                    <label>
                      Порций полуфабриката
                      <input
                        type="number"
                        min={balance.prepUsed}
                        max={slot.yield - balance.freshUsed}
                        defaultValue={balance.prepTotal}
                        name="prep"
                        required
                      />
                    </label>
                    <label>
                      Как доготовить полуфабрикат
                      <textarea
                        name="prepStep"
                        rows={2}
                        maxLength={500}
                        defaultValue={slot.prepStep || ''}
                      />
                    </label>
                    {freezerError && <p role="alert">{freezerError}</p>}
                    <button>Сохранить порции</button>
                  </fieldset>
                )}
              </form>
            )}
            {slot.mode !== 'Готовить' && !slot.served && root?.cooked && (
              <button
                className="primary"
                onClick={async () => {
                  if (await c.save((h) => finishServing(h, slot.id))) c.close()
                }}
              >
                {slot.mode === 'Доготовить заготовку'
                  ? 'Заготовка доготовлена'
                  : 'Порции поданы'}
              </button>
            )}
            {slot.mode === 'Готовить' &&
              (slot.cooked ? (
                <button
                  onClick={async () => {
                    const affected = h.slots.filter(
                      (s) => s.batch === slot.batch && s.served,
                    )
                    const confirmUndo = affected.length > 0 || !slot.deductions
                    const undo = async () => {
                      if (
                        (await c.save((d) => undoCooking(d, slot.id))) &&
                        confirmUndo
                      )
                        c.close()
                    }
                    if (confirmUndo) {
                      c.push(
                        'Отменить отметку о готовке?',
                        <Confirm
                          message="Отметить блюдо как неприготовленное?"
                          accept={undo}
                          cancel={c.close}
                        >
                          {!!affected.length && (
                            <p>
                              Снимется отметка о подаче:{' '}
                              {affected
                                .map((s) => pretty(s.date) + ' · ' + s.meal)
                                .join(', ')}
                              .
                            </p>
                          )}
                          {!slot.deductions && (
                            <p>
                              Эта готовка записана до появления истории
                              списаний. При необходимости поправьте количество
                              продуктов в запасах вручную.
                            </p>
                          )}
                        </Confirm>,
                      )
                    } else await undo()
                  }}
                >
                  Не готовили
                </button>
              ) : (
                <button
                  className="primary"
                  onClick={async () => {
                    await c.save((d) =>
                      cookBatch(
                        d,
                        slot,
                        c.v.me,
                        c.day,
                        c.v.members.find((m) => m.id !== c.v.me)?.id || '',
                      ),
                    )
                  }}
                >
                  Приготовили
                </button>
              ))}
            <button
              disabled={slot.mode === 'Готовить' ? slot.cooked : slot.served}
              onClick={() =>
                c.push('Заменить блюдо', <ReplaceMeal c={c} slot={slot} />)
              }
            >
              Заменить
            </button>
            <button
              disabled={slot.mode === 'Готовить' ? slot.cooked : slot.served}
              onClick={async () => {
                if (
                  slot.mode === 'Готовить' &&
                  c.v.doc.slots.some(
                    (s) => s.batch === slot.batch && s.id !== slot.id,
                  )
                ) {
                  c.notify(
                    'У этой готовки есть связанные порции. Сначала измените их.',
                  )
                  return
                }
                if (
                  await c.save((h) => {
                    invalidateBatch(h, slot, c.day)
                    removeSlots(h, new Set([slot.id]), undefined, c.day)
                  })
                )
                  c.close()
              }}
            >
              Убрать из этого дня
            </button>
          </>
        ) : (
          <>
            <button
              className="primary"
              disabled={
                !availableRecipes(h, week).some((item) => item.id === r.id)
              }
              onClick={() =>
                c.show(
                  'Добавить в меню',
                  <SlotEditor c={c} date={date} known={r} />,
                )
              }
            >
              В меню
            </button>
            <button
              onClick={async () => {
                if (
                  await c.save((d) => {
                    const ids =
                      d.excludedRecipes?.filter((id) => id !== r.id) ?? []
                    d.excludedRecipes = excluded ? ids : [...ids, r.id]
                  })
                )
                  c.close()
              }}
            >
              {excluded ? 'Вернуть в рацион' : 'Исключить из рациона'}
            </button>
            <small>
              Блюдо останется в вашей библиотеке рецептов. При составлении меню
              оно будет предлагаться только на те недели, для которых вы
              отметите его в «Пожеланиях по блюдам».
            </small>
            <button
              onClick={() =>
                c.show('Изменить рецепт', <RecipeEditor c={c} recipe={r} />)
              }
            >
              Изменить рецепт
            </button>
            <button
              onClick={async () => {
                const row = collectionRows(
                  h,
                  personal?.preset?.recipes ?? [],
                  personal?.legacyCollection,
                ).find((x) => x.recipe.id === r.id)
                if (
                  (!personal || row?.edited) &&
                  !window.confirm(
                    row?.edited
                      ? 'Вы изменили этот рецепт. При удалении правки будут потеряны. Убрать его из библиотеки?'
                      : 'Не удалось сверить рецепт с подборкой. При удалении ваши правки будут потеряны. Продолжить?',
                  )
                )
                  return
                if (
                  await c.save((h) => removeLibraryRecipes(h, new Set([r.id])))
                )
                  c.close()
              }}
            >
              Убрать из библиотеки
            </button>
          </>
        )}
      </div>
    </>
  )
}
function ExternalRecipes({ c }: { c: Controls }) {
  const { profile, error } = usePersonal(c)
  const [results, setResults] = useState<any[]>([]),
    [msg, setMsg] = useState('')
  return (
    <>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const q = fd(new FormData(e.currentTarget), 'q')
          setMsg('Ищем рецепты…')
          try {
            const r = await shopApi('recipes', {
              q,
              lactoseFree: profile?.lactoseFree === true,
            })
            setResults(r.items)
            setMsg(r.items.length ? '' : 'Ничего не найдено.')
          } catch (e) {
            setMsg((e as Error).message)
          }
        }}
      >
        <label>
          Поиск во ВкусВилле
          <input name="q" required placeholder="Блюдо или ингредиент" />
        </label>
        <button disabled={!profile}>Искать</button>
        {error && <p role="alert">{error}</p>}
      </form>
      <p aria-live="polite">{msg}</p>
      {results.map((x) => (
        <article className="row" key={x.id}>
          <div className="flex">
            <strong>{x.name}</strong>
            <p>
              <a href={x.url} target="_blank" rel="noreferrer">
                Рецепт ВкусВилла
              </a>
            </p>
            <button
              onClick={() => {
                const parts = importedParts(x.ingredients ?? [])
                const steps = (x.steps ?? [])
                  .map((s: { text?: string }) => recipeText(s.text))
                  .filter(Boolean)
                  .join('\n')
                c.show(
                  'Сохранить рецепт',
                  <RecipeEditor
                    c={c}
                    recipe={{
                      id: id(),
                      title: recipeText(x.name),
                      servings: Number(x.portions) || 2,
                      ...parts,
                      image: x.image || undefined,
                      description:
                        recipeText(x.description).slice(0, 1500) || undefined,
                      steps,
                      source: x.url,
                    }}
                  />,
                )
              }}
            >
              В библиотеку
            </button>
          </div>
        </article>
      ))}
    </>
  )
}
function WeekDraft({ c, week }: { c: Controls; week: string }) {
  const { profile, error: profileError } = usePersonal(c)
  const [error, setError] = useState('')
  const h = c.v.doc
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const selected = f.getAll('meal').map(String) as Meal[]
        if (!selected.length) {
          setError('Выберите хотя бы один приём пищи.')
          return
        }
        const available = selected.filter((meal) =>
          availableRecipes(h, week).some((r) => recipeMeals(r).includes(meal)),
        )
        if (available.length < selected.length) {
          setError(
            'Отметьте подходящие рецепты в библиотеке для: ' +
              selected.filter((meal) => !available.includes(meal)).join(', '),
          )
          return
        }
        let added = 0
        if (
          await c.save((d) => {
            added = suggestMenu(
              d,
              week,
              c.day,
              selected,
              c.v.members.map((p) => p.id),
              Number(f.get('portions')),
              Number(f.get('batchDays')),
              (r) => adaptDairy(r, profile!.lactoseFree),
            )
          })
        ) {
          c.close()
          c.notify(
            added
              ? 'Добавлено в черновик: ' + added
              : 'На выбранные дни все приёмы пищи уже заполнены.',
          )
        }
      }}
    >
      <p>
        Заполним свободные места с {pretty(week > c.day ? week : c.day)}.
        Завтраки готовим свежими. Для обедов и ужинов подберём блюда на
        несколько порций.
      </p>
      <fieldset>
        <legend>Приёмы пищи</legend>
        {meals.map((meal) => (
          <label className="draftcheck" key={meal}>
            <input
              type="checkbox"
              name="meal"
              value={meal}
              defaultChecked={['Завтрак', 'Обед', 'Ужин'].includes(meal)}
            />{' '}
            {meal}
          </label>
        ))}
      </fieldset>
      <label>
        Порций за один приём
        <input
          name="portions"
          type="number"
          min="1"
          max="30"
          required
          defaultValue={c.v.members.length || 1}
        />
      </label>
      <label>
        На сколько дней готовить обеды и ужины
        <select name="batchDays" defaultValue="3">
          <option value="1">На один день</option>
          <option value="2">На два дня</option>
          <option value="3">На три дня</option>
        </select>
      </label>
      {profileError && <p role="alert">{profileError}</p>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!profile}>
        Предложить меню
      </button>
    </form>
  )
}
function WeekRecipes({ c, week }: { c: Controls; week: string }) {
  const h = c.v.doc
  const eligible = h.recipes
  const selected = new Set(availableRecipes(h, week).map((r) => r.id))
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const picks = new Set(
          new FormData(e.currentTarget).getAll('recipe').map(String),
        )
        if (
          await c.save((d) => {
            for (const recipe of eligible) {
              const omit = !picks.has(recipe.id)
              if (selected.has(recipe.id) === omit)
                changeWeekRecipe(d, week, recipe.id, omit, c.day)
            }
          })
        )
          c.close()
      }}
    >
      <p>
        {pretty(week)} — {pretty(plus(week, 6))}. Если снять отметку, блюдо не
        будет предлагаться для меню на эту неделю. Чтобы исключить блюдо из
        рациона или вернуть его в рацион, откройте карточку блюда в разделе
        «Рецепты».
      </p>
      <fieldset>
        <legend>Можно предложить на этой неделе</legend>
        {eligible.map((r) => (
          <label className="draftcheck" key={r.id}>
            <input
              type="checkbox"
              name="recipe"
              value={r.id}
              defaultChecked={selected.has(r.id)}
            />{' '}
            {r.title}
            {h.excludedRecipes?.includes(r.id) ? ' · обычно вне рациона' : ''}
          </label>
        ))}
      </fieldset>
      <button className="primary">Сохранить выбор</button>
    </form>
  )
}
export function Food({ c }: { c: Controls }) {
  const [view, setView] = useState('Меню'),
    [week, setWeek] = useState(monday(c.day))
  const h = c.v.doc,
    slots = h.slots.filter((s) => s.date >= week && s.date < plus(week, 7))
  const previousCooks = slots.filter(
    (s) => s.date < c.day && s.mode === 'Готовить' && s.cooked,
  )
  const days = menuDays(slots, week, c.day)
  const resetCount = weekDraftIds(h, week, c.day).size
  return (
    <>
      <PageHeader title="Еда">
        <AddAction
          onClick={() =>
            view === 'Меню'
              ? c.show(
                  'Добавить в меню',
                  <SlotEditor
                    c={c}
                    date={week === monday(c.day) ? c.day : week}
                  />,
                )
              : c.show('Свой рецепт', <RecipeEditor c={c} />)
          }
        />
      </PageHeader>
      <Segments
        options={['Меню', 'Рецепты']}
        value={view}
        onChange={setView}
        label="Раздел еды"
      />
      {view === 'Меню' ? (
        <>
          <section className="week-panel" aria-label="Планирование недели">
            <div className="week">
              <button
                aria-label="Предыдущая неделя"
                onClick={() => setWeek(plus(week, -7))}
              >
                ‹
              </button>
              <strong>
                {week.slice(0, 7) === plus(week, 6).slice(0, 7)
                  ? Number(week.slice(-2))
                  : pretty(week)}{' '}
                – {pretty(plus(week, 6))}
              </strong>
              <button
                aria-label="Следующая неделя"
                onClick={() => setWeek(plus(week, 7))}
              >
                ›
              </button>
            </div>
            <div className="week-tools">
              <button
                disabled={plus(week, 6) < c.day}
                onClick={() =>
                  c.show(
                    'Пожелания по блюдам',
                    <WeekRecipes c={c} week={week} />,
                  )
                }
              >
                Пожелания по блюдам
              </button>

              <button
                disabled={plus(week, 6) < c.day}
                onClick={() =>
                  c.show('Черновик на неделю', <WeekDraft c={c} week={week} />)
                }
              >
                Предложить неделю
              </button>
              {resetCount > 0 && (
                <button
                  onClick={() =>
                    c.show(
                      'Сбросить черновик недели?',
                      <>
                        <p>
                          {pretty(week)} — {pretty(plus(week, 6))}. Приёмов пищи
                          к удалению: {resetCount}. В их число входят и
                          добавленные вручную.
                        </p>
                        <div className="actions">
                          <button onClick={c.close}>Отмена</button>
                          <button
                            onClick={async () => {
                              if (
                                await c.save((d) =>
                                  resetWeekDraft(d, week, c.day),
                                )
                              ) {
                                c.close()
                                c.notify('Черновик сброшен.')
                              }
                            }}
                          >
                            Сбросить черновик
                          </button>
                        </div>
                      </>,
                    )
                  }
                >
                  Сбросить черновик
                </button>
              )}
              <button
                disabled={!slots.length || h.approved.includes(week)}
                onClick={() =>
                  c.save((d) => {
                    if (!d.approved.includes(week)) d.approved.push(week)
                  })
                }
              >
                {h.approved.includes(week)
                  ? 'Меню утверждено'
                  : 'Утвердить неделю'}
              </button>
            </div>
          </section>
          {days.map(({ date, entries }) => (
            <section className="mealday" key={date}>
              <h3>
                {pretty(date, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'short',
                })}
              </h3>
              <Panel>
                {entries.map((slot) => (
                  <MealRow key={slot.id} c={c} slot={slot} />
                ))}
                {date >= c.day && (
                  <button
                    className="emptybtn"
                    onClick={() =>
                      c.show(
                        'Добавить в меню',
                        <SlotEditor c={c} date={date} />,
                      )
                    }
                  >
                    + Приём пищи
                  </button>
                )}
              </Panel>
            </section>
          ))}
          {!!previousCooks.length && (
            <details>
              <summary>Прошедшие готовки ({previousCooks.length})</summary>
              {previousCooks.map((s) => (
                <div key={s.id}>
                  <small>{pretty(s.date)}</small>
                  <MealRow slot={s} c={c} />
                </div>
              ))}
            </details>
          )}
          {!days.length && (
            <p className="empty">
              На этой неделе нет неподтверждённых готовок.
            </p>
          )}
        </>
      ) : (
        <>
          {!c.demo && (
            <button
              className="wide"
              onClick={() =>
                c.show(
                  'Кухонный помощник',
                  <AssistantFood
                    c={c}
                    edit={(r) =>
                      c.show(
                        'Проверить рецепт',
                        <RecipeEditor c={c} recipe={r} />,
                      )
                    }
                  />,
                )
              }
            >
              Кухонный помощник
            </button>
          )}
          {!c.demo && (
            <button
              className="wide"
              onClick={() =>
                c.show('Готовые рецепты', <ExternalRecipes c={c} />)
              }
            >
              Найти рецепт во ВкусВилле
            </button>
          )}
          <Panel>
            {h.recipes.map((r) => (
              <button
                className="menurow"
                key={r.id}
                onClick={() =>
                  c.show(
                    r.title,
                    <RecipeView
                      c={c}
                      r={r}
                      date={week === monday(c.day) ? c.day : week}
                    />,
                  )
                }
              >
                <Icon name="book" />
                <strong>{r.title}</strong>
                <small>
                  {h.excludedRecipes?.includes(r.id)
                    ? 'Вне рациона'
                    : r.servings + ' порц.'}
                </small>
              </button>
            ))}
          </Panel>
        </>
      )}
    </>
  )
}
