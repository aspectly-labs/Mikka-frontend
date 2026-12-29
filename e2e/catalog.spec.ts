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

test('tier 1 primitives support keyboard, focus restoration, live toast actions, and WCAG 2.2 AA', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  // Switch: click and Space toggle, aria-describedby wired, exact 32x20 & 26x16 track geometry
  const autoArchive = page.getByRole('switch', { name: '自动归档' })
  await expect(autoArchive).toHaveAttribute('aria-checked', 'true')
  await expect(autoArchive).toHaveAttribute('aria-describedby', /.+/)
  await expect(autoArchive).toHaveCSS('width', '32px')
  await expect(autoArchive).toHaveCSS('height', '20px')
  await autoArchive.click()
  await expect(autoArchive).toHaveAttribute('aria-checked', 'false')
  await autoArchive.focus()
  await page.keyboard.press('Space')
  await expect(autoArchive).toHaveAttribute('aria-checked', 'true')

  const compact = page.getByRole('switch', { name: '紧凑模式' })
  await expect(compact).toHaveAttribute('data-size', 'sm')
  await expect(compact).toHaveAttribute('aria-checked', 'false')
  await expect(compact).toHaveCSS('width', '26px')
  await expect(compact).toHaveCSS('height', '16px')
  const compactField = page.locator('[data-slot="switch-field"][data-align="start"]')
  await expect(compactField).toHaveCSS('align-items', 'flex-start')
  await expect(compactField).toHaveCSS('flex-direction', 'row-reverse')
  await expect(compactField).toHaveCSS('justify-content', 'flex-end')

  // Tooltip: single button element (no nested interactive), keyboard focus opens immediately with inverted KbdGroup, Escape closes
  const standaloneKbdBg = await page
    .getByRole('region', { name: '快捷键' })
    .locator('kbd[data-slot="kbd"]')
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor)
  const tooltipTrigger = page.getByRole('button', { name: '快捷操作' })
  expect(await tooltipTrigger.locator('button').count()).toBe(0)
  await tooltipTrigger.focus()
  const tooltip = page.getByRole('tooltip')
  await expect(tooltip).toBeVisible()
  const tooltipKbds = tooltip.locator('kbd[data-slot="kbd"]')
  await expect(tooltipKbds).toHaveText(['⌘', 'K'])
  const tooltipColor = await tooltip.evaluate((el) => getComputedStyle(el).color)
  const tooltipKbdStyle = await tooltipKbds.first().evaluate((el) => ({
    bg: getComputedStyle(el).backgroundColor,
    color: getComputedStyle(el).color,
  }))
  expect(tooltipKbdStyle.bg).not.toBe(standaloneKbdBg)
  expect(tooltipKbdStyle.color).toBe(tooltipColor)
  await page.keyboard.press('Escape')
  await expect(tooltip).toBeHidden()
  await expect(tooltipTrigger).toBeFocused()

  // Popover: click opens floating card, Escape closes and restores focus to trigger
  const popoverTrigger = page.getByRole('button', { name: '筛选条件' })
  await popoverTrigger.click()
  const popover = page.getByRole('dialog', { name: '环境筛选' })
  await expect(popover).toBeVisible()
  await expect(popover).toContainText('当前范围：全部线程')
  await page.keyboard.press('Escape')
  await expect(popover).toBeHidden()
  await expect(popoverTrigger).toBeFocused()

  // Toast: trigger success toast with Undo action, then error toast with semantic destructive border and close button
  await page.getByRole('button', { name: '归档线程' }).click()
  const toastRegion = page.getByRole('region', { name: '通知', exact: true })
  await expect(toastRegion).toBeVisible()
  await expect(toastRegion).toContainText('已归档线程')
  const successToastBorder = await toastRegion
    .locator('[data-slot="toast"][data-type="success"]')
    .evaluate((el) => getComputedStyle(el).borderTopColor)
  await toastRegion.getByRole('button', { name: '撤销' }).click()
  await expect(page.locator('[data-slot="toast-demo-status"]')).toHaveText('已撤销')

  await page.getByRole('button', { name: '错误提示' }).click()
  const errorToast = toastRegion.locator('[data-slot="toast"][data-type="error"]')
  await expect(errorToast).toBeVisible()
  const errorToastBorder = await errorToast.evaluate((el) => getComputedStyle(el).borderTopColor)
  const defaultBorderColor = await tooltipTrigger.evaluate((el) => getComputedStyle(el).borderTopColor)
  expect(errorToastBorder).not.toBe(defaultBorderColor)
  expect(errorToastBorder).not.toBe(successToastBorder)
  await errorToast.getByRole('button', { name: '关闭' }).click()
  await expect(errorToast).toBeHidden()

  // TreeView: keyboard navigation, expand/collapse, and single selection
  const tree = page.getByRole('tree', { name: '工作区文件' })
  const srcBranch = tree.getByRole('treeitem', { name: /src/ })
  await expect(srcBranch).toHaveAttribute('aria-expanded', 'true')
  const uiBranch = tree.getByRole('treeitem', { name: 'ui' })
  await uiBranch.focus()
  await page.keyboard.press('ArrowRight')
  await expect(uiBranch).toHaveAttribute('aria-expanded', 'true')
  const buttonFile = tree.getByRole('treeitem', { name: 'button.tsx' })
  await expect(buttonFile).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-slot="tree-selection"]')).toHaveText('src/ui/button.tsx')
  await uiBranch.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(uiBranch).toHaveAttribute('aria-expanded', 'false')

  // Meter & ProgressBar: semantic roles, aria-valuenow updates, and indeterminate state
  const meter = page.getByRole('meter', { name: '存储用量' })
  await expect(meter).toHaveAttribute('aria-valuenow', '68')
  const progressBar = page.getByRole('progressbar', { name: '构建进度' })
  await expect(progressBar).toHaveAttribute('aria-valuenow', '40')
  await page.getByRole('button', { name: '推进进度' }).click()
  await expect(progressBar).toHaveAttribute('aria-valuenow', '70')
  const indeterminate = page.getByRole('progressbar', { name: '同步中' })
  await expect(indeterminate).toHaveAttribute('data-indeterminate', '')
  await expect(indeterminate).not.toHaveAttribute('aria-valuenow', /.+/)

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(results.violations.map((v) => v.id)).toEqual([])
})
