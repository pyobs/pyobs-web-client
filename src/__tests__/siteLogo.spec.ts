import { describe, expect, it } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import SiteLogo from '../components/hub/SiteLogo.vue'
import { siteColor, siteInitials } from '../utils/siteLogo'

describe('a site without a logo', () => {
  it('has the initials of its name', () => {
    expect(['MONET North', 'IAG 50cm', 'Telescope', 'monet.example.org', 'Ä', ' - '].map(siteInitials)).toEqual(['MN', 'I5', 'TE', 'ME', 'Ä', '?'])
  })

  it('has a colour that stays the same', () => {
    expect(siteColor('Site.Example')).toBe(siteColor('site.example'))
    expect(siteColor('site.example')).toMatch(/^hsl\(\d+ 45% 35%\)$/)
  })
})

describe('SiteLogo', () => {
  it('shows the initials if the logo fails to load, and tries a new address', async () => {
    const logo = ref('https://site.example/a.png')
    const root = document.createElement('div')
    const app = createApp({ render: () => h(SiteLogo, { domain: 'site.example', name: 'MONET North', logo: logo.value }) })
    app.mount(root)
    expect(root.querySelector('img')?.src).toBe('https://site.example/a.png')
    root.querySelector('img')!.dispatchEvent(new Event('error'))
    await nextTick()
    expect(root.querySelector('img')).toBeNull()
    expect(root.textContent).toBe('MN')
    logo.value = 'https://site.example/b.png'
    await nextTick()
    await nextTick()
    expect(root.querySelector('img')?.src).toBe('https://site.example/b.png')
    app.unmount()
  })
})
