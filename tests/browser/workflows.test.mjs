import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import { localHome } from './local-home.mjs'
import { newSlot } from '../../src/domain.ts'

const origin = 'https://home.invalid'
const asButton = (page, name) => page.getByRole('button', { name, exact: true })
const displayStore = {
  id: '1329',
  address: 'Москва, Уральская, 3',
  format: 'super',
}
async function device(browser, db, id, clockTime) {
  await db.query('insert into auth.users values($1)', [id])
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(7500)
  if (clockTime) await page.clock.install({ time: new Date(clockTime) })
  const now = Math.floor((clockTime ?? Date.now()) / 1000)
  const token = [
    'eyJhbGciOiJIUzI1NiJ9',
    Buffer.from(
      JSON.stringify({
        sub: id,
        exp: now + 3600,
        iat: now,
        role: 'authenticated',
      }),
    ).toString('base64url'),
    'test',
  ].join('.')
  await page.addInitScript(
    (s) => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('bytovka-auth-v1', JSON.stringify(s))
        sessionStorage.setItem('seeded', '1')
      }
      Object.defineProperty(navigator, 'geolocation', {
        value: { getCurrentPosition: (_success, fail) => fail({ code: 1 }) },
        configurable: true,
      })
    },
    {
      access_token: token,
      refresh_token: 'test-refresh',
      expires_at: now + 3600,
      token_type: 'bearer',
      user: { id },
    },
  )
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'home.invalid') {
      const file = path.resolve(
        'dist',
        '.' + (url.pathname === '/' ? '/index.html' : url.pathname),
      )
      assert.ok(file.startsWith(path.resolve('dist') + '/'))
      return route.fulfill({
        body: await readFile(file),
        contentType:
          {
            '.js': 'application/javascript',
            '.css': 'text/css',
            '.html': 'text/html',
          }[path.extname(file)] || 'application/octet-stream',
      })
    }
    if (!url.hostname.endsWith('.supabase.co')) return route.abort()
    if (url.pathname.endsWith('/household-budget'))
      return route.fulfill({ json: { owner: false, shared: false } })
    if (url.pathname === '/auth/v1/logout')
      return route.fulfill({ status: 204 })
    const data = route.request().postDataJSON() || {}
    if (url.pathname.endsWith('/household-catalog')) {
      const result =
        data.action === 'nearest'
          ? {
              stores: [
                { ...displayStore, distance: 444 },
                {
                  ...displayStore,
                  id: '200',
                  address: 'Москва, Парковая, 1',
                  distance: 2100,
                },
              ],
              addressUsed: 'Москва, Уральская улица',
            }
          : { items: [] }
      return route.fulfill({ json: result })
    }
    const name = url.pathname.split('/').pop()
    assert.match(name, /^bytovka_[a-z_]+$/)
    try {
      const keys = Object.keys(data)
      for (const key of keys) assert.match(key, /^[a-z_]+$/)
      const value = await db.transaction(async (tx) => {
        await tx.exec('set local role authenticated')
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
          id,
        ])
        const args = keys.map((k, i) => k + ' => $' + (i + 1)).join(',')
        const result = await tx.query(
          'select public.' + name + '(' + args + ') as value',
          keys.map((k) =>
            typeof data[k] === 'object' ? JSON.stringify(data[k]) : data[k],
          ),
        )
        return result.rows[0].value
      })
      return route.fulfill({
        body: JSON.stringify(value),
        contentType: 'application/json',
      })
    } catch (error) {
      return route.fulfill({
        status: 400,
        json: { message: String(error.message) },
      })
    }
  })
  await page.goto(origin)
  return page
}
async function enter(page, name, code) {
  await asButton(page, 'Войти или создать дом по коду').click()
  await page.getByLabel('Ваше имя').fill(name)
  await page
    .getByLabel('Код нового дома, приглашение или код восстановления')
    .fill(code)
  await asButton(page, 'Войти').click()
  const dialog = page.getByRole('dialog', { name: 'Код восстановления' })
  const recovery = await dialog.locator('code').innerText()
  await asButton(dialog, 'Закрыть').click()
  return recovery
}
async function settings(page) {
  await asButton(page, 'Настройки дома').click()
}

