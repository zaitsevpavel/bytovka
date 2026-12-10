import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium, webkit } from 'playwright'
import { initial, newSlot } from '../../src/domain.ts'

let browser
before(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    ...(process.env.CHROME_PATH && { executablePath: process.env.CHROME_PATH }),
  })
})
after(() => browser?.close())

for (const [width, height] of [
  [320, 740],
  [390, 844],
  [1280, 900],
]) {
  test(`Responsive menus, replacements and collection settings at ${width}px`, async () => {
    const page = await browser.newPage({
      viewport: { width, height },
      serviceWorkers: 'block',
    })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const doc = initial('UTC')
    const view = {
      home: 'test-home',
      me: 'member',
      members: [{ id: 'member', name: 'Участник' }],
      doc,
      revision: 0,
    }
    doc.excludedRecipes = [doc.recipes[0].id]
    const root = newSlot('2026-12-07', 'Обед', doc.recipes[1], 1, 'member')
    root.recipe.title = 'Макароны с говяжьим фаршем и помидорами'
    root.yield = 2
    doc.slots.push(root, {
      ...root,
      id: 'future',
      mode: 'Разогреть',
      date: '2026-12-10',
    })
    await page.clock.setFixedTime(new Date('2026-12-10T12:00:00Z'))
    const preset = {
      title: 'Авторская подборка',
      recipes: Array.from({ length: 15 }, (_, n) => ({
        ...doc.recipes[0],
        id: 'offered-' + n,
        title: 'Авторский рецепт ' + (n + 1),
      })),
    }
    const session = {
      access_token: 'test-access',
      refresh_token: 'test-refresh',
      expires_at: Math.floor(Date.parse('2026-12-10T18:00:00Z') / 1000),
      user: { id: 'test-user' },
    }
    await page.addInitScript(
      (s) => localStorage.setItem('bytovka-auth-v1', JSON.stringify(s)),
      session,
    )
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.hostname.endsWith('.supabase.co')) {
        const name = url.pathname.split('/').pop()
        if (
          name === 'household-catalog' &&
          route.request().postDataJSON().action === 'recipes'
        )
          return route.fulfill({
            json: {
              items: [
                {
                  id: 'fish',
                  name: 'Рыба с рисом',
                  url: 'https://vkusvill.ru/media/recipes/fish.html',
                  image: 'https://vkusvill.ru/upload/fish.webp',
                  description: 'Запечённая рыба с лимоном.',
                  portions: 2,
                  steps: [{ text: 'Запеките рыбу.' }],
                  ingredients: [{ name: 'Рыба', quantity: '300 г' }],
                },
              ],
            },
          })
        if (name === 'bytovka_save') {
          view.doc = route.request().postDataJSON().updated
          view.revision++
        }
        const data =
          name === 'bytovka_read' || name === 'bytovka_save'
            ? view
            : name === 'bytovka_personal'
              ? {
                  showPreset: false,
                  preset,
                  lactoseFree: false,
                  bankOwner: false,
                }
              : null
        await route.fulfill({
          json: data,
          headers: { 'access-control-allow-origin': '*' },
        })
        return
      }
      if (url.hostname !== 'home.invalid') return route.abort()
      const file = path.resolve(
        'dist',
        '.' + (url.pathname === '/' ? '/index.html' : url.pathname),
      )
      assert.ok(file.startsWith(path.resolve('dist') + '/'))
      const type = {
        '.js': 'application/javascript',
        '.css': 'text/css',
        '.html': 'text/html',
      }
      await route.fulfill({
        body: await readFile(file),
        contentType: type[path.extname(file)] || 'application/octet-stream',
      })
    })
    try {
      await page.goto('https://home.invalid')
      const nav = page.getByRole('navigation')
      await nav.waitFor()
      assert.deepEqual(await nav.getByRole('button').allTextContents(), [
        'Сегодня',
        'Еда',
        'Покупки',
        'Дела',
      ])
      const openRecipes = async () => {
        await nav.getByRole('button', { name: 'Еда' }).click()
        await page.getByRole('button', { name: 'Рецепты', exact: true }).click()
      }
      await nav.getByRole('button', { name: 'Еда' }).click()
      await page.getByRole('button', { name: 'Пожелания по блюдам' }).click()
      const egg = page.getByRole('checkbox', { name: /Яичница с зеленью/ })
      assert.equal(await egg.isChecked(), false)
      await egg.check()
      await page.getByRole('button', { name: 'Сохранить выбор' }).click()
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await page.getByRole('button', { name: 'Пожелания по блюдам' }).click()
      assert.equal(await egg.isChecked(), true)
      await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
      if (width === 320)
        await page.addStyleTag({ content: 'html { font-size: 135%; }' })
      const fits = async () =>
        assert.equal(
          await page.evaluate(() => {
            const elements = [
              document.documentElement,
              ...document.querySelectorAll(
                'dialog[open], dialog[open] .sheetbody',
              ),
            ]
            return elements.every((el) => el.scrollWidth <= el.clientWidth + 1)
          }),
          true,
        )
      await fits()
      for (const arrow of await page.locator('.week button').all()) {
        const box = await arrow.boundingBox()
        assert.ok(box && box.width === box.height && box.width >= 44)
      }
      const meals = page.locator('.meal-row')
      assert.equal(
        await page.getByRole('heading', { name: /8 дек/ }).count(),
        0,
      )
      await meals
        .filter({ hasText: 'Готовка за 7 декабря не подтверждена' })
        .waitFor()
      await meals.filter({ hasText: 'Готовка не подтверждена' }).click()
      const editComposition = page.getByRole('button', {
        name: 'Изменить состав на этот день',
      })
      const closeBox = await page
        .getByRole('button', { name: 'Закрыть', exact: true })
        .boundingBox()
      assert.equal(closeBox.width, closeBox.height)
      await editComposition.click()
      await page.getByRole('checkbox').first().uncheck()
      await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
      await editComposition.click()
      assert.equal(await page.getByRole('checkbox').first().isChecked(), true)
      await page.getByRole('checkbox').first().uncheck()
      await page.getByRole('button', { name: 'Сохранить состав' }).click()
      await editComposition.click()
      assert.equal(await page.getByRole('checkbox').first().isChecked(), false)
      await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
      await page.getByRole('button', { name: 'Заменить', exact: true }).click()
      await fits()
      const alternatives = page.getByRole('radio')
      assert.equal(
        await alternatives.first().getAttribute('value'),
        'buckwheat',
      )
      await alternatives.first().check()
      await page
        .getByRole('button', {
          name: 'Изменить дату, порции или способ приготовления',
        })
        .click()
      await page.keyboard.press('Escape')
      assert.equal(await alternatives.first().isChecked(), true)
      await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
      await editComposition.waitFor()
      await page.getByRole('button', { name: 'Заменить', exact: true }).click()
      await alternatives.first().check()
      await page
        .locator('.recipe-preview')
        .getByText(/Гречка, Грибы/)
        .waitFor()
      await page.getByText('10 декабря · Обед', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Сохранить замену' }).click()
      await page.getByRole('dialog', { name: 'Гречка с грибами' }).waitFor()
      await page
        .getByRole('button', { name: 'Приготовили', exact: true })
        .click()
      await page.getByRole('button', { name: 'Не готовили' }).click()
      await page
        .getByRole('button', { name: 'Приготовили', exact: true })
        .click()
      await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      assert.equal(await page.locator('.batch-warning').count(), 0)
      await openRecipes()
      if (width === 390) {
        await page
          .getByRole('button', { name: 'Найти рецепт во ВкусВилле' })
          .click()
        await page.getByLabel('Поиск во ВкусВилле').fill('рыба')
        await page.getByRole('button', { name: 'Искать', exact: true }).click()
        await page.getByRole('button', { name: 'В библиотеку' }).click()
        await page.getByRole('button', { name: 'Сохранить рецепт' }).click()
        await page.getByRole('button', { name: /Рыба с рисом/ }).click()
        await page
          .getByText('Запечённая рыба с лимоном.', { exact: true })
          .waitFor()
        assert.equal(
          await page.locator('.recipe-photo').getAttribute('src'),
          'https://vkusvill.ru/upload/fish.webp',
        )
        await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
      }
      const settings = page.getByRole('button', { name: 'Настройки дома' })
      const banner = page.getByRole('heading', { name: preset.title })
      assert.equal(await banner.count(), 0)
      await settings.click()
      await page.getByRole('button', { name: 'Подключить подборку' }).click()
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await page
        .getByRole('button', { name: /Авторский рецепт 1 ·? ?[0-9]+ порц/ })
        .first()
        .click()
      await page.getByRole('button', { name: 'Изменить рецепт' }).click()
      await page.getByLabel('Название').fill('Изменённый рецепт')
      await page.getByRole('button', { name: 'Сохранить рецепт' }).click()
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await settings.click()
      await page.getByRole('button', { name: 'Убрать…', exact: true }).click()
      await page.getByRole('button', { name: 'Выбрать всё' }).click()
      assert.equal(
        await page.getByRole('checkbox', { checked: true }).count(),
        15,
      )
      await page.getByRole('button', { name: 'Снять выбор' }).click()
      assert.equal(
        await page.getByRole('checkbox', { checked: true }).count(),
        0,
      )
      await page.getByRole('button', { name: 'Выбрать всё' }).click()
      await page.getByRole('button', { name: 'Убрать выбранные (15)' }).click()
      await page
        .getByRole('dialog')
        .getByText('Изменённый рецепт', { exact: true })
        .waitFor()
      await fits()
      await page.getByRole('button', { name: 'Сохранить изменённые' }).click()
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      assert.equal(
        view.doc.recipes.filter((r) => r.id.startsWith('offered-')).length,
        1,
      )
      await settings.click()
      await page.getByRole('button', { name: 'Убрать…', exact: true }).click()
      await page.getByRole('button', { name: 'Выбрать всё' }).click()
      await page.getByRole('button', { name: 'Убрать выбранные (1)' }).click()
      await page
        .getByRole('button', { name: 'Убрать вместе с правками' })
        .click()
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      assert.equal(
        view.doc.recipes.filter((r) => r.id.startsWith('offered-')).length,
        0,
      )
      assert.equal(await banner.count(), 0)
      for (const screen of ['Покупки', 'Дела', 'Сегодня']) {
        await nav.getByRole('button', { name: screen, exact: true }).click()
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
      }
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
}

test('iPhone WebKit keeps date, meal and replacement controls within the viewport', async () => {
  const safari = await webkit.launch()
  try {
    const page = await safari.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    })
    page.setDefaultTimeout(10000)
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.hostname !== 'home.invalid') return route.abort()
      const file = path.resolve(
        'dist',
        '.' + (url.pathname === '/' ? '/index.html' : url.pathname),
      )
      assert.ok(file.startsWith(path.resolve('dist') + '/'))
      const types = {
        '.js': 'application/javascript',
        '.css': 'text/css',
        '.html': 'text/html',
      }
      await route.fulfill({
        body: await readFile(file),
        contentType: types[path.extname(file)] || 'application/octet-stream',
      })
    })
    await page.goto('https://home.invalid')
    await page.getByRole('button', { name: 'Посмотреть пример' }).click()
    await page
      .getByRole('navigation')
      .getByRole('button', { name: 'Еда' })
      .click()
    await page.getByRole('button', { name: 'Добавить', exact: true }).click()
    const date = await page.locator('input[name=date]').boundingBox()
    const meal = await page.locator('select[name=meal]').boundingBox()
    assert.ok(
      date &&
        meal &&
        date.y + date.height <= meal.y &&
        date.x >= 0 &&
        date.x + date.width <= 390,
    )
    assert.ok(
      await page
        .getByRole('dialog')
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    )
    await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
    await page.locator('.meal-row').first().click()
    await page.getByRole('button', { name: 'Заменить', exact: true }).click()
    await page.setViewportSize({ width: 320, height: 740 })
    await page.addStyleTag({ content: 'html {font-size: 150%}' })
    await page.getByRole('radio').first().check()
    assert.ok(
      await page
        .locator('dialog[open] .sheetbody')
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    )
    await page.getByRole('button', { name: 'Сохранить замену' }).click()
    await page.getByRole('button', { name: 'Заменить', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
  } finally {
    await safari.close()
  }
})
