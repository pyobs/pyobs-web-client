import type { Page } from '@playwright/test'

// The connection indicator in the header, its panel, and the line on the pages of the modules that opens it.
export const indicator = (page: Page) => page.getByTestId('connection')
export const panel = (page: Page) => page.getByTestId('connection-panel')
export const hint = (page: Page) => page.getByTestId('modules-connect')
export const entry = (page: Page, name: string) => panel(page).getByRole('button', { name })

// From a page of the modules, with the first login of the site.
export async function connect(page: Page): Promise<void> {
  await hint(page).getByRole('button').click()
  await entry(page, 'Connect to ').first().click()
}

export async function disconnect(page: Page): Promise<void> {
  await indicator(page).click()
  await panel(page).getByRole('button', { name: 'Disconnect', exact: true }).click()
}