test('Two devices recover the same profile, select a store, export and restore stock, and verify recovery before logout', async () => {
  const db = await localHome()
  const browser = await chromium.launch({
    channel: 'chrome',
    ...(process.env.CHROME_PATH && { executablePath: process.env.CHROME_PATH }),
  })
  try {
    const code = randomUUID()
    await db.query(
      "insert into bytovka.invites(token_hash,expires_at) values(extensions.digest($1,'sha256'),now()+interval '1 day')",
      [code],
    )
    const first = await device(browser, db, randomUUID())
    const original = await enter(first, 'Участник', code)
    await asButton(first.getByRole('navigation'), 'Покупки').click()
    await asButton(first, 'Запасы').click()
    await asButton(first, 'Добавить в запасы').click()
    await first.getByLabel('Добавить в запасы').fill('Чеснок 2 шт')
    await asButton(first.getByRole('dialog'), 'Добавить').click()
    await asButton(first, 'Закончилось').click()
    await asButton(first, 'Отменить').click()
    await first.getByRole('button', { name: /Чеснок 2 шт/ }).click()
    await first.getByLabel('Количество').fill('3')
    await asButton(first.getByRole('dialog'), 'Сохранить').click()
    await settings(first)
    await first.getByText('Резервная копия дома', { exact: true }).click()
    const download = first.waitForEvent('download')
    await asButton(first, 'Скачать копию').click()
    const archive = await (await download).path()
    await asButton(first.getByRole('dialog'), 'Закрыть').click()
    await asButton(first, 'Убрать все запасы').click()
    await asButton(first, 'Да').click()
    await first.getByText('Закончившиеся (1)').click()
    await asButton(first, 'Восстановить').click()
    await first.getByRole('button', { name: /Чеснок 3 шт/ }).waitFor()

    await asButton(first, 'Список').click()
    await asButton(first, 'Добавить').click()
    await first.getByLabel('Добавить в покупки').fill('Рис 10 г')
    await asButton(first.getByRole('dialog'), 'Добавить').click()
    await asButton(first, 'Подобрать').first().click()
    await asButton(first, 'Найти рядом со мной').click()
    await first.getByText(/Доступ к геопозиции выключен/).waitFor()
    await first.getByLabel('Город', { exact: true }).fill('Москва')
    await first.getByLabel('Улица или адрес').fill('Уральская')
    await asButton(first, 'Найти по адресу').click()
    await first.getByRole('button', { name: /Супер Лента.*Уральская/ }).click()
    await asButton(first, 'Сменить').waitFor()
    await asButton(first.getByRole('dialog'), 'Закрыть').click()

    const second = await device(browser, db, randomUUID())
    const latest = await enter(second, 'Тот же участник', original)
    assert.notEqual(latest, original)
    await asButton(second.getByRole('navigation'), 'Покупки').click()
    await asButton(second, 'Подобрать').first().click()
    await asButton(second, 'Сменить').click()
    await asButton(second, 'Рядом с этим магазином').click()
    await second
      .getByRole('button', { name: /Супер Лента.*Парковая/ })
      .waitFor()
    await asButton(second.getByRole('dialog'), 'Закрыть').click()

    await settings(first)
    await asButton(first, 'Выйти на этом устройстве').click()
    await first.getByLabel('Сохранённый код восстановления').fill(original)
    await asButton(first, 'Проверить код и выйти').click()
    await first
      .getByRole('alert')
      .getByText(/Код не подходит/)
      .waitFor()
    await first.getByLabel('Сохранённый код восстановления').fill(latest)
    await asButton(first, 'Проверить код и выйти').click()
    await first.getByRole('navigation').waitFor({ state: 'hidden' })

    await asButton(second, 'Запасы').click()
    await second.getByRole('button', { name: /Чеснок 3 шт/ }).waitFor()
    await asButton(second, 'Убрать все запасы').click()
    await asButton(second, 'Да').click()
    await settings(second)
    await second.getByText('Резервная копия дома', { exact: true }).click()
    await second
      .getByLabel('Проверить копию для восстановления')
      .setInputFiles(archive)
    await asButton(second, 'Заменить данные этой копией').click()
    await second.getByRole('button', { name: /Чеснок 3 шт/ }).waitFor()
    assert.equal(
      (await db.query('select count(*)::int as n from bytovka.members')).rows[0]
        .n,
      1,
    )
  } finally {
    await browser.close()
    await db.close()
  }
})

