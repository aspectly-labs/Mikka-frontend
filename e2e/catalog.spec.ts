import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

for (const port of [4173, 4182]) {
  test('production preview on ' + port + ' serves component and dependency notices', async ({ request }) => {
    const origin = 'http://127.0.0.1:' + port
    const licenses = await (await request.get(origin + '/licenses.md')).text()
    expect(licenses).toContain('@ui-sdk/react')
    expect(licenses).toContain('Apache License')
    expect(await (await request.get(origin + '/LICENSE.shadcn.md')).text()).toContain(
      'Copyright (c) 2023 shadcn',
    )
    expect(await (await request.get(origin + '/LICENSE.tailwindcss.txt')).text()).toContain('Tailwind Labs')
  })
}

for (const width of [390, 1280]) {
  test('shared button, focus and theme at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    const toggle = page.getByRole('button', { name: '深色模式' })
    const disabled = page.getByRole('button', { name: '不可用' })
    await expect(disabled).toBeDisabled()
    const keys = page.getByRole('region', { name: '快捷键' })
    const chord = keys.locator('kbd[data-slot="kbd-group"]')
    await expect(chord).toHaveAttribute('dir', 'ltr')
    await expect(chord.locator('kbd[data-slot="kbd"]')).toHaveText(['Shift', 'Enter'])
    const single = keys.locator(':scope > kbd[data-slot="kbd"]')
    await expect(single).toHaveText('I')
    await expect(single).toHaveCSS('width', '20px')
    await expect(single).toHaveCSS('height', '20px')
    for (const cap of await keys.locator('kbd').all()) {
      await expect(cap).toHaveCSS('pointer-events', 'none')
      await expect(cap).toHaveJSProperty('tabIndex', -1)
    }
    await page.keyboard.press('Tab')
    await expect(toggle).toBeFocused()
    const color = () => toggle.evaluate((el) => getComputedStyle(el).backgroundColor)
    const original = await color()
    for (const dark of [false, true]) {
      await expect(toggle).toHaveAttribute('aria-pressed', String(dark))
      await expect(toggle).toBeInViewport({ ratio: 1 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
      expect(results.violations.map((v) => v.id)).toEqual([])
      await page.keyboard.press('Space')
      if (!dark) await expect.poll(color).not.toBe(original)
    }
    await expect.poll(color).toBe(original)
  })
}
