import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { defineConfig, loadEnv, normalizePath, type PreviewServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import privateCatalogFs from '../../scripts/shadcnio/vite-fs.json' with { type: 'json' }

// The isolated account runner opens the public mount without a slash and
// deliberately refuses redirects when presenting a session.
function serveMount({ config, middlewares }: ViteDevServer | PreviewServer) {
  const mount = config.base.slice(0, -1)
  if (!mount) return
  middlewares.use((req, _res, next) => {
    if (req.url === mount || req.url?.startsWith(mount + '?')) {
      req.url = config.base + req.url.slice(mount.length)
    }
    next()
  })
}

const CODE_SPLITTING_GROUPS = [
  // Keep the UI bindings with React and allow the sheet implementation to load on demand.
  {
    name: 'ui-runtime',
    test: /node_modules\/(react\/|react-dom\/|scheduler\/|@ui-sdk\/react\/dist\/(?!(?:file-input|trigger-menu)\.js$))/,
    priority: 20,
  },
  // On-demand Composer & power features (composer, mentions search, slash merger, attachments upload, dictation, thread composer, queue-vs-steer bar).
  {
    name: 'composer-power',
    test: /packages\/(?:client\/src\/composer-api\.ts|patterns\/src\/(?:ai-elements\/prompt-input|AgentSteeringBar|Composer(?:Toolbar|PowerLazy|Attachments|AttachmentsRuntime|Dictation|DictationRuntime)?|useComposerController|composerTriggers|WorkComposer|useThreadQueue)\.tsx?)$/,
    includeDependenciesRecursively: false,
    priority: 15,
  },
  // ADR 0008: bundle lazy GenUI structured cards, HTML/SVG preview, and MCP Apps host together.
  {
    name: 'genui',
    test: /packages\/(?:client\/src\/(?:genui(?:-svg)?|mcp-app-protocol)\.ts|patterns\/src\/(?:genuiBundle|genuiRuntime|richPreviewDocument|RichHtmlPreview|McpAppSandboxHost|StructuredPrimitives|StructuredCardRegistry)\.tsx?)$/,
    includeDependenciesRecursively: false,
    priority: 15,
  },
  // Follow the static application graph instead of maintaining a list of lazy client features.
  // Group the small controls shared by multiple lazy views to avoid one request per control.
  {
    name: 'app-shared',
    test: /packages\/patterns\/src\/(?:index\.ts|TableViewport\.tsx|settings\/shared\.tsx|workerMeta\.ts)$|packages\/ui\/src\/(?:tabs|switch)\.tsx$|node_modules\/(?:@tanstack|lucide-react)\//,
    priority: 10,
  },
  // ADR 0007: Plugins, App Store, MCP management, Developer API, and BYOK Model Keys load lazily.
  {
    name: 'SettingsPlugins',
    test: /packages\/(?:i18n\/src\/settings-plugins\.ts|client\/src\/(?:plugins|plugins-shared|plugins-api|developer-api|model-keys-api)\.ts|patterns\/src\/(?:ComposerConnectorsPill\.tsx|settings\/(?:pluginsClient\.ts|(?:ComposioStoreSection|ComposioAppModal|ComposioAppSections|TelegramCard|McpAddModal|McpJsonImport|McpServerDrawer|McpWorkspaceDrawer|McpServersSection|McpRegistrySection|SkillsManualModal|SkillsMcpPanel|SkillsMcpSections|DeveloperApiPanel|AccessTokensPanel|ServiceIdentitiesTab|ApiReferenceTab|ModelApiKeysSection|ModelApiKeyModal)\.tsx)))$/,
    includeDependenciesRecursively: false,
    priority: 15,
  },
  // Lazy Automations Editor (full-canvas Create/Detail editor, sentence-style trigger builder,
  // webhook URL/batch manager, and history tab): React.lazy-loaded (0 B startup JS, 0 B CSS).
  {
    name: 'automations-editor',
    test: /packages\/(?:i18n\/src\/automation-editor\.ts|client\/src\/automations-api\.ts|patterns\/src\/(?:AutomationEditor\w*|AutomationTrigger\w*|AutomationEvent\w*|AutomationWebhook\w*|AutomationRuns\w*|AutomationTemplates)\.tsx?)$/,
    includeDependenciesRecursively: false,
    priority: 15,
  },
  // First use and Settings share one routing form with its machine and model pickers.
  {
    name: 'worker-setup',
    test: /packages\/patterns\/src\/(?:WorkerOnboarding|settings\/(?:StageWorkerSettings|WorkerRoutingFields|ComputersPanel|ModelsPanel|ModelRoutingSection|ModelSubscriptionSections))\.tsx$/,
    includeDependenciesRecursively: false,
  },
  // Group small lazy entries by feature without pulling their shared imports into the feature.
  {
    name: 'thread-inspector',
    test: /packages\/(?:i18n\/src\/inspector-pulls\.ts|patterns\/src\/(?:ThreadInspectorTabs|ThreadTelemetryBadge|threadTelemetryModel|WorkerStepPane|Inspector(?:Diff|Files|Overview|Pulls)Tab|InteractiveDiffHelpers|DiffViewer|DiffFileContent|DiffHunkView|DiffReviewBatch|DiffFileRevertModal|WorkspaceGitUndoBanner|diffReviewHelpers|Sandbox(?:Inspector|MachineCard|TerminalStream)|sandboxTerminalModel|OpenInIdeMenu|openInIdeModel|WorkAreaFileTree|PullDetailDrawer|PullDiffSections|PullReviewForm|PullReviewSections|AgentReview)\.tsx?|client\/src\/(?:task-review|thread-telemetry|desktop-shell|workspace-git)\.ts)$/,
    includeDependenciesRecursively: false,
  },
  {
    name: 'thread-actions',
    test: /packages\/patterns\/src\/(?:FactoryHandoffCards|FactoryReviewControl|factoryDecision|factoryReviewRequest|NativeQuestions|QuotaRecovery|TurnChanges|ThreadForkModal|ThreadTurnModals|Inbox\w*|useInbox\w+)\.tsx?$/,
    includeDependenciesRecursively: false,
  },
  {
    name: 'workspace-views',
    test: /packages\/patterns\/src\/(?:Planning|TasksPage|TaskDetailDrawer|AutomationsPage|AutomationsTable|Directory|DirectoryRow|NewThread|RenameFactory|SharedThread)\.tsx$/,
    includeDependenciesRecursively: false,
  },
  {
    name: 'auth',
    test: /packages\/patterns\/src\/(?:DeviceAuthorization|OAuthConsent|PasswordRecovery|Servers|SignupChallenge|TwoFactor)\.tsx$/,
    includeDependenciesRecursively: false,
  },
  {
    name: 'files',
    test: /packages\/patterns\/src\/(?:WorkArea(?:ArtifactPane|FilePreview|ViewerHeader|CsvViewer|Viewers)|workAreaTabular|ArtifactDetail\w+|ArtifactQuoteAction|ArtifactHtmlPreview|useArtifactEditor)\.tsx?$/,
    includeDependenciesRecursively: false,
  },
  // Keep Streamdown and its parser dependencies together in the lazy renderer.
  {
    name: 'response',
    test: /packages\/patterns\/src\/ai-elements\/response\.tsx$|node_modules\/(?:streamdown|@streamdown\/cjk)\//,
    priority: 2,
  },
]

export default defineConfig(({ mode }) => {
  const {
    MIKKA_PUBLIC_TURNSTILE_SITE_KEY: siteKey = '',
    MIKKA_API_ORIGIN: target,
    MIKKA_PREVIEW_ORIGIN: preview,
    MIKKA_WEB_BASE: base = '/',
  } = loadEnv(mode, import.meta.dirname, 'MIKKA_')
  if (mode === 'workspace' && !target) {
    throw new Error(
      'Set MIKKA_API_ORIGIN to the isolated backend origin in apps/web/.env.workspace.local or the shell. See CONTRIBUTING.md.',
    )
  }
  const clientManifest = resolve(import.meta.dirname, '../../packages/client/package.json')
  const client = createRequire(clientManifest)
  const eveRoot = normalizePath(dirname(client.resolve('eve/package.json'))) + '/'
  return {
    base,
    define: { __MIKKA_TURNSTILE_SITE_KEY__: JSON.stringify(siteKey) },
    plugins: [
      {
        name: 'streamdown-cjk-reader',
        enforce: 'pre',
        resolveId(id, importer) {
          // Streamdown renders Markdown to React. Only its CJK plugins can skip Markdown serialization.
          if (
            importer?.includes('/node_modules/@streamdown/cjk/') &&
            (id === 'remark-cjk-friendly' || id === 'remark-cjk-friendly-gfm-strikethrough')
          )
            return this.resolve(id + '/parseOnly', importer)
        },
      },
      {
        name: 'eve-client-imports',
        enforce: 'pre',
        resolveId(id, importer) {
          // Session requests only use serializeOutputSchema, re-exported by the server tool validator.
          if (id === '#tools/schema.js' && importer?.startsWith(eveRoot + 'dist/src/client/'))
            return this.resolve('#tools/schema-emission.js', importer)
          // Eve ships its own compiled Zod. Share the client's full ESM entry only at the same version.
          if (id !== '#compiled/zod/index.js' || !importer?.startsWith(eveRoot)) return
          if (client('eve/package.json').devDependencies?.zod === client('zod/package.json').version)
            return this.resolve('zod', clientManifest)
        },
      },
      react(),
      tailwind(),
      { name: 'mikka-mount', configureServer: serveMount, configurePreviewServer: serveMount },
    ],
    publicDir: '../../packages/ui/notices',
    build: {
      minify: 'terser',
      terserOptions: { maxWorkers: 2, ecma: 2022, compress: { passes: 3, inline: 1 } },
      license: { fileName: 'licenses.md' },
      rolldownOptions: {
        output: {
          codeSplitting: { groups: CODE_SPLITTING_GROUPS },
        },
      },
    },
    server: {
      fs: privateCatalogFs,
      port: 5180,
      strictPort: true,
      allowedHosts: preview ? [new URL(preview).hostname] : [],
      proxy: target
        ? {
            '/mikka/api/': { target, changeOrigin: false, ws: false },
            '^/mikka/v1/(?:live|devices)/[^/]+/socket(?:\\?|$)': { target, changeOrigin: false, ws: true },
            '/mikka/v1/': { target, changeOrigin: false, ws: false },
          }
        : undefined,
    },
  }
})
