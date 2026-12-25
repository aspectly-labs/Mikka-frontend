import { globSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { strict as assert } from 'node:assert'

for (const [app, limits] of Object.entries({
  catalog: { js: 80000, css: 3500 },
  // Wave 2 baseline: web js <= 435000, css 7984/8000.
  // Wave 3 adds 4 UI SDK primitives (tabs/collapsible/segmented-control/command), live Warp Factory + Thread Files/Machine/findThreadIssue Zod v4 client (+25363 B js over 435k -> 460363 B),
  // and Capy diff/status/scrollbar tokens + Modern Web Guidance scroll-shadow/copy-reveal styles (+2018 B css over Wave 2 7984 B -> 10002 B).
  web: { js: 468000, css: 10200 },
})) {
  for (const [ext, limit] of Object.entries(limits)) {
    const files = globSync('apps/' + app + '/dist/**/*.' + ext)
    assert(files.length, 'Missing built ' + ext)
    const size = files.reduce((total, file) => total + gzipSync(readFileSync(file)).length, 0)
    console.log(app, ext, size, 'gzip bytes, limit', limit)
    assert(size <= limit, ext + ' budget exceeded')
  }
}
