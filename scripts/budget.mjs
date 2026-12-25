import { globSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { strict as assert } from 'node:assert'

for (const [app, limits] of Object.entries({
  catalog: { js: 80000, css: 3500 },
  // Wave 2 baseline: web js <= 435000, css 7984/8000.
  // Wave 3 baseline: web js 460361/468000, css 10002/10200.
  // Wave 4 adds real Git checkpoint diffs + sandbox detail/lifecycle/git status, Tasks & Automations L2/L3 drawers,
  // Environments L2/L3 snapshots & Textarea instructions, Directory L2 actions, mobile Factory scroll-fade, and 16 Zod v4 client schemas (+20143 B js -> 480504 B; +338 B css -> 10340 B).
  web: { js: 484000, css: 10500 },
})) {
  for (const [ext, limit] of Object.entries(limits)) {
    const files = globSync('apps/' + app + '/dist/**/*.' + ext)
    assert(files.length, 'Missing built ' + ext)
    const size = files.reduce((total, file) => total + gzipSync(readFileSync(file)).length, 0)
    console.log(app, ext, size, 'gzip bytes, limit', limit)
    assert(size <= limit, ext + ' budget exceeded')
  }
}
