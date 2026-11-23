import { useState } from 'react'
import {
  cookBatch,
  displayQty,
  id,
  ingredients,
  invalidate,
  meals,
  monday,
  newSlot,
  recipeMeals,
  suggestMenu,
  plus,
  type Meal,
  type Recipe,
  type Slot,
} from './domain'
import { Icon, fd, pretty } from './ui'
import type { Controls } from './types'
import { db } from './backend'
export async function shopApi(action: string, data: Record<string, unknown>) {
  const { data: result, error } = await db.functions.invoke(
    'household-catalog',
    { body: { action, ...data } },
  )
  if (error || result?.error)
    throw Error(
      result?.error || 'Магазин временно не отвечает. Попробуйте позже.',
    )
  return result
}
function RecipeEditor({ c, recipe }: { c: Controls; recipe?: Recipe }) {
  const [err, fail] = useState('')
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
            items: ingredients(fd(f, 'items')),
            steps: fd(f, 'steps'),
            source: recipe?.source,
            meals: f.getAll('meals').map(String) as Meal[],
          }
          if (!r.items.length) throw Error('Добавьте хотя бы один ингредиент.')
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
          required
          rows={4}
          placeholder={'Рис 300 г\nЯйца 2 шт'}
          defaultValue={recipe?.items
            .map((i) => i.name + ' ' + i.qty + ' ' + i.unit)
            .join('\n')}
        />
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
      <label>
        Как готовить
        <textarea name="steps" rows={3} defaultValue={recipe?.steps} />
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
}: {
  c: Controls
  date: string
  known?: Recipe
  existing?: Slot
}) {
  const h = c.v.doc,
    [source, setSource] = useState('new'),
    [err, fail] = useState('')
  const batches = h.slots.filter(
    (s) => s.mode === 'Готовить' && s.id !== existing?.id,
  )
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const day = fd(f, 'date'),
          meal = fd(f, 'meal') as Meal,
          portions = Number(f.get('servings'))
        let slot: Slot
        if (source === 'new') {
          const r = h.recipes.find((r) => r.id === fd(f, 'recipe'))
          if (!r) {
            fail('Сначала добавьте рецепт в библиотеку.')
            return
          }
          slot = newSlot(day, meal, r, portions, fd(f, 'cook'))
          slot.yield = Number(f.get('yield'))
          if (slot.yield < portions) {
            fail('Порций для готовки должно хватать на этот приём пищи.')
            return
          }
        } else {
          const batch = batches.find((s) => s.batch === fd(f, 'batch'))
          if (!batch || batch.date > day) {
            fail('Выберите партию, приготовленную к этому дню.')
            return
          }
          const used = h.slots
            .filter((s) => s.batch === batch.batch && s.id !== existing?.id)
            .reduce((sum, s) => sum + s.servings, 0)
          if (used + portions > batch.yield) {
            fail(
              'В этой партии осталось ' +
                Math.max(0, batch.yield - used) +
                ' порц.',
            )
            return
          }
          slot = {
            ...batch,
            id: id(),
            date: day,
            meal,
            servings: portions,
            mode: source === 'frozen' ? 'Из морозилки' : 'Разогреть',
            cook: fd(f, 'cook'),
          }
        }
        if (
          existing?.mode === 'Готовить' &&
          h.slots.some(
            (s) => s.batch === existing.batch && s.id !== existing.id,
          )
        ) {
          fail('Сначала перенесите связанные приёмы пищи на другую партию.')
          return
        }
        if (
          await c.save((d) => {
            if (existing) {
              d.slots = d.slots.filter((s) => s.id !== existing.id)
              invalidate(d, existing.date)
            }
            d.slots.push(slot)
            invalidate(d, day)
          })
        )
          c.close()
      }}
    >
      <div className="fields">
        <label>
          День
          <input
            name="date"
            type="date"
            required
            defaultValue={existing?.date || date}
          />
        </label>
        <label>
          Приём пищи
          <select name="meal" defaultValue={existing?.meal || 'Ужин'}>
            {meals.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Что сделать
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="new">Приготовить</option>
          <option value="left">Разогреть порции</option>
          <option value="frozen">Достать из морозилки</option>
        </select>
      </label>
      {source === 'new' ? (
        <label>
          Рецепт
          <select
            name="recipe"
            required
            defaultValue={known?.id || existing?.recipe.id}
          >
            {h.recipes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label>
          Готовая партия
          <select name="batch" required>
            {batches.map((s) => (
              <option value={s.batch} key={s.id}>
                {s.recipe.title} · {pretty(s.date)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="fields">
        <label>
          Съедим порций
          <input
            name="servings"
            type="number"
            min="1"
            max="100"
            required
            defaultValue={existing?.servings || 2}
          />
        </label>
        {source === 'new' && (
          <label>
            Приготовим всего
            <input
              name="yield"
              min="1"
              max="100"
              type="number"
              required
              defaultValue={existing?.yield || known?.servings || 2}
            />
          </label>
        )}
      </div>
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
      {err && <p role="alert">{err}</p>}
      <button className="primary">Сохранить в меню</button>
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
  const owner = c.v.members.find((m) => m.id === slot?.cook)?.name
  return (
    <>
      <p className="byline">
        {slot
          ? slot.meal + ' · ' + owner + ' · ' + slot.mode
          : r.servings + ' порц.'}
      </p>
      <h3>Ингредиенты</h3>
      <ul className="ingredient">
        {r.items.map((i, n) => (
          <li key={n}>
            <span>{i.name}</span>
            <strong>
              {displayQty(i.qty * (slot ? slot.yield / r.servings : 1))}{' '}
              {i.unit}
            </strong>
          </li>
        ))}
      </ul>
      <h3>Как готовить</h3>
      <p className="prose">{r.steps || 'Шаги пока не добавлены.'}</p>
      {r.source && (
        <a href={r.source} target="_blank" rel="noreferrer">
          Открыть оригинал рецепта
        </a>
      )}
      <div className="stack">
        {slot ? (
          <>
            {slot.mode === 'Готовить' && !slot.cooked && (
              <button
                className="primary"
                onClick={async () => {
                  if (
                    await c.save((h) =>
                      cookBatch(
                        h,
                        slot,
                        c.v.me,
                        c.day,
                        c.v.members.find((m) => m.id !== c.v.me)?.id || '',
                      ),
                    )
                  )
                    c.close()
                }}
              >
                Приготовили
              </button>
            )}
            <button
              onClick={() =>
                c.show(
                  'Заменить в меню',
                  <SlotEditor c={c} date={date} existing={slot} />,
                )
              }
            >
              Заменить в меню
            </button>
            <button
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
                    h.slots = h.slots.filter((s) => s.id !== slot.id)
                    invalidate(h, date)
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
              onClick={() =>
                c.show('Изменить рецепт', <RecipeEditor c={c} recipe={r} />)
              }
            >
              Изменить рецепт
            </button>
            <button
              onClick={async () => {
                if (
                  await c.save((h) => {
                    h.recipes = h.recipes.filter((x) => x.id !== r.id)
                  })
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
            const r = await shopApi('recipes', { q })
            setResults(r.items)
            setMsg(r.items.length ? '' : 'Ничего не найдено.')
          } catch (e) {
            setMsg((e as Error).message)
          }
        }}
      >
        <label>
          Поиск во ВкусВилле
          <input name="q" required placeholder="Гречка, индейка, завтрак…" />
        </label>
        <button>Искать</button>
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
                const items = (x.ingredients || [])
                  .map((i: any) => {
                    try {
                      return ingredients(i.name + ' ' + i.quantity)[0]
                    } catch {
                      return null
                    }
                  })
                  .filter(Boolean)
                const steps = (x.steps || []).map((i: any) => i.text).join('\n')
                const unresolved = (x.ingredients || []).filter((i: any) => {
                  try {
                    ingredients(i.name + ' ' + i.quantity)
                    return false
                  } catch {
                    return true
                  }
                })
                const note = unresolved.length
                  ? '\nУточнить количество: ' +
                    unresolved
                      .map((i: any) => i.name + ' ' + i.quantity)
                      .join(', ')
                  : ''
                c.show(
                  'Сохранить рецепт',
                  <RecipeEditor
                    c={c}
                    recipe={{
                      id: id(),
                      title: x.name,
                      servings: Number(x.portions) || 2,
                      items,
                      steps: steps + note,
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
          h.recipes.some((r) => recipeMeals(r).includes(meal)),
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
              defaultChecked={meal !== 'Перекус'}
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
          defaultValue={c.v.members.length || 2}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary">Предложить меню</button>
    </form>
  )
}
export function Food({ c }: { c: Controls }) {
  const [view, setView] = useState('Меню'),
    [week, setWeek] = useState(monday(c.day))
  const h = c.v.doc,
    slots = h.slots.filter((s) => s.date >= week && s.date < plus(week, 7))
  return (
    <>
      <div className="sectionhead">
        <h1>Еда</h1>
        <button
          className="primary compact"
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
        >
          <Icon name="plus" size={16} />
          Добавить
        </button>
      </div>
      <div className="tabs">
        {['Меню', 'Рецепты'].map((x) => (
          <button key={x} aria-pressed={view === x} onClick={() => setView(x)}>
            {x}
          </button>
        ))}
      </div>
      {view === 'Меню' ? (
        <>
          <div className="week">
            <button
              aria-label="Предыдущая неделя"
              onClick={() => setWeek(plus(week, -7))}
            >
              ‹
            </button>
            <strong>
              {pretty(week)} — {pretty(plus(week, 6))}
            </strong>
            <button
              aria-label="Следующая неделя"
              onClick={() => setWeek(plus(week, 7))}
            >
              ›
            </button>
          </div>
          <div className="actions standalone">
            <button
              disabled={plus(week, 6) < c.day}
              onClick={() =>
                c.show('Черновик на неделю', <WeekDraft c={c} week={week} />)
              }
            >
              Предложить неделю
            </button>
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
          {Array.from({ length: 7 }, (_, i) => plus(week, i)).map((date) => (
            <section className="mealday" key={date}>
              <h3>
                {pretty(date, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'short',
                })}
              </h3>
              <div className="card">
                {slots
                  .filter((s) => s.date === date)
                  .sort((a, b) => meals.indexOf(a.meal) - meals.indexOf(b.meal))
                  .map((s) => (
                    <button
                      className="menurow"
                      key={s.id}
                      onClick={() =>
                        c.show(
                          s.recipe.title,
                          <RecipeView
                            c={c}
                            r={s.recipe}
                            date={date}
                            slot={s}
                          />,
                        )
                      }
                    >
                      <span className="minilabel">{s.meal}</span>
                      <strong>{s.recipe.title}</strong>
                      <small>
                        {s.cooked ? 'Приготовлено' : s.mode} · {s.servings}{' '}
                        порц.
                      </small>
                    </button>
                  ))}
                <button
                  className="emptybtn"
                  onClick={() =>
                    c.show('Добавить в меню', <SlotEditor c={c} date={date} />)
                  }
                >
                  + Приём пищи
                </button>
              </div>
            </section>
          ))}
        </>
      ) : (
        <>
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
          <div className="card">
            {h.recipes.map((r) => (
              <button
                className="menurow"
                key={r.id}
                onClick={() =>
                  c.show(r.title, <RecipeView c={c} r={r} date={c.day} />)
                }
              >
                <Icon name="book" />
                <strong>{r.title}</strong>
                <small>{r.servings} порц.</small>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  )
}
