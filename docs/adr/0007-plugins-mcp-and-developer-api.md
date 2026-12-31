# ADR 0007 · Plugins, App Store, MCP Management, Developer API, and BYOK Model Keys

2026-12-30 · Accepted. Extends [ADR 0003](0003-one-factory-bot-flat-threads-blueprint.md) and [ADR 0006](0006-blueprint-worker-accounts.md).

## Context

The Mikka backend already exposes complete, authoritative contracts for Composio App Store connections, Telegram linking, full Personal and Workspace MCP lifecycle (Remote HTTP/SSE, Local STDIO, MCP Registry, device checks, OAuth, per-tool switches, shared vs member modes), manual Skills, Workspace Service Identities (`mksvc_`), OpenAPI documentation, and BYOK Model Provider API keys. Previously `Mikka-frontend` wired only minimal subsets of MCP, Skills, and PATs while core web bundle headroom stood below 1 KB gzip JS and 300 B gzip CSS.

## Decision

1. **Typed client modules (`packages/client/src/`):** Add `plugins.ts`, `plugins-shared.ts`, `plugins-api.ts`, `developer-api.ts`, and `model-keys-api.ts` parsed once at the boundary with `zod/mini`. Keep them exported cleanly from `@mikka/client` without spreading into the eager `api` object, and exclude them from `app-shared` in `apps/web/vite.config.ts`.
   - **Backend PR merge order:** `/api/v1/openapi.json`, `/api/v1/llms.txt`, and `/api/v1/me` are implemented in the companion backend PR (`aspectly-labs/Mikka` branch `feat/plugins-mcp-developer-api`), which merges before this frontend PR. `/mikka/api/mcp` authenticates via native MCP OAuth 2.1 discovery (`/.well-known/oauth-protected-resource`), not PAT or service-key Bearer headers.
2. **Ownership and security boundaries:**
   - **Personal MCP vs Workspace MCP (backend ADR `2026-11-27-1700` & `2026-11-27-1705`):** Group MCP servers into `Shared by workspace`, `Connect your own account`, and `Personal only`, displaying `shadowedByPersonal` when a personal server overrides a workspace server of the same key. Personal MCP servers never share into a workspace.
   - **No permission approval matrix (backend ADR `2026-11-19-native-mcp-authorization`):** Tool controls expose per-tool enable/disable switches with `expectedEnabled` optimistic concurrency guards — never Allow/Ask/Deny consent matrices.
   - **Personal vs Workspace Model API Keys (backend ADR `2026-11-27-1740`):** Render `Personal API keys` and `Workspace API keys` in separate blocks with explicit target-scope creation modals; personal keys never transfer or share across boundaries.
   - **One-time credential display & zero-polling sync:** Rotated `mksvc_` service keys and newly minted `mkp_` PATs stay in ephemeral React modal state (`gcTime: 0`) and clear on close. All plugin, MCP, Telegram, service identity, and model key queries refresh via `liveInvalidation.ts` SSE events rather than polling.
3. **Dedicated lazy `SettingsPlugins` chunk budget (`scripts/budget.mjs`):** Lazy-load `ComposioStoreSection`, `SkillsMcpPanel`, `DeveloperApiPanel`, `ModelApiKeysSection`, and `ComposerConnectorsPill` via `React.lazy()` and group them with the new client modules into `SettingsPlugins-*.js`. Track `SettingsPlugins-*.js` under its own gzip ceiling in `scripts/budget.mjs` (same precedent as `FactoryBlueprintView` in ADR 0003) while keeping `web` core JS (`<= 732 KB`), `web entry and preloads` (`<= 430 KB`), and `web css` (`<= 29 KB`, 0 B new custom CSS) unchanged.

## Verification

- Client unit tests (`plugins.test.ts`, `plugins-api.test.ts`, `developer-api.test.ts`, `model-keys-api.test.ts`) verify Zod parsing, URL guards, `parseMcpServersJson`, 204/404/500 handling, and personal vs workspace separation.
- Playwright browser tests (`e2e/plugins-mcp-api.spec.ts` + existing suites) verify App Store, Telegram, MCP Add/Drawer/Registry, Settings -> API (PAT + Service keys + Docs), BYOK Model API Keys, and Composer Connectors.
- Full verification gates (`pnpm lint`, `pnpm boundaries`, `pnpm anti-bloat`, `pnpm -r run check`, `pnpm exec tsc --noEmit`, `pnpm test`, `pnpm -r run build`, `node scripts/budget.mjs`) pass cleanly.
