# ADR 0008 · Generative UI structured cards, sandboxed rich preview, and MCP Apps host

2026-12-30 · Accepted. Extends [ADR 0001](0001-greenfield-ui-stack.md), [ADR 0003](0003-one-factory-bot-flat-threads-blueprint.md), and [ADR 0004](0004-agent-conversation.md).

## Context

Earlier inline UI experiments encoded custom DSL syntax inside assistant prose (`message.text`), which broke plain Markdown copy, mobile clients (`/api/mobile`), push notifications, and token-by-token streaming. At the same time, coding and orchestration threads frequently produce structured status summaries, declarative comparisons/tables/checklists, standalone HTML/SVG visual previews, and standard MCP App resources (`SEP-1865`).

## Decision

1. **Authoritative Markdown invariant.** `message.text` stays 100% standard Markdown with `Streamdown` `skipHtml` enabled. Structured cards travel exclusively in typed `DataUIPart<{ card: StructuredCard }>` (`type: 'data-card'`) parts or finalized structured tool outputs (`mikka.ui.v1` / SEP-1865 `_meta.ui.resourceUri`) and never inject custom syntax into prose. Every card provides a lossless Markdown fallback via `serializeCardToMarkdown`.
2. **Layer 1 structured card registry (`@mikka/client` + `@mikka/patterns`).**
   - All Zod v4 (`zod/mini`) schemas and parsers live in `packages/client/src/genui.ts` (`Parse, Don't Validate`).
   - Supports Mikka domain cards (`plan_approval`, `clarify_choice`, `diff_summary`, `pr_ci_status`, `artifact_ref`, `plugin_mcp_result`) plus bounded declarative `ui_spec` primitives (`stack`, `section`, `metric`, `compare`, `table`, `checklist`, `diff`, `tabs`, max depth 4, max 60 nodes, semantic tones only, zero model styling tokens).
   - Cards mount only when complete and valid, keyed by stable card/tool ID, preserving local interactive state (open disclosures, active tabs, checked items) across incoming stream patches.
3. **Layer 2 sandboxed HTML/SVG preview (`RichHtmlPreview`).**
   - **Streaming freeze:** While `streaming || incomplete`, fenced `html`/`svg` blocks render as plain `CodeBlock` only. Settled blocks `<= 256 KB` upgrade lazily; larger payloads stay plain `CodeBlock` with a status note.
   - **SVG isolation:** Model SVG is never injected into host DOM. `prepareSvgDataUrl` validates the `<svg>` root, strips `<script>`, `<foreignObject>`, inline `on*` handlers, and external `href`/`xlink:href` references, and renders strictly via `<img src="data:image/svg+xml..." referrerPolicy="no-referrer" />` with automatic code fallback on error. `.svg` text artifacts reuse this preview in WorkArea and Inbox viewers.
   - **HTML sandbox:** Defaults to `<iframe sandbox="" srcDoc={...} referrerPolicy="no-referrer">` with a fail-closed CSP meta tag injected first in `<head>`, `<base>`/`refresh`/model-CSP tags stripped, viewport + explicit `color-scheme` sync, and a Mikka semantic light/dark CSS token bridge.
   - **Opt-in interactive mode:** Explicit `Run interactive` switches to `sandbox="allow-scripts"` (never `allow-same-origin`, opaque `null` origin) with `Stop`, 30-second timeout, offscreen `IntersectionObserver` auto-stop, and `visibilitychange` auto-stop. Public `SharedThread` sets `allowInteractive={false}`. Electron desktop gates `Run interactive` behind `canRunInteractiveSandbox()` (`!isDesktop()`) so `RENDERER_CSP` (`script-src 'self'`) is never weakened; a separate desktop protocol follow-up may serve a local sandbox host.
4. **SEP-1865 MCP Apps host (`mcp-app-protocol.ts` + `McpAppSandboxHost.tsx`).**
   - Validates `ui://` resource URIs, `text/html;profile=mcp-app`, and strict `https:` CSP domain allowlists (zero wildcards, `connect-src 'none'` default).
   - Enforces opaque-origin `postMessage` pinning (`Origin.from(event)` + `isSameOrigin` with `event.source` + `'null'` origin fallback), `ui/initialize` / `ui/notifications/initialized` handshake (10-second timeout), live `host-context-changed` theme/locale updates, discrete height buckets (`[48, 720]`), `ui/resource-teardown`, and fail-closed JSON-RPC `-32601` for unwired privileged methods (`tools/call`, `ui/message`, `ui/update-model-context`).
5. **Zero startup regression & dedicated lazy budget.**
   - `genui.ts` and `mcp-app-protocol.ts` are excluded from `app-shared` in `apps/web/vite.config.ts` and bundled with the GenUI pattern modules in a single `React.lazy()` chunk (`genui-*.js`).
   - `scripts/budget.mjs` enforces `genui-*.js <= 16,000` gzip bytes and `genui-*.css <= 0` gzip bytes while core `web startup <= 430,000` B and `web css <= 29,000` B remain unchanged.

## Verification

- Unit tests cover Zod v4 schemas, depth/node limits, Markdown serialization, SVG sanitization, SEP-1865 JSON-RPC/CSP codecs, CSP-first `srcDoc` construction, streaming freeze, and streaming card state preservation.
- Playwright E2E (`e2e/genui-preview.spec.ts`) verifies streaming freeze, SVG `<img>`-only isolation and error fallback, HTML static/interactive sandboxes (`Stop`, 30s timeout, offscreen stop, dark/light token sync, read-only `SharedThread`), structured card state preservation, clean Markdown copy, WCAG 2.2 AA (`@axe-core/playwright`), and zero horizontal overflow on both Desktop (`1440×900`) and Mobile (`375×812`).