test('Completed tasks require confirmation to reopen and only pending tasks can be removed', async () => {
  const db = await localHome(),
    browser = await chromium.launch({
      channel: 'chrome',
      ...(process.env.CHROME_PATH && {
        executablePath: process.env.CHROME_PATH,
      }),
    })
  try {
    const code = randomUUID()
    await db.query(
      "insert into bytovka.invites(token_hash,expires_at) values(extensions.digest($1,'sha256'),now()+interval '1 day')",
      [code],
    )
    const page = await device(browser, db, randomUUID())
    await enter(page, 'Участник', code)
    await asButton(page.getByRole('navigation'), 'Дела').click()
    await asButton(page, 'Добавить').click()
    await page.getByLabel('Название', { exact: true }).fill('Убрать кухню')
    await page.getByRole('combobox', { name: /^Повтор/ }).selectOption('once')
    await asButton(page, 'Сохранить').click()
    await asButton(page, 'Выполнить: Убрать кухню').click()
    await asButton(page, 'Готово').click()
    await asButton(page, 'Убрать кухню').click()
    assert.equal(await asButton(page, 'Удалить дело').count(), 0)
    await asButton(page, 'Закрыть').click()
    await asButton(page, 'Отметить невыполненным: Убрать кухню').click()
    await asButton(page, 'Отмена').click()
    await asButton(page, 'Отметить невыполненным: Убрать кухню').click()
    await asButton(page, 'Да').click()
    await asButton(page, 'Все').click()
    await asButton(page, 'Убрать кухню').click()
    await asButton(page, 'Удалить дело').click()
    await asButton(page, 'Да').click()
    await page.getByText('На этот период дел пока нет.').waitFor()
  } finally {
    await browser.close()
    await db.close()
  }
})

