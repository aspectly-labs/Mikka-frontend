import { globSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { strict as assert } from 'node:assert'

for (const [app, limits] of Object.entries({
  catalog: { js: 80000, css: 3500 },
  web: { js: 410000, css: 8000 },
})) {
  for (const [ext, limit] of Object.entries(limits)) {
    const files = globSync('apps/' + app + '/dist/**/*.' + ext)
    assert(files.length, 'Missing built ' + ext)
    const size = files.reduce((total, file) => total + gzipSync(readFileSync(file)).length, 0)
    console.log(app, ext, size, 'gzip bytes, limit', limit)
    assert(size <= limit, ext + ' budget exceeded')
  }
}
