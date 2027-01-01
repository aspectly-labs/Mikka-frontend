import { globSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { strict as assert } from 'node:assert'

// ADR 0003 (PR #60): FactoryBlueprintView is React.lazy-loaded and bundles the approved
// @xyflow/react specialist Blueprint canvas (MIT) in its own lazy chunk so the
// main entry chunk (index-*.js) grows by 0 B and core web budgets stay unchanged.
const LAZY_BLUEPRINT_CHUNK = /(?:^|\/)FactoryBlueprintView-[^/]+\.(?:js|css)$/
const LAZY_BLUEPRINT_LIMITS = { js: 98000, css: 3700 }
// ADR 0008: Generative UI (Layer 1 structured cards, Layer 2 sandboxed HTML/SVG preview,
// and SEP-1865 MCP Apps host) is React.lazy-loaded with 0 B new CSS.
const LAZY_GENUI_CHUNK = /(?:^|\/)genui-[^/]+\.(?:js|css)$/
const LAZY_GENUI_LIMITS = { js: 16000, css: 0 }

// ADR 0007: Plugins / App Store, MCP management, Developer API, and BYOK Model Keys
// are React.lazy-loaded in their own SettingsPlugins chunk (0 B new CSS, 0 B startup JS).
const LAZY_PLUGINS_CHUNK = /(?:^|\/)SettingsPlugins-[^/]+\.js$/
const LAZY_PLUGINS_LIMIT_JS = 36000

// Lazy Thread Inspector (Overview, Changes + interactive diff review/revert, Files,
// Sandbox terminal stream, Cost/Context telemetry, Open in IDE): React.lazy-loaded
// (0 B startup JS, 0 B CSS); core web JS remains ratcheted down at 711,000 B.
const LAZY_INSPECTOR_CHUNK = /(?:^|\/)thread-inspector-[^/]+\.js$/
const LAZY_INSPECTOR_LIMIT_JS = 44000

// Lazy Composer Power (drag-drop/paste attachments, voice dictation, @ mentions,
// / commands, and queue-vs-steer runtime): React.lazy-loaded (0 B startup JS).
const LAZY_COMPOSER_POWER_CHUNK = /(?:^|\/)composer-power-[^/]+\.js$/
const LAZY_COMPOSER_POWER_LIMIT_JS = 16000

// Lazy Automations Editor (full-canvas Create/Detail editor, sentence-style trigger builder,
// webhook URL/batch manager, and history tab): React.lazy-loaded (0 B startup JS, 0 B CSS).
const LAZY_AUTOMATIONS_CHUNK = /(?:^|\/)automations-editor-[^/]+\.js$/
const LAZY_AUTOMATIONS_LIMIT_JS = 20000

for (const [app, limits] of Object.entries({
  catalog: { js: 155000, css: 6500 },
  // ADR 0004 includes the lazy line review, Streamdown and CJK support in the web total.
  web: { js: 711000, css: 29000 },
})) {
  for (const [ext, limit] of Object.entries(limits)) {
    const allFiles = globSync('apps/' + app + '/dist/**/*.' + ext)
    const blueprintFiles = app === 'web' ? allFiles.filter((file) => LAZY_BLUEPRINT_CHUNK.test(file)) : []
    const pluginsFiles =
      app === 'web' && ext === 'js' ? allFiles.filter((file) => LAZY_PLUGINS_CHUNK.test(file)) : []
    const genuiFiles = app === 'web' ? allFiles.filter((file) => LAZY_GENUI_CHUNK.test(file)) : []
    const inspectorFiles =
      app === 'web' && ext === 'js' ? allFiles.filter((file) => LAZY_INSPECTOR_CHUNK.test(file)) : []
    const composerPowerFiles =
      app === 'web' && ext === 'js' ? allFiles.filter((file) => LAZY_COMPOSER_POWER_CHUNK.test(file)) : []
    const automationsFiles =
      app === 'web' && ext === 'js' ? allFiles.filter((file) => LAZY_AUTOMATIONS_CHUNK.test(file)) : []
    const files =
      app === 'web'
        ? allFiles.filter(
            (file) =>
              !LAZY_BLUEPRINT_CHUNK.test(file) &&
              !LAZY_PLUGINS_CHUNK.test(file) &&
              !LAZY_GENUI_CHUNK.test(file) &&
              !LAZY_INSPECTOR_CHUNK.test(file) &&
              !LAZY_COMPOSER_POWER_CHUNK.test(file) &&
              !LAZY_AUTOMATIONS_CHUNK.test(file),
          )
        : allFiles
    assert(files.length, 'Missing built ' + ext)
    const sizes = new Map(allFiles.map((file) => [file, gzipSync(readFileSync(file)).length]))
    const total = (paths) => paths.reduce((sum, file) => sum + sizes.get(file), 0)
    const size = total(files)
    console.log(app, ext, size, 'gzip bytes, limit', limit)
    assert(size <= limit, ext + ' budget exceeded')
    if (app === 'web' && ext === 'js') {
      // Vite emits the entry and static modulepreloads in index.html.
      const html = readFileSync('apps/web/dist/index.html', 'utf8')
      const startup = allFiles.filter((file) => html.includes('/' + file.slice('apps/web/dist/'.length)))
      assert(startup.length, 'Missing web entry')
      assert(
        !startup.some((file) => LAZY_COMPOSER_POWER_CHUNK.test(file)),
        'composer-power must load on demand',
      )
      const bytes = total(startup)
      console.log('web entry and preloads', bytes, 'gzip bytes, limit', 430000)
      assert(bytes <= 430000, 'startup js budget exceeded')
    }
    if (blueprintFiles.length) {
      const bpLimit = LAZY_BLUEPRINT_LIMITS[ext]
      const bpSize = total(blueprintFiles)
      console.log(app, 'blueprint-' + ext, bpSize, 'gzip bytes, limit', bpLimit)
      assert(bpSize <= bpLimit, 'blueprint ' + ext + ' budget exceeded')
    }
    if (pluginsFiles.length) {
      const plSize = total(pluginsFiles)
      console.log(app, 'settings-plugins-js', plSize, 'gzip bytes, limit', LAZY_PLUGINS_LIMIT_JS)
      assert(plSize <= LAZY_PLUGINS_LIMIT_JS, 'settings-plugins js budget exceeded')
    }
    if (genuiFiles.length) {
      const genuiLimit = LAZY_GENUI_LIMITS[ext]
      const genuiSize = total(genuiFiles)
      console.log(app, 'genui-' + ext, genuiSize, 'gzip bytes, limit', genuiLimit)
      assert(genuiSize <= genuiLimit, 'genui ' + ext + ' budget exceeded')
    }
    if (inspectorFiles.length) {
      const inspSize = total(inspectorFiles)
      console.log(app, 'thread-inspector-js', inspSize, 'gzip bytes, limit', LAZY_INSPECTOR_LIMIT_JS)
      assert(inspSize <= LAZY_INSPECTOR_LIMIT_JS, 'thread-inspector js budget exceeded')
    }
    if (composerPowerFiles.length) {
      const cpSize = total(composerPowerFiles)
      console.log(app, 'composer-power-js', cpSize, 'gzip bytes, limit', LAZY_COMPOSER_POWER_LIMIT_JS)
      assert(cpSize <= LAZY_COMPOSER_POWER_LIMIT_JS, 'composer-power js budget exceeded')
    }
    if (automationsFiles.length) {
      const autoSize = total(automationsFiles)
      console.log(app, 'automations-editor-js', autoSize, 'gzip bytes, limit', LAZY_AUTOMATIONS_LIMIT_JS)
      assert(autoSize <= LAZY_AUTOMATIONS_LIMIT_JS, 'automations-editor js budget exceeded')
    }
  }
}
