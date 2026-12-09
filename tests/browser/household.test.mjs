import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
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
    let granted = false
    let showPreset = true
    const preset = {
      title: 'Тестовая подборка',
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
        if (name === 'bytovka_set_preset_visibility')
          showPreset = route.request().postDataJSON().enabled
        const data =
          name === 'bytovka_read'
            ? view
            : name === 'bytovka_personal'
              ? {
                  showPreset,
                  preset: granted ? preset : null,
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
      await openRecipes()
      const banner = page.getByRole('heading', { name: preset.title })
      assert.equal(await banner.count(), 0)
      granted = true
      await page.reload()
      await openRecipes()
      await banner.waitFor()
      await page.getByRole('button', { name: 'Скрыть личную подборку' }).click()
      await banner.waitFor({ state: 'hidden' })
      await page.reload()
      await openRecipes()
      await page.getByRole('button', { name: 'Настройки дома' }).click()
      const visible = page.getByLabel('Показывать личную подборку', {
        exact: false,
      })
      await visible.waitFor()
      assert.equal(await visible.isChecked(), false)
      await visible.click()
      await page.getByRole('checkbox', { name: /Показывать личную подборку/, checked: true }).waitFor()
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
