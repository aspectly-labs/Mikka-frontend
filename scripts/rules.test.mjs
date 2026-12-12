import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { inspect, checkPackages, checkTheme } from './rules.mjs'
import registry from '../packages/ui/registry.json' with { type: 'json' }

const app = 'apps/catalog/src/example.tsx'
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
  ['U03', 'import * as Widgets from "@mikka/ui"'],
  ['U01', '<button>Save</button>'],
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
