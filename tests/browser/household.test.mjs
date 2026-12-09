import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium, webkit } from 'playwright'
import { initial } from '../../src/domain.ts'

let browser
before(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    ...(process.env.CHROME_PATH && { executablePath: process.env.CHROME_PATH }),
  })
})
after(() => browser?.close())

for (const [width, height] of [
  [390, 844],
  [1280, 900],
]) {
  test(`Navigation and profile-specific recipe offer at ${width}px`, async () => {
    const page = await browser.newPage({
      viewport: { width, height },
      serviceWorkers: 'block',
    })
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
    let showPreset = true
    const preset = {
      title: 'Авторская подборка',
      recipes: [{ ...doc.recipes[0], id: 'offered' }],
    }
    const session = {
      access_token: 'test-access',
      refresh_token: 'test-refresh',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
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
        if (name === 'bytovka_save') {
          view.doc = route.request().postDataJSON().updated
          view.revision++
        }
        if (name === 'bytovka_set_preset_visibility')
          showPreset = route.request().postDataJSON().enabled
        const data =
          name === 'bytovka_read' || name === 'bytovka_save'
            ? view
            : name === 'bytovka_personal'
              ? {
                  showPreset,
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
      await openRecipes()
      const banner = page.getByRole('heading', { name: preset.title })
      await banner.waitFor()
      await page
        .getByRole('button', { name: 'Скрыть авторскую подборку' })
        .click()
      await banner.waitFor({ state: 'hidden' })
      await page.reload()
      await openRecipes()
      await page.getByRole('button', { name: 'Настройки дома' }).click()
      const visible = page.getByLabel('Показывать авторскую подборку', {
        exact: false,
      })
      await visible.waitFor()
      assert.equal(await visible.isChecked(), false)
      await visible.click()
      await page
        .getByRole('checkbox', {
          name: /Показывать авторскую подборку/,
          checked: true,
        })
        .waitFor()
      await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
      await banner.waitFor()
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

test('iPhone WebKit date and meal controls fit on separate rows', async () => {
  const safari = await webkit.launch()
  try {
    const page = await safari.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    })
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
  } finally {
    await safari.close()
  }
})
