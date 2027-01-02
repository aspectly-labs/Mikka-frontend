import { test, expect } from 'vitest'
import { globSync, readFileSync } from 'node:fs'
import {
  inspect,
  isKeycap,
  checkPackages,
  checkScriptBaselines,
  checkSuppressions,
  checkTheme,
  checkWorkspaceStyles,
} from './rules.mjs'
import registry from '../packages/ui/registry.json' with { type: 'json' }

const app = 'apps/catalog/src/example.tsx'
test.each([
  '@apply bg-blue-500',
  '@apply rounded-[8px]',
  'border-radius:1px',
  'background:red',
  'border:1px solid red',
  'border-inline-start:solid purple',
  'outline:thin dashed red',
  'text-decoration:underline blue',
  '--primary:blue',
])('U02 rejects workspace CSS overrides %s', (rule) => {
  expect(checkWorkspaceStyles('.example{' + rule + ';}')).not.toEqual([])
})
test('checks both color schemes and Tailwind mapping', () => {
  const theme = readFileSync('packages/ui/src/theme.css', 'utf8')
  expect(checkTheme(theme)).toEqual([])
  expect(checkTheme(theme.replace('--primary:', '--other:'))).toContain('U02 missing semantic token primary')
  expect(checkTheme(theme.replace('--color-input:', '--color-other:'))).toContain(
    'U02 missing semantic token input',
  )
})
test.each([
  ['A01', 'import "../../../packages/ui/src/button"'],
  ['A01', 'import("@mikka/ui/src/button")'],
  ['A01', 'type Private = typeof import("../../../packages/ui/src/button")'],
  ['A01', 'export {Button} from "@mikka/ui/private"'],
  ['A01', 'import(path)'],
  ['A01', 'import "./features/thread/private"'],
  ['A01', 'import "node:fs"'],
  ['A02', 'const endpoint = "/api/rpc"'],
  ['A03', 'interface Project { id: string }'],
  ['A03', 'type Run = { id: string }'],
  ['U03', 'export function Composer() {}'],
  ['U01', 'import {createElement as h} from "react"; h("button")'],
  ['S01', '<a href="javascript:void(0)"/>'],
  ['A02', 'window.fetch(url)'],
  ['A02', 'new WebSocket(url)'],
  ['A03', 'const id = row.rootRunId'],
  ['U01', 'import {Button} from "@ui-sdk/react/button"'],
  ['U01', 'export * from "@ui-sdk/react/input"'],
  ['U01', 'import("@ui-sdk/react/dialog")'],
  ['U03', 'export { Button } from "@mikka/ui"'],
  ['U03', 'import { Button } from "@mikka/ui"; export { Button as SharedButton }'],
  ['U03', 'import { Button as Local } from "@mikka/ui"; export default Local'],
  ['U03', 'import { Button as Local } from "@mikka/ui"; export const Save = Local'],
  ['U03', 'import * as Widgets from "@mikka/ui"'],
  ['U01', '<button>Save</button>'],
  ['U01', '<kbd>Enter</kbd>'],
  ['U01', '<kbd data-slot="kbd-group"/>'],
  ['U03', '<span data-slot="kbd">D</span>'],
  ['U03', "<span data-slot={'kbd'}>D</span>"],
  ['U03', '<span data-slot={`kbd-group`}>D</span>'],
  ['U03', '<span data-slot={ready ? "kbd" : "label"}>D</span>'],
  ['U03', 'function KbdGroup(){return null}'],
  ['U03', '<Button title="命令面板 (⌘K)"/>'],
  ['U03', '<span>Ctrl+K</span>'],
  ['U03', '<span>Meta+K</span>'],
  ['U03', '<span>/ · @</span>'],
  ['U03', "<span>{ready ? 'Ctrl+K' : <em />}</span>"],
  ['U03', '<span>{ready && (active ? <em /> : item.shortcut)}</span>'],
  ['U03', '<Button title={`搜索 ${formatShortcut(binding)}`} />'],
  ['U03', '<span>{shortcutHint(binding).labels.join(" + ")}</span>'],
  ['U03', '<span>{shortcutHint(binding).aria}</span>'],
  ['U03', '<span>{item["shortcut"] ?? "未绑定"}</span>'],
  ['U03', '<span>{["搜索", "Ctrl+K"].join(" ")}</span>'],
  ['U03', '<span>{"搜索 " + item.shortcut}</span>'],
  ['U03', '<span>{t("Ctrl+K")}</span>'],
  ['U03', '<Button label={t(`Ctrl+${key}`)} />'],
  ['U03', '<span>↑↓ 选择 · Enter 执行 · Esc 关闭</span>'],
  ['U03', '<code>ArrowLeft / Right</code>'],
  ['U03', '<code>Delete · Shift+F10</code>'],
  ['U03', '<span>Cmd/Ctrl+Enter 发送 · Enter 换行</span>'],
  ['U03', '<span>{messageKeys[sendKey][0]} 发送 · {messageKeys[sendKey][1]} 换行</span>'],
  ['U03', '<code>{messageKeys[sendKey].join(" / ")}</code>'],
  ['U03', '<code>{shortcuts["search.open"]}</code>'],
  ['U03', '<span>{item.shortcut}</span>'],
  ['U03', '<code>{active ? "请按下按键…" : formatShortcut(binding)}</code>'],
  ['U03', '<span>{formatCompactShortcut(item.shortcut)}</span>'],
  ['U01', '<input type="file"/>'],
  ['U01', '<div onClick={save}/>'],
  ['U01', '<span role="button"/>'],
  ['U01', 'React.createElement("button")'],
  ['U02', '<Button style={{ color: "red" }} />'],
  ['U02', 'import {Button as Save} from "@mikka/ui"; <Save className="px-4"/>'],
  ['U02', '<Button {...overrides}/>'],
  ['U02', '<div className="hover:bg-blue-500"/>'],
  ['U02', '<div className="text-[#fff]"/>'],
  ['U03', 'function Button(){return null}'],
  ['S01', '<div dangerouslySetInnerHTML={unsafe}/>'],
  ['S01', 'const key = import.meta.env.VITE_SECRET'],
])('%s rejects %s', (id, source) => {
  expect(inspect(app, source, registry).some((message) => message.includes(id))).toBe(true)
})

