import { useState } from 'react'
import { shopApi } from './catalog'
import { displayQty, type Ingredient } from './domain'
import { offerSize, type Offer } from './purchase'

const money = (minor: number) => displayQty(minor / 100) + ' ₽'
export function packPrice(packs: number, price: number | null) {
  return price == null
    ? 'Цена уточняется'
    : packs + ' уп. × ' + money(price) + ' = ' + money(packs * price)
}
export function ProductOffer({
  offer,
  item,
  store,
  chosen,
  select,
}: {
  offer: Offer
  item: Ingredient
  store: string
  chosen: boolean
  select: () => void
}) {
  const [open, expand] = useState(false)
  const [detail, setDetail] = useState<Offer | null>(null)
  const [status, report] = useState('')
  const [loading, wait] = useState(false)
  const data = detail ?? offer
  const size = offerSize(data)
  const packs =
    size?.unit === item.unit && !data.weighted
      ? Math.ceil(item.qty / size.qty - 1e-6)
      : null
  const toggle = async () => {
    expand(!open)
    if (open || detail || loading) return
    wait(true)
    report('Загружаем характеристики…')
    try {
      const result = await shopApi('product', { store, id: offer.id })
      if (!result.item) throw Error()
      setDetail({ ...offer, ...result.item })
      report('')
    } catch {
      report(
        'Не удалось загрузить характеристики. Можно повторно открыть карточку.',
      )
    } finally {
      wait(false)
    }
  }
  return (
    <article className={'offer-card' + (chosen ? ' chosen' : '')}>
      <button className="offer-title" aria-expanded={open} onClick={toggle}>
        {data.image && <img loading="lazy" src={data.image} alt="" />}
        <span>
          <strong>{data.name}</strong>
          <small>
            {[
              data.package,
              data.price != null &&
                money(data.price) + (data.weighted ? ' за кг' : ' за упаковку'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
          {!!data.discount && (
            <small>
              Скидка {data.discount}%{' '}
              {data.regularPrice != null && (
                <del>{money(data.regularPrice)}</del>
              )}
            </small>
          )}
          {data.rating != null && (
            <small>
              ★ {displayQty(Math.round(data.rating * 10) / 10)}
              {data.ratingCount != null && ' · оценок: ' + data.ratingCount}
            </small>
          )}
        </span>
        <span aria-hidden="true">{open ? '⌃' : '⌄'}</span>
      </button>
      {open && (
        <div className="offer-details">
          {status && <small role="status">{status}</small>}
          <dl>
            {[
              ['Производитель', data.brand],
              ['Категория', data.category],
              ['Описание', data.description],
              ['Состав', data.composition],
              ['Пищевая ценность', data.nutrition],
              ['Штрихкод', data.ean],
            ].map(
              ([label, value]) =>
                typeof value === 'string' &&
                value.trim() && (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ),
            )}
          </dl>
          {data.url && (
            <a href={data.url} target="_blank" rel="noreferrer">
              Открыть в Ленте
            </a>
          )}
        </div>
      )}
      <div className="offer-foot">
        {packs != null && <small>{packPrice(packs, data.price)}</small>}
        <button type="button" aria-pressed={chosen} onClick={select}>
          {chosen ? 'Выбран' : 'Выбрать товар'}
        </button>
      </div>
    </article>
  )
}
