import { globSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { strict as assert } from 'node:assert'

for (const [ext, limit] of Object.entries({ js: 80000, css: 3500 })) {
  const files = globSync('apps/catalog/dist/**/*.' + ext)
  assert(files.length, 'Missing built ' + ext)
  const size = files.reduce((total, file) => total + gzipSync(readFileSync(file)).length, 0)
  console.log(ext, size, 'gzip bytes, limit', limit)
  assert(size <= limit, ext + ' budget exceeded')
}