test('auto and manual picks, cart review, actual delivery weights and multi-photo stock review', async () => {
  const db = await localHome(),
    browser = await chromium.launch({
      channel: 'chrome',
      ...(process.env.CHROME_PATH && {
        executablePath: process.env.CHROME_PATH,
      }),
    })
  try {
    const code = randomUUID()
    await db.query(
      "insert into bytovka.invites(token_hash,expires_at) values(extensions.digest($1,'sha256'),now()+interval '1 day')",
      [code],
    )
    const page = await device(browser, db, randomUUID())
    await enter(page, 'Покупатель', code)
    const b = (name) => asButton(page, name)
    const offers = ['Сахар', 'Гречка'].flatMap((name, i) =>
      [1, 2].map((n) => ({
        id: String(i * 10 + n),
        name: name + ' Марка ' + n + ', 500 г',
        package: '500г',
        price: n === 1 ? 9500 : 11500,
        stock: 15,
        weighted: false,
        rating: 4.9,
        ratingCount: 200,
        brand: 'Марка ' + n,
        url: 'https://lenta.com/product/' + (i * 10 + n) + '/',
        image: 'https://cdn.api.lenta.com/item.png',
      })),
    )
    let cartItems, imageCount
    await page.route('**/functions/v1/household-catalog', async (route) => {
      const data = route.request().postDataJSON()
      if (data.action === 'nearest')
        return route.fulfill({ json: { stores: [displayStore] } })
      if (data.action === 'products')
        return route.fulfill({
          json: {
            items: offers.filter((o) => o.name.startsWith(data.q)).reverse(),
          },
        })
      if (data.action === 'product')
        return route.fulfill({
          json: { item: offers.find((o) => o.id === data.id) },
        })
      if (data.action === 'cart') {
        cartItems = data.items
        return route.fulfill({ json: { url: 'https://lenta.com/cart/test/' } })
      }
      throw Error(data.action)
    })
    const photoQuota = {
      limit: 100,
      remaining: 100,
      resetAt: new Date(
        Date.UTC(
          new Date().getUTCFullYear(),
          new Date().getUTCMonth(),
          new Date().getUTCDate() + 1,
        ),
      ).toISOString(),
    }
    await page.route(
      '**/functions/v1/household-food-assistant',
      async (route) => {
        const data = route.request().postDataJSON()
        if (data.action === 'status')
          return route.fulfill({ json: { enabled: true, quota: photoQuota } })
        imageCount = data.images.length
        assert.ok(
          data.images.every((x) => x.startsWith('data:image/jpeg;base64,')),
        )
        photoQuota.remaining--
        return route.fulfill({
          json: { names: ['Яблоко', 'Лук'], quota: photoQuota },
        })
      },
    )
    await settings(page)
    assert.equal(
      await page.locator('.access-guide').evaluate((x) => x.open),
      false,
    )
    await page.getByLabel(/После готовки добавлять/).check()
    await b('Закрыть').click()
    await settings(page)
    assert.equal(
      await page.getByLabel(/После готовки добавлять/).isChecked(),
      true,
    )
    await b('Закрыть').click()
    await asButton(page.getByRole('navigation'), 'Покупки').click()
    await b('Добавить').click()
    await page.getByLabel('Добавить в покупки').fill('Сахар 1 кг\nГречка 1 кг')
    await asButton(page.getByRole('dialog'), 'Добавить').click()
    await b('Подобрать всё').click()
    await page.getByLabel('Город', { exact: true }).fill('Москва')
    await page.getByLabel('Улица или адрес').fill('Уральская')
    await b('Найти по адресу').click()
    await page.getByRole('button', { name: /Супер Лента.*Уральская/ }).click()
    const sugar = page.locator('.bulk-row').filter({ hasText: 'Сахар' })
    await sugar.getByText('Сахар Марка 1, 500 г').waitFor()
    await asButton(sugar, 'Изменить выбор').click()
    const cards = page.locator('.offer-card:not(.bulk-row)')
    assert.match(await cards.first().innerText(), /Сахар Марка 1/)
    const other = cards.nth(1)
    await other.locator('.offer-title').click()
    await other.getByText('Производитель', { exact: true }).waitFor()
    assert.equal(
      await other.getByRole('link').getAttribute('href'),
      'https://lenta.com/product/2/',
    )
    await other.locator('.offer-title').click()
    await other.getByRole('link').waitFor({ state: 'hidden' })
    await asButton(other, 'Выбрать товар').click()
    await b('Запомнить выбор').click()
    await sugar.getByText('Выбрано вручную').waitFor()
    await b('Сбросить автоподбор').click()
    await page.getByText(/Сахар Марка 2, 500 г/).waitFor()
    assert.equal(await page.getByText(/Гречка Марка/).count(), 0)
    await b('Подобрать всё').click()
    await b('Утвердить подбор').click()
    const link = page.getByRole('link', { name: 'Открыть корзину в Ленте' })
    await link.waitFor()
    assert.deepEqual(cartItems, [
      { id: '2', quantity: 2 },
      { id: '11', quantity: 2 },
    ])
    await b('Сбросить автоподбор').click()
    await link.waitFor({ state: 'hidden' })
    await page.getByText(/Сахар Марка 2, 500 г/).waitFor()
    assert.equal(await page.getByText(/Гречка Марка/).count(), 0)
    await b('Подобрать всё').click()
    await b('Утвердить подбор').click()
    const notification = page
      .locator('.toast')
      .filter({ hasText: 'Ссылка готова' })
    await notification.waitFor()
    assert.equal(
      await notification.evaluate((el) => getComputedStyle(el).pointerEvents),
      'none',
    )
    await page
      .context()
      .route('https://lenta.com/cart/test/', (route) =>
        route.fulfill({ body: 'Тестовая корзина' }),
      )
    await link.click()
    await b('Я оформил(а) заказ').click()
    await b('Запасы').click()
    const delivery = (name) =>
      page.locator('.delivery-row').filter({ hasText: name })
    await delivery('Сахар').getByLabel('Единица').selectOption('г')
    await delivery('Сахар').getByLabel('Сколько привезли').fill('500')
    await asButton(delivery('Сахар'), 'Принять в запасы').click()
    await delivery('Гречка').getByLabel('Сколько привезли').fill('3')
    await asButton(delivery('Гречка'), 'Принять в запасы').click()
    await page.getByRole('button', { name: /Сахар 500 г/ }).waitFor()
    await page.getByRole('button', { name: /Гречка 3\s?000 г/ }).waitFor()
    assert.equal(await page.locator('.delivery-row').count(), 0)
    const positions = await page
      .locator('.stock-name strong')
      .evaluateAll((nodes) =>
        nodes.map((el) => el.getBoundingClientRect().left),
      )
    assert.ok(Math.abs(positions[0] - positions[1]) < 1)
    await b('Список').click()
    await b('Купили или заказали: Сахар').click()
    await b('Запасы').click()
    await asButton(delivery('Сахар'), 'Не привезли').click()
    await page.getByRole('button', { name: /Сахар 500 г/ }).waitFor()
    await b('Распознать по фото').click()
    const input = page.locator('input[type=file]')
    const png = await page.evaluate(
      () => document.createElement('canvas').toDataURL().split(',')[1],
    )
    const file = (name) => ({
      name,
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    })
    await input.setInputFiles([file('полка1.png'), file('полка2.png')])
    await input.setInputFiles([file('полка3.png')])
    await b('Убрать фото полка2.png').click()
    await b('Отправить фото и разобрать').click()
    const apple = page.getByRole('checkbox', { name: 'Яблоко' })
    assert.equal(await apple.isChecked(), true)
    await page
      .getByText('Уточнить название или количество', { exact: true })
      .first()
      .click()
    await page.getByLabel('Название продукта').first().fill('Яблоки')
    await page.getByLabel('Остаток', { exact: true }).first().fill('4')
    await asButton(page.getByRole('dialog'), 'Добавить в запасы').click()
    await page.getByRole('button', { name: /Яблоки 4 шт/ }).waitFor()
    await page
      .getByRole('button', { name: /Лук Есть · количество не указано/ })
      .waitFor()
    assert.equal(imageCount, 2)
  } finally {
    await browser.close()
    await db.close()
  }
})