test('allows semantic markup and a public component', () => {
  expect(
    inspect(
      app,
      'import {Button} from "@mikka/ui"; <section className="grid gap-4"><Button onClick={save}>Save</Button></section>',
      registry,
    ),
  ).toEqual([])
})
test('no custom controls even inside shared', () => {
  expect(inspect('packages/ui/src/index.ts', 'export * from "./button"', registry)[0]).toContain('U01')
  expect(
    inspect('packages/ui/src/button.tsx', 'import "../../../apps/catalog/src/main"', registry)[0],
  ).toContain('A01')
  expect(inspect('packages/ui/src/button.tsx', '<button/>', registry)[0]).toContain('U01')
  expect(inspect('packages/ui/src/extra.tsx', 'export const Extra = () => null', registry)[0]).toContain(
    'U01',
  )
})
test.each([
  '// @ui-sdk/react/button\nexport function Button(){return <span/>}',
  'import type { Button as B } from "@ui-sdk/react/button"; export function Button(){return <B/>}',
  'import { Button as B } from "@ui-sdk/react/button"; export function Button(){return <span/>}',
  'import { Button as B } from "@ui-sdk/react/button"; function Example(){return <B/>} export function Button(){return <span/>}',
  'import { Button as B } from "@ui-sdk/react/button"; export function Button(B){return <B/>}',
])('U01 requires rendering the registered runtime binding in the control: %s', (source) => {
  expect(inspect('packages/ui/src/button.tsx', source, registry).some((issue) => issue.includes('U01'))).toBe(
    true,
  )
})
test('U01 supports a renamed runtime import', () => {
  const code = 'import { Button as B } from "@ui-sdk/react/button"; export function Button(){return <B/>}'
  expect(inspect('packages/ui/src/button.tsx', code, registry)).toEqual([])
})
test.each(['@radix-ui/react-dialog', '@base-ui/react', '@ark-ui/react', 'react-aria-components'])(
  'rejects transitive %s',
  (name) => {
    expect(checkPackages({ packages: { [name + '@1.0.0']: {} }, importers: {} })[0]).toContain('U01')
  },
)
test('rejects a direct SDK dependency even before first import', () => {
  expect(
    checkPackages({
      packages: {},
      importers: { 'apps/web': { dependencies: { '@ui-sdk/react': { specifier: '1.0.0' } } } },
    })[0],
  ).toContain('U01')
})

