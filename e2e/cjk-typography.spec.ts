import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { claudeRoute, createWave2FixtureState } from './fixtures'

test.use({ baseURL: process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:4182', locale: 'zh-CN' })

const CJK_FALLBACKS = [
  'PingFang SC',
  'Hiragino Sans GB',
  'HarmonyOS Sans SC',
  'Microsoft YaHei',
  'Noto Sans CJK SC',
  'Noto Sans SC',
]

const CJK_MARKDOWN_REPLY = [
  '## 跨平台中英文混排与排版规范检查',
  '',
  '使用 `@mikka/client` 的 `Idempotency-Key` 与 `X-Mikka-Api-Version: 1` 请求头保障重复提交幂等，并验证超长无空格链接 https://example.com/very/long/unbroken/cjk-typography-verification-segment-without-any-spaces-0123456789abcdef 不会撑破窄屏容器。',
  '',
  '> 混排说明：中文正文、English identifier 与 `font-size-adjust: from-font` 协同保持视觉基线与字高稳定。',
  '',
  '```ts',
  '// 中英文等宽代码注释对齐检查',
  'export const MIKKA_API_VERSION = 1',
  '```',
  '',
  '| 检查维度 | 预期排版指标 | 状态 | 详细说明 |',
  '| --- | --- | --- | --- |',
  '| 正文行高 | 1.625 (unitless) | 通过 | 中文长段落与英文字母混排留白舒适 |',
  '| 等宽字体 | var(--font-mono) | 通过 | 保留 Cascadia Code 与跨平台中文字体回退 |',
  '| 表格窄屏 | 横向滚动不挤碎表头 | 通过 | 表头短语使用 keep-all 且不引发整页横向溢出 |',
].join('\n')

async function mockTypographyWorkspace(page: Page) {
  const userId = '00000000-0000-4000-8000-000000000001'
  const personal = { id: '00000000-0000-4000-8000-000000000002', name: '个人空间', kind: 'personal' }
  const team = { id: '00000000-0000-4000-8000-000000000006', name: '工程团队', kind: 'team' }
  const bot = {
    id: '00000000-0000-4000-8000-000000000003',
    name: 'Coordinator',
    factoryName: '中文排版工厂',
    coordinator: true as const,
  }
  const env = {
    id: '00000000-0000-4000-8000-000000000090',
    name: '预发构建环境',
    repositoryKeys: ['v2/github.com/aspectly-labs/Mikka-frontend'],
  }
  const zone = { timeZone: 'Asia/Shanghai', detected: 'Asia/Shanghai', source: 'auto' }
  const fixture = createWave2FixtureState({
    userId,
    personalWorkspace: personal,
    teamWorkspace: team,
    coordinatorBot: bot,
    environment: env,
    getCurrentWorkspace: () => team,
  })

  await page.route('**/mikka/api/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (path.endsWith('/workspace/switcher')) {
      return route.fulfill({
        json: {
          currentAccountId: userId,
          workspace: team,
          accounts: [{ id: userId, email: 'owner@example.test', choices: [team, personal] }],
        },
      })
    }
    if (path.endsWith('/live/ticket')) {
      return route.fulfill({
        json: { url: 'ws://127.0.0.1:1/ws', protocol: 'test', expiresAt: Date.now() + 60000 },
      })
    }
    if (await fixture.handleRest(route, path)) return
    if (req.method() === 'POST' && path.endsWith('/rpc')) {
      const { action, args } = req.postDataJSON() as { action: string; args: unknown[] }
      const handled = fixture.handleRpc(req, action, args)
      if (handled) {
        return route.fulfill({
          headers: { 'X-Request-Id': 'req_cjk_typo' },
          json: { version: 1, ok: true, result: handled.result },
        })
      }
      const responses: Record<string, unknown> = {
        'issue-states.getIssueStates': { states: [] },
        'issues.listWorkspaceTaskPage': { workspaceId: team.id, reset: false, next: null, items: [] },
        'task-runs.listConversations': { items: [], cursor: null },
        'agents.listDevices': [],
        'agents.listAgents': [],
        'model-order.getModelOrder': {
          preferredHarness: 'codex',
          defaultEffort: 'medium',
          location: 'cloud',
          cloudReady: true,
          threadDevices: [],
          entries: [{ id: 'cloud', model: 'cloud-model', ...claudeRoute, block: null }],
          cloudModels: { cloud: 'ready' },
          candidates: [{ model: 'cloud-model', name: 'Cloud Model', ...claudeRoute }],
        },
        'preferences.reportTimeZone': zone,
        'preferences.getTimeZoneSetting': zone,
        'coordinator.syncCoordinatorChat': {
          chat: {
            botId: bot.id,
            items: [
              {
                position: 0,
                from: 'person',
                text: '请总结跨平台中英文混排、unitless 行高以及表格窄屏表现，并附带 `Idempotency-Key` 示例。',
                tools: [],
                createdAt: '2026-12-30T10:00:00Z',
              },
              {
                position: 1,
                from: 'coordinator',
                text: CJK_MARKDOWN_REPLY,
                tools: [],
                createdAt: '2026-12-30T10:00:05Z',
              },
            ],
            expectedQuestionId: null,
            working: false,
            enabled: true,
            error: null,
            sources: {},
            artifacts: {},
          },
        },
        'coordinator.getBotCommands': { commands: [] },
        'execution-settings.getBotModelMenu': {
          current: { id: 'default', name: 'Default', modelId: 'default', provider: 'custom' },
          groups: [],
        },
      }
      return route.fulfill({ json: { version: 1, ok: true, result: responses[action] ?? {} } })
    }
    return route.fulfill({ json: {} })
  })
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth)
}

