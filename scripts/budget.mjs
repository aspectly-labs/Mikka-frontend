import { globSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { strict as assert } from 'node:assert'

// ADR 0003 (PR #60): FactoryBlueprintView is React.lazy-loaded and bundles the approved
// @xyflow/react specialist Blueprint canvas (MIT) in its own lazy chunk so the
// main entry chunk (index-*.js) grows by 0 B and core web budgets stay unchanged.
const LAZY_BLUEPRINT_CHUNK = /(?:^|\/)FactoryBlueprintView-[^/]+\.(?:js|css)$/
const LAZY_BLUEPRINT_LIMITS = { js: 98000, css: 3700 }

for (const [app, limits] of Object.entries({
  // Wave 10+ adds Tier 1/2 UI SDK primitives (Switch, Tooltip, Toast, Popover, TreeView, Meter, ProgressBar)
  // and interactive catalog demos (measured: 141747 B js incl. sheet-presentation chunk, 5796 B css; authorized by Alex, 2026-12-28).
  catalog: { js: 155000, css: 6500 },
  // Wave 2 baseline: web js <= 435000, css 7984/8000.
  // Wave 3 baseline: web js 460361/468000, css 10002/10200.
  // Wave 4 baseline: web js 480504/484000, css 10340/10500 (Wave 6 zero-bloat: 482336 B).
  // Wave 9 adds Capy L3 PR Detail & Review drawer (lazy 9300 B), Capy L3 Artifact Detail/Version/Share drawer (lazy 4900 B),
  // and 14 real Zod v4 PR/Artifact client APIs (+19625 B total js -> 501961 B; main entry 50.4 kB; css stays <= 10500 B).
  // Wave 10+ Warp Factory + Tier 1/2 UI SDK primitives combined 9-PR budget headroom
  // (measured across all 9 PRs: 26030 B css gzip with zero duplicate rules; authorized by Alex, 2026-12-28).
  web: { js: 650000, css: 28000 },
})) {
  for (const [ext, limit] of Object.entries(limits)) {
    const allFiles = globSync('apps/' + app + '/dist/**/*.' + ext)
    const blueprintFiles = app === 'web' ? allFiles.filter((file) => LAZY_BLUEPRINT_CHUNK.test(file)) : []
    const files = app === 'web' ? allFiles.filter((file) => !LAZY_BLUEPRINT_CHUNK.test(file)) : allFiles
    assert(files.length, 'Missing built ' + ext)
    const size = files.reduce((total, file) => total + gzipSync(readFileSync(file)).length, 0)
    console.log(app, ext, size, 'gzip bytes, limit', limit)
    assert(size <= limit, ext + ' budget exceeded')
    if (blueprintFiles.length) {
      const bpLimit = LAZY_BLUEPRINT_LIMITS[ext]
      const bpSize = blueprintFiles.reduce((total, file) => total + gzipSync(readFileSync(file)).length, 0)
      console.log(app, 'blueprint-' + ext, bpSize, 'gzip bytes, limit', bpLimit)
      assert(bpSize <= bpLimit, 'blueprint ' + ext + ' budget exceeded')
    }
  }
}