test('language resources are a UI-independent leaf with one React binding in patterns', () => {
  const imports = (layer, name) =>
    inspect('packages/' + layer + '/src/example.ts', 'import "' + name + '"', registry)
  expect(imports('i18n', 'i18next')).toEqual([])
  expect(imports('patterns', 'react-i18next')).toEqual([])
  for (const layer of ['client', 'patterns']) expect(imports(layer, '@mikka/i18n')).toEqual([])
  for (const name of ['react', 'react-i18next', '@mikka/ui', '@mikka/client', '@mikka/patterns'])
    expect(imports('i18n', name)[0]).toContain('A01')
  for (const name of ['i18next', 'react-i18next', '@mikka/i18n/private'])
    expect(imports('client', name)[0]).toContain('A01')
})

const keycapFile = 'packages/ui/src/kbd.tsx'
const keycaps = readFileSync(keycapFile, 'utf8')
test('U01 admits only the two reviewed presentation exports in their shared source', () => {
  expect(inspect(keycapFile, keycaps, registry)).toEqual([])
  expect(inspect('packages/ui/src/button.tsx', keycaps, registry)[0]).toContain('U01')
  expect(isKeycap('Button', { ...registry.Button, kind: 'presentation' })).toBe(false)
  for (const patch of [
    { file: 'button.tsx' },
    { kind: 'other' },
    { slot: 'kbd-group' },
    { presentation: 'https://www.shadcn.io/r/ui-sdk/button.json' },
    { presentationLicense: 'MIT' },
    { primitive: '@ui-sdk/react/button' },
  ])
    expect(isKeycap('Kbd', { ...registry.Kbd, ...patch })).toBe(false)
})
test.each([
  ['data-slot="kbd"', 'data-slot="fake"'],
  ['data-slot="kbd-group"', 'data-slot="kbd"'],
  ['dir="ltr"', 'dir="rtl"'],
  ['<kbd', '<kbd tabIndex={0}'],
  ['<kbd', '<kbd onKeyDown={log}'],
  ['<kbd', '<kbd onFocus={log}'],
  ['{children}', '<Button />'],
  ['type KeyProps', 'import { useState } from "react"; type KeyProps'],
  ['type KeyProps', 'window.addEventListener("keydown", listen); type KeyProps'],
  ['type KeyProps', 'window.onkeydown = () => false; type KeyProps'],
])('U01 keeps shared key caps presentational when %s becomes %s', (before, after) => {
  expect(
    inspect(keycapFile, keycaps.replace(before, after), registry).some((issue) => issue.includes('U01')),
  ).toBe(true)
})
test('U03 allows shared key caps, the actual key event, and ordinary code samples', () => {
  expect(
    inspect(
      app,
      `
    import { Kbd, KbdGroup } from '@mikka/ui'
    const send = event.key === 'Enter'
    const binding = 'Mod+KeyK'
    const hint = <span><Kbd>Enter</Kbd> 发送 · <KbdGroup keys={shortcutHint(binding).labels} /> 换行</span>
    const diff = <code>- const timeout = 5000</code>
    const input = <Input placeholder="Enter your email" label={'API keys'} />
    const count = <span>{Object.keys(data).length}</span>
    const fields = <span>{Object.keys(data).join(", ")}</span>
    const totals = <span>{stats.keys} {stats.send} {stats.newline} {stats.binding}</span>
    const counts = <span>{keys} {send} {newline}</span>
    const sendLabel = <span>{t('send')}</span>
    const message = <Button title={i18n.t('actions.send')} label={t('keys', { count })} />
    const ready = <span>{binding ? <Kbd>{binding}</Kbd> : t('shortcuts.disabled')}</span>
    const optional = <span>{item.shortcut && <Kbd>{item.shortcut}</Kbd>}</span>
  `,
      registry,
    ),
  ).toEqual([])
})

