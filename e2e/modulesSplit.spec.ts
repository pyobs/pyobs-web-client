import { test, expect, type Page } from '@playwright/test'
import { SITE, start } from './siteModulesMock'

// The modules of a site next to the open one, in windows from 992 x 600 px (specs/plans/2026-12-31-tablet-layout.md). Everything is mocked.

const LANDSCAPE = { width: 1316, height: 823 }
const PORTRAIT = { width: 823, height: 1316 }
const list = (page: Page) => page.getByTestId('modules-list')
const line = (page: Page, name: string) => list(page).getByRole('button').filter({ hasText: name })
const marked = (page: Page) => list(page).locator('[aria-current]')
const process_ = (page: Page) => page.getByTestId('module-process')
const inProcess = (page: Page, name: string) => process_(page).getByRole('button', { name, exact: true })
const backButton = (page: Page) => page.getByRole('button', { name: 'Back', exact: true })
const androidBack = (page: Page) => page.evaluate('history.back()')
const at = (page: Page, path: string) => expect(page).toHaveURL(new RegExp(`${path}$`))
const LIST = `/xmpp/${SITE}`
const CAMERA = `${LIST}/process/mn1/camera`
const OVERVIEW = `/site/${SITE}`
const fits = (page: Page) => page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
}

// From the hub to the modules, not connected.
async function toList(page: Page, size: { width: number; height: number }) {
  const mock = await start(page, { path: '/hub' })
  await page.setViewportSize(size)
  await page.getByTestId(`hub-card-${SITE}`).click()
  await page.getByTestId('site-nav-xmpp').click()
  await at(page, LIST)
  await expect(line(page, 'camera')).toBeVisible()
  return mock
}

test('the list stays next to the module, and back leads to the overview', async ({ page }) => {
  await toList(page, LANDSCAPE)
  await expect(page.getByTestId('split-hint')).toHaveText('Choose a module')
  await expect(marked(page)).toHaveCount(0)
  await shot(page, 'split-none')
  for (const name of ['camera', 'telescope']) {
    await line(page, name).click()
    await at(page, `/process/mn1/${name}`)
    await expect(page.getByTestId('module-title')).toHaveText(name)
    await expect(marked(page)).toContainText(name)
    await expect(marked(page)).toHaveCount(1)
  }
  await expect(page.getByTestId('split-hint')).toHaveCount(0)
  // The list has them.
  await expect(backButton(page)).toHaveCount(1)
  await expect(page.getByLabel('Module', { exact: true })).toHaveCount(0)
  await expect(page.getByTestId('modules-card')).toHaveCount(1)
  await androidBack(page)
  await at(page, OVERVIEW)
  await androidBack(page)
  await at(page, '/hub')
})

test('"Tap again" does not survive choosing another module, and nothing is sent to the one before', async ({ page }) => {
  const { admin } = await toList(page, LANDSCAPE)
  await line(page, 'telescope').click()
  await inProcess(page, 'Restart process').click()
  await expect(inProcess(page, 'Tap again to restart the process')).toBeVisible()
  await line(page, 'camera').click()
  await expect(page.getByTestId('module-title')).toHaveText('camera')
  await inProcess(page, 'Restart process').click()
  expect(admin.actions).toEqual([])
  await line(page, 'telescope').click()
  await expect(page.getByTestId('module-title')).toHaveText('telescope')
  await expect(inProcess(page, 'Restart process')).toBeVisible()
  await line(page, 'camera').click()
  await expect(page.getByTestId('module-title')).toHaveText('camera')
  await inProcess(page, 'Stop process').click()
  await inProcess(page, 'Tap again to stop the process').click()
  await expect(process_(page)).toContainText('Done.')
  expect(admin.actions).toEqual(['camera stop'])
})

test('rotated from landscape: back leads to the list, then to the overview', async ({ page }) => {
  await toList(page, LANDSCAPE)
  await line(page, 'camera').click()
  await page.getByPlaceholder('Filter').fill('abc')
  await page.setViewportSize(PORTRAIT)
  await expect(list(page)).toHaveCount(0)
  await expect(page.getByPlaceholder('Filter')).toHaveValue('abc')
  await backButton(page).click()
  await at(page, LIST)
  await expect(line(page, 'camera')).toBeVisible()
  await expect(page.getByTestId('module-controls')).toHaveCount(0)
  await backButton(page).click()
  await at(page, OVERVIEW)
})