test('both assistant modes show the house quota, disable at zero, refresh at midnight and confirm unmeasured stock', async () => {
  const db = await localHome(),
    browser = await chromium.launch({
      channel: 'chrome',
      ...(process.env.CHROME_PATH && {
        executablePath: process.env.CHROME_PATH,
      }),
    })
  try {
    const code = randomUUID()
    await db.query(
      "insert into bytovka.invites(token_hash,expires_at) values(extensions.digest($1,'sha256'),now()+interval '1 day')",
      [code],
    )
    const reset = Date.parse('2026-12-11T00:00:00Z')
    const page = await device(browser, db, randomUUID(), reset - 120000)
    await enter(page, 'Повар', code)
    const b = (name) => asButton(page, name)
    let remaining = 1,
      resetAt = new Date(reset).toISOString(),
      technical = false,
      calls = 0
    await page.route(
      '**/functions/v1/household-food-assistant',
      async (route) => {
        const action = route.request().postDataJSON().action
        const quota = () => ({ remaining, limit: 100, resetAt })
        if (action === 'status')
          return route.fulfill({ json: { quota: quota(), enabled: true } })
        calls++
        if (technical)
          return route.fulfill({
            status: 502,
            json: {
              quota: quota(),
              error: 'Не удалось получить ответ от модели. Попытка возвращена.',
            },
          })
        assert.ok(remaining > 0)
        remaining--
        return route.fulfill({
          json: { quota: quota(), names: ['Картофель', 'Лук'] },
        })
      },
    )
    await b('Еда').click()
    await b('Рецепты').click()
    await b('Кухонный помощник').click()
    await page
      .getByText('Осталось 1 из 100 попыток на дом · обновится в 03:00 МСК')
      .waitFor()
    await b('Продукты на фото').click()
    const file = page.locator('input[type=file]')
    const png = await page.evaluate(
      () => document.createElement('canvas').toDataURL().split(',')[1],
    )
    await file.setInputFiles({
      name: 'полка.png',
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    })
    technical = true
    await b('Отправить фото и разобрать').click()
    await page
      .getByRole('alert')
      .filter({ hasText: 'Попытка возвращена' })
      .waitFor()
    assert.equal(await b('Отправить фото и разобрать').isEnabled(), true)
    technical = false
    await b('Отправить фото и разобрать').click()
    await page.getByText(/Осталось 0 из 100/).waitFor()
    assert.equal(await b('Отправить фото и разобрать').isDisabled(), true)
    await b('Придумать блюдо').click()
    await page.getByLabel('Из чего хотите приготовить?').fill('Суп')
    assert.equal(await b('Предложить рецепт').isDisabled(), true)
    remaining = 100
    resetAt = new Date(reset + 86400000).toISOString()
    await page.clock.fastForward(121000)
    await page.getByText(/Осталось 100 из 100/).waitFor()
    assert.equal(await b('Предложить рецепт').isEnabled(), true)
    await b('Продукты на фото').click()
    await b('Отправить фото и разобрать').click()
    await b('Добавить в запасы').click()
    await asButton(page.getByRole('navigation'), 'Покупки').click()
    await b('Запасы').click()
    for (const name of ['Картофель', 'Лук'])
      await b(name + ' Есть · количество не указано').waitFor()
    assert.equal(calls, 3)
  } finally {
    await browser.close()
    await db.close()
  }
})