test.each([
  'scripts/anti-bloat-baseline.json',
  'scripts/ci/lint-allowlist.json',
  'scripts/nested/rule-exceptions.json',
  'scripts/compat-ledger.json',
  'scripts/CustomBaseline.JSON',
])('M1 rejects baseline, allowlist, exception, or ledger JSON under scripts/: %s', (file) => {
  expect(checkScriptBaselines([file])).toEqual([expect.stringContaining('M1')])
})

test('M1 allows non-baseline JSON files under scripts/ and passes the live scripts/ tree', () => {
  expect(
    checkScriptBaselines([
      'scripts/shadcnio/catalog.json',
      'scripts/shadcnio/vite-fs.json',
      'scripts/shadcnio/package.json',
      'packages/ui/registry.json',
    ]),
  ).toEqual([])
  const liveScriptFiles = globSync(['scripts/**/*'], { withFileTypes: true })
    .filter((file) => file.isFile())
    .map((file) => file.parentPath + '/' + file.name)
  expect(checkScriptBaselines(liveScriptFiles)).toEqual([])
})

test.each([
  ['// @ts-ignore\nexport const x = 1'],
  ['/* @ts-ignore legacy */ export const x = 1'],
  ['// @ts-expect-error\nexport const x = 1'],
  ['/* @ts-expect-error legacy */ export const x = 1'],
  ['// @ts-nocheck\nexport const x = 1'],
  ['// @TS-NOCHECK\nexport const x = 1'],
  ['// oxlint-disable-next-line no-explicit-any\nexport const x = 1'],
  ['/* oxlint-disable */ export const x = 1'],
  ['// eslint-disable-next-line no-console\nexport const x = 1'],
  ['export const x = 1 // eslint-disable-line'],
  ['export const View = () => <div>{/* eslint-disable-next-line */}</div>'],
  ['export function empty() { /* oxlint-disable */ }'],
  ["export const View = () => <div>don't</div>\n// @ts-ignore\nexport const y = 1"],
])('M2 rejects suppression directives in production source: %s', (source) => {
  expect(inspect(app, source, registry).some((issue) => issue.includes('M2'))).toBe(true)
  expect(checkSuppressions('packages/patterns/src/Sample.tsx', source).some((i) => i.includes('M2'))).toBe(
    true,
  )
})

test('M2 allows clean production code, string literals, JSX text, and test/spec files', () => {
  const clean = 'export const msg = "// @ts-ignore oxlint-disable eslint-disable"\nexport const ok = 1\n'
  const jsxText = [
    'export const Help = () => (',
    '  <div>',
    '    <code>// @ts-ignore is forbidden</code>',
    '    <pre>',
    '      // oxlint-disable-next-line',
    '    </pre>',
    '    <span>/* eslint-disable */</span>',
    '  </div>',
    ')',
  ].join('\n')
  expect(checkSuppressions('packages/patterns/src/Clean.ts', clean)).toEqual([])
  expect(inspect(app, clean, registry)).toEqual([])
  expect(checkSuppressions('packages/patterns/src/Help.tsx', jsxText)).toEqual([])
  expect(inspect(app, jsxText, registry)).toEqual([])
  expect(
    checkSuppressions('packages/patterns/src/Sample.test.ts', '// @ts-ignore\nexport const x = 1'),
  ).toEqual([])
  expect(
    checkSuppressions('apps/web/src/Sample.spec.tsx', '// oxlint-disable-next-line\nexport const x = 1'),
  ).toEqual([])
})