for (const way of ['back button', 'rail'] as const) {
  test(`rotated from portrait: the ${way} skips the list below in the history`, async ({ page }) => {
    await toList(page, PORTRAIT)
    await line(page, 'camera').click()
    await expect(list(page)).toHaveCount(0)
    await page.getByPlaceholder('Filter').fill('abc')
    await page.setViewportSize(LANDSCAPE)
    await expect(marked(page)).toContainText('camera')
    await expect(page.getByPlaceholder('Filter')).toHaveValue('abc')
    if (way === 'rail') {
      await page.getByTestId('site-nav-logs').click()
      await at(page, `/logs/${SITE}`)
      await androidBack(page)
    } else await backButton(page).click()
    await at(page, OVERVIEW)
    await androidBack(page)
    await at(page, '/hub')
  })
}

test('the rail from a module: the list without one, and another service', async ({ page }) => {
  await toList(page, LANDSCAPE)
  await line(page, 'camera').click()
  await page.getByTestId('site-nav-xmpp').click()
  await at(page, LIST)
  await expect(page.getByTestId('split-hint')).toBeVisible()
  await line(page, 'camera').click()
  await page.getByTestId('site-nav-logs').click()
  await at(page, `/logs/${SITE}`)
  await androidBack(page)
  await at(page, OVERVIEW)
})

test('a module opened directly is marked, also among the deactivated ones', async ({ page }) => {
  await start(page, { path: `${LIST}/process/mn2/_test` })
  await expect(page.getByTestId('module-process')).toBeVisible({ timeout: 15000 })
  await expect(list(page)).toHaveCount(0)
  await page.setViewportSize({ width: 992, height: 600 })
  await expect(marked(page)).toContainText('_test')
  await expect(marked(page)).toBeInViewport({ ratio: 1 })
  await backButton(page).click()
  await at(page, OVERVIEW)
})

test('the marked module stays in view when a slow host adds rows above it', async ({ page }) => {
  await start(page, { path: '/hub' })
  let release = () => {}
  const late = new Promise<void>((resolve) => (release = resolve))
  await page.route(/statuses\/.*host=mn1/, async (route) => {
    await late
    await route.fallback()
  })
  await page.setViewportSize({ width: 992, height: 600 })
  await expect(page.getByTestId(`hub-card-${SITE}`)).toBeVisible()
  // Without a reload, which would end the mocked login.
  await page.evaluate(`history.pushState({}, '', '${LIST}/process/mn2/_test'); dispatchEvent(new PopStateEvent('popstate', { state: {} }))`)
  await expect(marked(page)).toBeInViewport({ ratio: 1, timeout: 15000 })
  await expect(line(page, 'telescope')).toHaveCount(0)
  release()
  await expect(line(page, 'telescope')).toHaveCount(1)
  await expect(marked(page)).toBeInViewport({ ratio: 1 })
})

test('connected: connecting keeps the module, its menu leads back to it, and it fits', async ({ page }) => {
  await toList(page, LANDSCAPE)
  await line(page, 'camera').click()
  await expect(page.getByTestId('module-controls')).toContainText('Not connected')
  await page.getByTestId('modules-card').getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByTestId('module-controls').getByRole('button', { name: 'Expose', exact: true })).toBeVisible({ timeout: 15000 })
  await at(page, CAMERA)
  await expect(marked(page)).toContainText('camera')

  for (const [name, size] of [['tablet', LANDSCAPE], ['smallest', { width: 992, height: 700 }]] as const) {
    await page.setViewportSize(size)
    for (const module of ['camera', 'telescope']) {
      await line(page, module).click()
      await expect(page.getByTestId('module-title')).toHaveText(module)
      if ((await process_(page).getByRole('button', { name: /^Process/ }).getAttribute('aria-expanded')) === 'false') await process_(page).getByRole('button', { name: /^Process/ }).click()
      await expect(process_(page)).toContainText('Started')
      expect(await fits(page)).toBe(true)
      expect(await page.getByTestId('split-detail').locator('.screen').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
      expect(await page.getByTestId('split-list').locator('.screen').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
      await shot(page, `split-${module}-${name}`)
    }
  }

  await page.getByRole('button', { name: 'Menu' }).click()
  await page.getByTestId('modules-menu').getByRole('button', { name: 'Shell' }).click()
  await at(page, '/shell')
  await backButton(page).click()
  await at(page, '/process/mn1/telescope')
  await backButton(page).click()
  await at(page, OVERVIEW)
})
