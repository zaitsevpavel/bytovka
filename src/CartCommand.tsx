import { useRef, useState } from 'react'
import { displayQty, key, type Ingredient, type Product } from './domain'
import {
  allocateProducts,
  orderQuantity,
  offerSize,
  type Offer,
} from './purchase'
import { shopApi } from './catalog'
import type { Controls } from './types'

type Candidate = Offer
type Proposal = {
  item: Ingredient
  revision: number
  signature: string
  query?: string
  choices: Candidate[]
}

export function CartCommand({
  c,
  items,
  signature,
  onPick,
}: {
  c: Controls
  items: Ingredient[]
  signature: string
  onPick: (item: Ingredient, query: string) => void
}) {
  const [command, setCommand] = useState('')
  const [pending, setPending] = useState(false)
  const [proposal, propose] = useState<Proposal | null>(null)
  const [message, report] = useState('')
  const epoch = useRef(0)
  if (!items.length) return null
  const draft = async () => {
    const request = ++epoch.current
    const phrase = command
      .trim()
      .replace(/\s+и\s+оформи(?:ть)?(?:\s+заказ)?[.!]?$/iu, '')
    const replace = phrase.match(/^замен(?:и|ить)\s+(.+?)\s+на\s+(.+)$/iu)
    const remove = phrase.match(/^(?:убери|убрать|исключи)\s+(.+)$/iu)
    const name = (replace?.[1] || remove?.[1] || '')
      .trim()
      .toLocaleLowerCase('ru')
    const matches = name
      ? items.filter((i) => i.name.toLocaleLowerCase('ru').includes(name))
      : []
    propose(null)
    if (matches.length !== 1) {
      report(
        matches.length > 1
          ? 'Уточните название позиции.'
          : 'Укажите позицию из списка, например «убери рис» или «замени рис на бурый рис».',
      )
      return
    }
    const item = matches[0]
    const base = { item, revision: c.v.revision, signature, choices: [] }
    if (remove) {
      propose(base)
      report('')
      return
    }
    if (c.demo || !c.v.doc.store) {
      report('Для поиска замены выберите магазин в подборе товара.')
      return
    }
    setPending(true)
    try {
      const term = replace![2].trim()
      const bareProperty =
        /^(?:самые?\s+)?(?:спелые|мягкие|твёрдые|незрелые|зелёные|свежие)$/iu.test(
          term,
        )
      let query = bareProperty ? item.name + ' ' + term : term
      let result = await shopApi('products', { store: c.v.doc.store, q: query })
      if (!result.items?.length) {
        query = item.name
        result = await shopApi('products', { store: c.v.doc.store, q: query })
      }
      if (request !== epoch.current) return
      const choices = (result.items as Candidate[])
        .filter((x) => x.available !== false)
        .slice(0, 5)
      propose({ ...base, query, choices })
      report(
        choices.length
          ? 'Проверьте описание. Если магазин не указал нужное свойство, его придётся уточнить.'
          : 'Подходящих упаковок не найдено. Весовой товар можно выбрать в подборе позиции.',
      )
    } catch {
      if (request === epoch.current)
        report('Магазин не ответил. Список покупок сохранён.')
    } finally {
      if (request === epoch.current) setPending(false)
    }
  }
  const stale =
    proposal &&
    (proposal.revision !== c.v.revision || proposal.signature !== signature)
  const asProduct = (x: Candidate): Product => {
    const size = offerSize(x)
    return {
      id: x.id,
      name: x.name,
      price: x.price,
      packs: 1,
      store: c.v.doc.store!,
      query: proposal?.query,
      alternatives: proposal
        ? c.v.doc.products?.[key(proposal.item)]?.alternatives
        : undefined,
      packSize: size?.unit === proposal?.item.unit ? size : undefined,
    }
  }
  const apply = async (choice?: Product) => {
    if (!proposal || stale) return
    const saved = await c.save((h) => {
      if (choice) (h.products ??= {})[key(proposal.item)] = choice
      else if (!h.hidden.includes(key(proposal.item)))
        h.hidden.push(key(proposal.item))
      h.cartConfirmed = ''
      h.cartTransferred = ''
    })
    if (saved) {
      propose(null)
      setCommand('')
      report('Список обновлён. Корзину можно собрать в Ленте.')
    }
  }
  return (
    <section className="card store">
      <h3>Изменить корзину</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void draft()
        }}
      >
        <label>
          Команда
          <input
            value={command}
            onChange={(e) => {
              ++epoch.current
              setPending(false)
              setCommand(e.target.value)
              propose(null)
              report('')
            }}
            required
            placeholder="Замени рис на бурый рис"
            maxLength={150}
          />
        </label>
        <button disabled={pending}>
          {pending ? 'Ищем…' : 'Показать изменения'}
        </button>
      </form>
      {message && <p role="status">{message}</p>}
      {stale ? (
        <p>Список изменился. Повторите команду для текущей корзины.</p>
      ) : (
        proposal &&
        (proposal.query ? (
          proposal.choices.map((x) => {
            const product = asProduct(x),
              count = orderQuantity(product, proposal.item)
            if (x.weighted || !product.packSize)
              return (
                <button
                  key={x.id}
                  onClick={() => onPick(proposal.item, x.name)}
                >
                  {x.name} · уточнить количество
                </button>
              )
            const total = (lines: ReturnType<typeof allocateProducts>) =>
              lines.length === items.length &&
              lines.every((l) => l.product.price != null)
                ? lines.reduce((s, l) => s + l.packs * l.product.price!, 0)
                : null
            const before = total(allocateProducts(c.v.doc, items))
            const after = total(
              allocateProducts(
                {
                  ...c.v.doc,
                  products: {
                    ...c.v.doc.products,
                    [key(proposal.item)]: product,
                  },
                },
                items,
              ),
            )
            const delta =
              before == null || after == null ? null : after - before
            return (
              <button key={x.id} onClick={() => void apply(product)}>
                {x.name} · {count} уп.{' '}
                {x.price === null
                  ? '· цена уточняется'
                  : '· ' + displayQty((x.price * count) / 100) + ' ₽'}
                {delta !== null &&
                  ' · разница ' +
                    (delta > 0 ? '+' : '') +
                    displayQty(delta / 100) +
                    ' ₽'}
              </button>
            )
          })
        ) : (
          <button onClick={() => void apply()}>
            Убрать «{proposal.item.name}» из закупки
          </button>
        ))
      )}
    </section>
  )
}