test('photo review offers local ingredients, keeps independent stock and subtracts only a confirmed total', async () => {
  const db = await localHome()
  const browser = await chromium.launch({
    channel: 'chrome',
    ...(process.env.CHROME_PATH && { executablePath: process.env.CHROME_PATH }),
  })
  try {
    const code = randomUUID()
    await db.query(
      "insert into bytovka.invites(token_hash,expires_at) values(extensions.digest($1,'sha256'),now()+interval '1 day')",
      [code],
    )
    const page = await device(
      browser,
      db,
      randomUUID(),
      Date.parse('2026-12-10T12:00:00Z'),
    )
    await page.setViewportSize({ width: 320, height: 700 })
    await enter(page, 'Повар', code)
    const potato = { name: 'Молодой картофель', unit: 'г', qty: 700 }
    const recipe = {
      id: 'oven',
      title: 'Картофель в духовке',
      servings: 1,
      items: [potato],
      steps: '',
    }
    const salad = {
      id: 'salad',
      title: 'Гарнир',
      servings: 1,
      steps: '',
      items: [
        { name: 'Листья салата', unit: 'г', qty: 50 },
        { name: 'Салат из морской капусты', unit: 'г', qty: 80 },
      ],
    }
    await db.query(
      'update bytovka.homes set doc = doc || $1::jsonb, revision = revision + 1',
      [
        JSON.stringify({
          recipes: [recipe, salad],
          slots: [newSlot('2026-12-10', 'Ужин', recipe, 1, 'user')],
          approved: ['2026-12-07'],
        }),
      ],
    )
    await page.reload()
    let photoCalls = 0
    await page.route('**/functions/v1/household-food-assistant', (route) => {
      const action = route.request().postDataJSON().action
      const quota = {
        remaining: 100 - photoCalls,
        limit: 100,
        resetAt: '2026-12-11T00:00:00Z',
      }
      if (action === 'status')
        return route.fulfill({ json: { enabled: true, quota } })
      assert.equal(action, 'photo')
      photoCalls++
      return route.fulfill({
        json: {
          names: ['Картошка', 'Салат', 'Помело'],
          quota: { ...quota, remaining: 100 - photoCalls },
        },
      })
    })
    const b = (name) => asButton(page, name)
    await b('Покупки').click()
    const png = await page.evaluate(
      () => document.createElement('canvas').toDataURL().split(',')[1],
    )
    async function review() {
      await b('Запасы').click()
      await b('Распознать по фото').click()
      await page
        .locator('input[type=file]')
        .setInputFiles({
          name: 'полка.png',
          mimeType: 'image/png',
          buffer: Buffer.from(png, 'base64'),
        })
      await b('Отправить фото и разобрать').click()
      await page.getByText('Сверить остатки', { exact: true }).waitFor()
    }
    const potatoes = page.getByRole('group', { name: 'Картошка', exact: true })
    const match = potatoes.getByRole('radio', {
      name: /Молодой картофель · г.*В меню недели.*Картофель в духовке/,
    })
    const separate = potatoes.getByRole('radio', {
      name: /Оставить как отдельный продукт/,
    })
    const add = asButton(page.getByRole('dialog'), 'Добавить в запасы')
    await review()
    assert.equal(await match.isChecked(), false)
    assert.equal(await separate.isChecked(), true)
    const saladChoices = page
      .getByRole('group', { name: 'Салат', exact: true })
      .getByRole('radio')
    assert.equal(await saladChoices.count(), 3)
    assert.equal(await saladChoices.nth(0).isChecked(), false)
    assert.equal(await saladChoices.nth(1).isChecked(), false)
    assert.equal(
      await page
        .getByRole('group', { name: 'Помело' })
        .getByRole('radio')
        .count(),
      0,
    )
    await potatoes.getByText('Уточнить название или количество').click()
    await potatoes.getByLabel('Остаток', { exact: true }).fill('500')
    await potatoes.getByLabel('Единица').selectOption('г')
    await add.click()
    await b('Картошка 500 г').waitFor()
    await b('Салат Есть · количество не указано').waitFor()
    await b('Помело Есть · количество не указано').waitFor()
    await b('Список').click()
    await page.getByText('700 г · для меню', { exact: true }).waitFor()
    await review()
    await match.check()
    const amount = potatoes.getByLabel('Остаток', { exact: true })
    assert.equal(await amount.inputValue(), '')
    await amount.fill('3')
    await separate.check()
    await match.check()
    assert.equal(await amount.inputValue(), '')
    await amount.fill('500')
    await saladChoices.nth(0).check()
    const horizontalOverflow = await potatoes.evaluate(
      (el) => el.scrollWidth - el.clientWidth,
    )
    assert.ok(horizontalOverflow <= 1)
    await add.click()
    await b('Молодой картофель 500 г').waitFor()
    await b('Листья салата Есть · количество не указано (г)').waitFor()
    await b('Картошка 500 г').waitFor()
    await b('Список').click()
    await page.getByText('200 г · для меню', { exact: true }).waitFor()
    assert.equal(photoCalls, 2)
  } finally {
    await browser.close()
    await db.close()
  }
})
