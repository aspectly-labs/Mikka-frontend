# ADR 0003: One Factory = One Bot, Flat Thread Sidebar, Unified Thread Screen, and Declarative Blueprint UI (Option A)

- Date: 2026-12-28
- Status: Accepted (Product Owner Alex, 2026-12-28 14:17 PT)
- Scope: `aspectly-labs/Mikka-frontend` (sole active frontend; companion to backend ADR [`aspectly-labs/Mikka/docs/design/decisions/2026-12-28-1417-unify-bot-factory-flatten-tree.md`](https://github.com/aspectly-labs/Mikka/blob/main/docs/design/decisions/2026-12-28-1417-unify-bot-factory-flatten-tree.md))
- Supersedes in part: [ADR 0002](0002-capy-figma-warp-factory-and-stripe-standards.md) item 2 (Capy 2-level sidebar `Bot -> Thread` work tree and `bot_home` vs. `WorkThread` primary entry split)

## Context

ADR 0002 converged `Mikka-frontend` on Capy's visual craft, `@ui-sdk/react`, shadcn semantic CSS tokens, Modern Web Guidance, Warp Factory visited-only progression, and Stripe frontend engineering standards. However, retaining a 2-level `Bot -> Thread` sidebar work tree alongside a split between `bot_home` mega-chats (`BotChat`) and standalone/dispatched `WorkThread`s (`ThreadScreen`) forced users to pick between two competing entry models, hid waiting work behind collapsed Bot branches, and allowed orphan `bot_id = null` threads that bypassed real Factory execution.

On 2026-12-28 14:17 PT, Alex explicitly approved **Option A**: **One Factory = One Bot (bound to one `Environment`) + Foreman**, retiring the 2-level sidebar tree and the `bot_home` vs. `WorkThread` split in favor of one unified Thread (Work Item) with low-latency inline Q&A, dynamic stage routing, canonical 6-state `UserWorkStatus` + `attentionKind`, and Phase 2 declarative Blueprint & unified Workers surfaces.

## Decisions

### 1. What stays in force from ADR 0001 and ADR 0002

All foundational engineering, visual, and protocol standards remain mandatory and unchanged:

- **Sole active frontend:** `aspectly-labs/Mikka-frontend` (`mikka-hosted-ui` and `MikkaUI` stay retired).
- **UI stack & tokens:** Vite, `@ui-sdk/react` single default interaction primitive system (no Base UI, Radix, or competing generic primitive), shadcn.io UI SDK-compatible component source, shadcn semantic CSS tokens (`packages/ui/src/theme.css`), `data-slot`, `flex`/`gap-*` (no `space-y-*`), and `size-*`.
- **Modern Web Guidance:** Modal `overscroll-behavior: contain` (backdrop `overflow: hidden; overscroll-behavior: contain`), `@ui-sdk/react/menu` L2/L3 nested submenus (`ArrowRight`/`ArrowLeft`/`Escape` one-level-at-a-time close, uniform leading icon slots, mobile-safe placement), and after-interaction `aria-invalid`.
- **Retained Capy / Figma surfaces:** Grouped 4-section L2/L3 Settings (个人 / 计算与环境 divider / Agent / 工作区) with live search and strictly wired L3 panels, flat single-level `WorkspaceTabBar`, capability-driven right `ContextPanel` rail, task detail, and concise zero-filler copy.
- **Stripe frontend engineering standards (`@mikka/client`):** `X-Mikka-Api-Version: 1`, intent-scoped `Idempotency-Key` on every mutating RPC/POST (reused across retries, rotated on edit), `X-Request-Id` propagation on `ApiError` with copyable Request ID + single-CTA recovery, and fail-closed HTTP `426` refresh handling.
- **Warp Factory visited-only progression:** Server-side triage, visited-only stage rendering, fail-closed GitHub write gating, and no auto-merge without explicit human consent.
- **Parse, Don't Validate & Anti-Bloat:** Parse external HTTP/RPC/WS payloads once at `packages/client` with Zod v4; keep `pnpm anti-bloat` and `scripts/budget.mjs` strictly green.

### 2. Domain convergence: One Factory = One Bot + Foreman, One Unified Thread

- **One Factory = One Bot (bound to one `Environment`) + Foreman:** Each Bot represents one Factory bound to its single immutable `Environment`, with its Eve-backed **Foreman** voice serving as the single conversational front door. "Coordinator" is only the initial display name of the first Bot, never a privileged role.
- **Retire `bot_home` vs. `WorkThread` split & orphan `bot_id = null` creation:** Every new user request starts or continues **one unified Thread (Work Item)** owned by the active Factory's Bot and inheriting its immutable `Environment` (only `Model`, `Machine`, and thread-scoped env vars are overridable per Thread; Task attachment stays optional/secondary). The frontend stops creating orphan `bot_id = null` standalone threads and stops presenting `bot_home` as a separate primary entry point.
- **Historical read compatibility:** Existing historical `bot_id = null` threads and `bot_home` chats returned by the backend during Expand–Migrate–Contract remain viewable read-only through the shared renderer without reintroducing legacy creation paths or compatibility shims for removed UI concepts.

### 3. Phase 1C — Flat Workspace Shell, Unified Entry & Canonical Status/Attention

1. **Top Workspace / Factory (Bot) Switcher (`packages/patterns/src/SidebarHeader.tsx`, `NavigationSidebar.tsx`):**
   - Replace the 2-level left-sidebar `Bot -> Thread` work tree with a compact top switcher selecting the active **Workspace** and active **Factory (Bot)** (showing its bound `Environment`).
   - Switching Factory scopes the flat thread list, `New thread` default target, and contextual right-rail resources cleanly without leaking cross-workspace or cross-Factory cache state.
2. **`Inbox (Waiting on you)` (`packages/patterns/src/Inbox.tsx`):**
   - Elevate `Inbox (Waiting on you)` as a primary top-level navigation target directly under the switcher so every item needing user attention across Threads/Factories is surfaced immediately without expanding tree branches.
   - Drive Inbox items, counts, and row badges exclusively from the backend's canonical 6-state `UserWorkStatus` (`working | waiting | needs_you | done | blocked | archived`) and closed `attentionKind` union:
     - `'question' | 'answered_question' | 'spec_review' | 'pr_review' | 'blocked' | 'failed'`
   - Zero duplicate client-side status enums or heuristic client-side status inference.
3. **Unified `New thread` action (`packages/patterns/src/NewThread.tsx`):**
   - Provide one primary `New thread` button/draft flow bound to the active Factory (Bot) and its immutable `Environment`.
   - Preserve real backend controls (`Model`, `Machine`, thread-scoped env vars, optional Task link) with zero inert toggles and zero client-side Q&A vs. coding mode switches (outcome triage stays server-side).
4. **Flat `Pinned` / `Recents` Thread List (`packages/patterns/src/SidebarThreadList.tsx`):**
   - Render a flat single-level Thread list scoped to the active Factory (Bot), organized into **`Pinned`** and **`Recents`** sections, with header `MenuRadioGroup` status filter over canonical 6-state `UserWorkStatus` and `@ui-sdk/react/menu` L2/L3 `⋯` row actions (Pin, Rename, Reparent to same-Environment Bot, Archive).
   - Remove 2-level Bot-node tree indentation, expand/collapse chevrons for Bot children, and separate "Standalone Threads" vs. "Bot Chats" buckets for new work.
5. **Single `WorkspaceTabBar` (`packages/patterns/src/WorkspaceTabBar.tsx`):**
   - Maintain one shared flat single-level dynamic `WorkspaceTabBar` across open Threads, Inbox, Planning/Directory, and Settings (distinct from fixed `@ui-sdk/react/tabs` inside contextual panels). Closing a tab never cancels backend execution.
6. **Unified `ThreadScreen` with Low-Latency Inline Q&A & In-Thread Worker Expansion (`packages/patterns/src/ThreadScreen.tsx`, `FactoryFlow.tsx`):**
   - Render both simple Q&A and full coding work inside one `ThreadScreen`:
     - **Inline Q&A (`outcome: 'answer'`):** Renders the Foreman's direct low-latency response inline (`completion: 'answered'`, 0 PR, visited-only `triage -> completed` without double-hop worker launch UI or loading-state flashes).
     - **Dynamic coding stages (`triage -> [spec] -> implement -> [review] -> handoff -> completed`, or `cancelled`):** Shows visited-only stage progress, persistent same-worker conversation continuity across questions/revisions, and **in-thread expandable worker execution blocks** (streaming tool calls, logs, diff/verification evidence, and handoff cards) using `@mikka/ui` `Collapsible` and semantic tokens — without navigating away or exposing internal `Run` identifiers as a user concept.

### 4. Phase 2B — Lightweight Blueprint Visualizer & Unified Workers Panel

1. **Blueprint Diagram / Definition Visualizer:**
   - Render a read-only/declarative visualizer for the active Factory's MIT Open Factory Spec (`v0.2.0`) aligned **Blueprint**, showing **Stages** (including bounded nested scopes), **natural-language semantic Transitions**, live stage counts, and **Human Gates** (`question`, `spec_review`, `pr_review`, with a jump action to `Inbox`).
   - Switch between **`Diagram`** and **`Definition`** (displaying server-rendered Blueprint YAML) using existing `@mikka/ui` primitives (`SegmentedControl`, `SectionTabs`, `SplitView`, `Button`) and semantic CSS tokens (light + dark mode, WCAG 2.2 AA contrast, keyboard navigation, reduced motion).
2. **Unified Workers Panel:**
   - Surface the active Factory's unified **Workers** (consolidating backend `factory_agent_profiles` and `eve_factory` stage roles — core built-in stage workers plus custom workers) in a single wired panel inside Settings (`agent` group) and linked from Blueprint stage config — showing each Worker's role, instructions, pinned Skills, routing, and enabled state using `@mikka/ui` controls with retry-stable `Idempotency-Key`, fail-closed reviewer isolation (`reviewer` locked to `isolated`), cloud-only `eve_factory` enforcement, zero Potemkin fields, and zero client-side permission fabrication.
3. **Strict Bundle Budget & Lazy-Loading Discipline:**
   - Both the Blueprint Visualizer and Unified Workers Panel MUST be route/surface-lazy-loaded via true `React.lazy()` + `Suspense` (zero dual static+dynamic imports).
   - **Zero heavyweight third-party graph/canvas/YAML dependencies** (no ReactFlow, Cytoscape, `js-yaml`, or competing design systems). Render Blueprint stages, nested scopes, and semantic transitions purely with `@mikka/ui` controls and existing Tailwind semantic utility classes (`0 B` new CSS) so production bundles stay strictly inside `scripts/budget.mjs` gzip ceilings (`web` JS <= 506,000 B, CSS <= 10,500 B; `catalog` JS <= 80,000 B, CSS <= 3,500 B) and pass `pnpm boundaries`, `pnpm anti-bloat`, and `pnpm build`.
   - Frontend remains a pure typed projection over backend Blueprint/Worker contracts — zero frontend-owned state machine execution or runtime orchestration.

## Verification & Acceptance

- Zod v4 schemas in `packages/client` parse canonical `UserWorkStatus`, `attentionKind`, Factory/Bot switcher payloads, and Phase 2B Blueprint/Worker responses once at the boundary.
- No fake data, empty handlers, or new polling (`lib/live/*` invalidation only).
- Full browser acceptance (`pnpm test:browser` + axe accessibility) at desktop (`1280px`) and narrow (`390px`) viewports in both light and dark themes, covering keyboard navigation, focus restoration, IME input, flat `Pinned` / `Recents`, `Inbox (Waiting on you)`, inline Q&A, in-thread worker expansion, and Phase 2B lazy-loaded Blueprint/Workers panels.
- `pnpm verify` (`lint`, `boundaries`, `anti-bloat`, `check`, `test`, `build` including `scripts/budget.mjs`) passes cleanly.