test('syncs <html lang> across zh-CN/en and preserves full CJK font stacks across all chat font presets', async ({
  page,
}) => {
  await mockTypographyWorkspace(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?view=settings')

  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')

  const rootMetrics = await page.evaluate(() => {
    const rootStyle = getComputedStyle(document.documentElement)
    const bodyStyle = getComputedStyle(document.body)
    return {
      cjkSans: rootStyle.getPropertyValue('--mikka-cjk-sans').trim(),
      fontSans: rootStyle.getPropertyValue('--font-sans').trim(),
      fontMono: rootStyle.getPropertyValue('--font-mono').trim(),
      bodyFont: bodyStyle.fontFamily,
      bodyFontSize: parseFloat(bodyStyle.fontSize),
      bodyLineHeight: parseFloat(bodyStyle.lineHeight),
    }
  })

  for (const font of CJK_FALLBACKS) {
    expect(rootMetrics.cjkSans).toContain(font)
    expect(rootMetrics.bodyFont).toContain(font)
    expect(rootMetrics.fontMono).toContain(font)
  }
  expect(rootMetrics.bodyFont).toContain('Inter Variable')
  expect(rootMetrics.fontSans).toContain('Inter Variable')
  expect(rootMetrics.fontMono).toContain('Cascadia Code')
  expect(rootMetrics.bodyLineHeight / rootMetrics.bodyFontSize).toBeCloseTo(1.5, 2)

  // Verify live <html lang> sync via LanguagePicker (zh-CN -> en -> zh-CN)
  await page.getByRole('combobox', { name: '语言' }).click()
  await page.getByRole('option', { name: 'English', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')

  await page.getByRole('combobox', { name: 'Language' }).click()
  await page.getByRole('option', { name: '简体中文', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')

  // Verify ALL 4 chat font presets carry full CJK fallback chain
  await page.getByRole('button', { name: '外观设置' }).click()
  const preview = page.locator('.message').first()
  await expect(preview).toBeVisible()

  const presets: readonly [string, string, string][] = [
    ['默认', 'default', 'Inter Variable'],
    ['无衬线', 'sans', 'Helvetica Neue'],
    ['系统字体', 'system', 'system-ui'],
    ['易读字体', 'readable', 'Verdana'],
  ]
  for (const [label, attr, primaryFamily] of presets) {
    await page.getByRole('button', { name: label, exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-chat-font', attr)
    const family = await preview.evaluate((el) => getComputedStyle(el).fontFamily)
    expect(family).toContain(primaryFamily)
    for (const font of CJK_FALLBACKS) {
      expect(family).toContain(font)
    }
  }
})

test('renders CJK + mixed Latin/code/table chat prose with unitless line-heights and zero overflow on desktop and mobile', async ({
  page,
}) => {
  await mockTypographyWorkspace(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  const heading = page.getByRole('heading', { name: '跨平台中英文混排与排版规范检查' })
  await expect(heading).toBeVisible()

  const proseMetrics = await page.evaluate(() => {
    const msg = document.querySelector('.message')
    const h2 = msg?.querySelector('h2')
    const p = msg?.querySelector('p')
    const inlineCode = msg?.querySelector('[data-streamdown="inline-code"], code')
    const codeBlock = msg?.querySelector('[data-streamdown="code-block-body"], pre')
    const th = msg?.querySelector('[data-streamdown="table-header-cell"], th')
    const td = msg?.querySelector('[data-streamdown="table-cell"], td')
    if (!msg || !h2 || !p || !inlineCode || !codeBlock || !th || !td) {
      return null
    }
    const ms = getComputedStyle(msg)
    const hs = getComputedStyle(h2)
    const ps = getComputedStyle(p)
    const ics = getComputedStyle(inlineCode)
    const cbs = getComputedStyle(codeBlock)
    const ths = getComputedStyle(th)
    const tds = getComputedStyle(td)
    return {
      msgRatio: parseFloat(ms.lineHeight) / parseFloat(ms.fontSize),
      msgOverflowWrap: ms.overflowWrap,
      msgFontSizeAdjust: ms.fontSizeAdjust,
      supportsFromFont: CSS.supports('font-size-adjust', 'from-font'),
      h2Ratio: parseFloat(hs.lineHeight) / parseFloat(hs.fontSize),
      h2TextWrap: hs.textWrap,
      pTextWrap: ps.textWrap,
      inlineCodeFont: ics.fontFamily,
      codeBlockFont: cbs.fontFamily,
      thWhiteSpace: ths.whiteSpace,
      thWordBreak: ths.wordBreak,
      tdFontVariantNumeric: tds.fontVariantNumeric,
    }
  })

  expect(proseMetrics).not.toBeNull()
  if (!proseMetrics) return

  expect(proseMetrics.msgRatio).toBeGreaterThanOrEqual(1.6)
  expect(proseMetrics.msgRatio).toBeLessThanOrEqual(1.66)
  expect(proseMetrics.msgOverflowWrap).toBe('break-word')
  if (proseMetrics.supportsFromFont) {
    // Chromium resolves `from-font` to the primary font's computed ex-height aspect ratio (e.g. "0.545898").
    expect(proseMetrics.msgFontSizeAdjust).not.toBe('none')
    expect(
      proseMetrics.msgFontSizeAdjust.includes('from-font') || Number(proseMetrics.msgFontSizeAdjust) > 0.3,
    ).toBe(true)
  }
  expect(proseMetrics.h2Ratio).toBeGreaterThanOrEqual(1.3)
  expect(proseMetrics.h2Ratio).toBeLessThanOrEqual(1.4)
  expect(proseMetrics.h2TextWrap).toBe('balance')
  expect(proseMetrics.pTextWrap).toBe('pretty')
  expect(proseMetrics.inlineCodeFont).toContain('Cascadia Code')
  expect(proseMetrics.inlineCodeFont).toContain('PingFang SC')
  expect(proseMetrics.codeBlockFont).toContain('Cascadia Code')
  expect(proseMetrics.codeBlockFont).toContain('PingFang SC')
  expect(proseMetrics.thWhiteSpace).toBe('nowrap')
  expect(proseMetrics.thWordBreak).toBe('keep-all')
  expect(proseMetrics.tdFontVariantNumeric).toContain('tabular-nums')

  await expectNoHorizontalOverflow(page)

  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
  expect(axe.violations).toEqual([])

  // Narrow mobile viewport (390x844): long CJK + unbroken URL + wide Markdown table must not overflow page
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(heading).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('active workspace tab preserves background on hover and close icon button stays 20x20 square on desktop', async ({
  page,
}) => {
  await mockTypographyWorkspace(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  // Open a second tab so tabs become closable and render `.workspace-tab .btn[data-variant="icon"]`.
  await page.getByRole('button', { name: '新建线程', exact: true }).click()
  const activeTab = page.locator('.workspace-tab[aria-current="page"]')
  await expect(activeTab).toBeVisible()

  const bgBefore = await activeTab.evaluate((el) => getComputedStyle(el).backgroundColor)
  await activeTab.hover()
  const bgAfter = await activeTab.evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(bgAfter).toBe(bgBefore)

  const closeBtn = activeTab.locator('.btn[data-variant="icon"]')
  await expect(closeBtn).toBeVisible()
  const box = await closeBtn.boundingBox()
  expect(box).not.toBeNull()
  if (!box) return
  expect(box.width).toBeCloseTo(20, 0)
  expect(box.height).toBeCloseTo(20, 0)
})
