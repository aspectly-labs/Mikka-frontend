# ADR 0003: One Factory = One Bot, Warp-Aligned Two-Column Chrome, `Bot Chat` & `Runs`, Live Steer + Split-Pane Sub-Workers, and `@xyflow/react` Blueprint UI (Option A)

- Date: 2026-12-28
- Status: Accepted (Product Owner Alex, 2026-12-28 14:17 PT; refined 2026-12-28)
- Scope: `aspectly-labs/Mikka-frontend` (sole active frontend; companion to backend ADR [`aspectly-labs/Mikka/docs/design/decisions/2026-12-28-1417-unify-bot-factory-flatten-tree.md`](https://github.com/aspectly-labs/Mikka/blob/main/docs/design/decisions/2026-12-28-1417-unify-bot-factory-flatten-tree.md))
- Supersedes in part: [ADR 0002](0002-capy-figma-warp-factory-and-stripe-standards.md) item 2 (Capy 2-level sidebar `Bot -> Thread` work tree) and item 6 (adds a separate lazy specialist chunk budget for `@xyflow/react` in `scripts/budget.mjs` while keeping core `web` JS/CSS ceilings unchanged)

## Context

ADR 0002 converged `Mikka-frontend` on Capy's visual craft, `@ui-sdk/react`, shadcn semantic CSS tokens, Modern Web Guidance, Warp Factory visited-only progression, and Stripe frontend engineering standards. However, retaining a 2-level `Bot -> Thread` sidebar work tree alongside unbounded `bot_home` mega-logs and orphan `bot_id = null` threads mixed Factory switching with work-item discovery, cluttered the sidebar with dense multi-line status noise, and forced users to wade through mixed worker logs inside Bot chats.

On 2026-12-28 14:17 PT, Alex approved **Option A** (**One Factory = One Bot bound 1:1 to One `Environment` + Foreman**), and on 2026-12-28 refined the product shell, interaction model, and Blueprint visualization stack:
1. **Warp-aligned two-column left chrome** (44px slim Icon Rail + inner Factory Sidebar),
2. **Dedicated Bot Dispatcher Chat (`Bot Chat`) as Factory default home** (fast inline Q&A + compact live status cards dispatching tracked work items into `Runs`),
3. **Dedicated `Runs` UI list/search page** (backed strictly by backend `threads` + `factory_tasks.threadId`) paired with **ultra-quiet single-line `Pinned` / `Recents`** in the sidebar,
4. **Work Item (`Runs`) main Foreman/Agent chat with live `Follow up` Steer composer + `Stop`** and **right-hand resizable Split Pane (`Worker run`)** for sub-worker transcripts, and
5. **Explicitly approved `@xyflow/react` (MIT)** as the lazy-loaded specialist graph engine for `FactoryBlueprintView` under a dedicated `scripts/rules.mjs` allowlist (`packages/patterns` only) and separate lazy specialist chunk budget in `scripts/budget.mjs`.

## Decisions

### 1. What stays in force from ADR 0001 and ADR 0002

All foundational engineering, visual, and protocol standards remain mandatory and unchanged:

- **Sole active frontend:** `aspectly-labs/Mikka-frontend` (`mikka-hosted-ui` and `MikkaUI` stay retired).
- **UI stack & tokens:** Vite, `@ui-sdk/react` single default generic interaction primitive system (no Base UI, Radix, or competing generic primitive), shadcn.io UI SDK-compatible component source, shadcn semantic CSS tokens (`packages/ui/src/theme.css`), `data-slot`, `flex`/`gap-*` (no `space-y-*`), and `size-*`.
- **Modern Web Guidance:** Modal `overscroll-behavior: contain` (backdrop `overflow: hidden; overscroll-behavior: contain`), `@ui-sdk/react/menu` L2/L3 nested submenus (`ArrowRight`/`ArrowLeft`/`Escape` one-level-at-a-time close, uniform leading icon slots, mobile-safe placement), and after-interaction `aria-invalid`.
- **Retained Capy / Figma surfaces:** Grouped 4-section L2/L3 Settings (个人 / 计算与环境 divider / Agent / 工作区) with live search and strictly wired L3 panels, flat single-level `WorkspaceTabBar`, capability-driven right `ContextPanel` rail, task detail, and concise zero-filler copy.
- **Stripe frontend engineering standards (`@mikka/client`):** `X-Mikka-Api-Version: 1`, intent-scoped `Idempotency-Key` on every mutating RPC/POST (reused across retries, rotated on edit), `X-Request-Id` propagation on `ApiError` with copyable Request ID + single-CTA recovery, and fail-closed HTTP `426` refresh handling.
- **Warp Factory visited-only progression:** Server-side triage, visited-only stage rendering, fail-closed GitHub write gating, and no auto-merge without explicit human consent.
- **Parse, Don't Validate & Anti-Bloat:** Parse external HTTP/RPC/WS payloads once at `packages/client` with Zod v4; keep `pnpm boundaries`, `pnpm anti-bloat` (production files `<= 450` LOC, functions `<= 120` LOC, nesting `<= 5`), and `scripts/budget.mjs` strictly green.

### 2. Domain convergence: Multiple Factories per Workspace, One Factory = One Bot + `Bot Chat` Dispatcher Home

- **1 Workspace -> Multiple Factories; 1 Factory = 1 Bot (bound 1:1 to 1 `Environment`):** Each Bot represents one Factory bound rigidly to its single immutable `Environment`, with its Eve-backed **Foreman** voice serving as the Factory's front door. "Coordinator" is only the initial display name of the first Bot, never a privileged role.
- **Dedicated Bot Dispatcher Chat (`Bot Chat`) as Factory default home:** Opening a Factory lands on its **`Bot Chat`** (`bot:<botId>`) dispatcher home:
  - Quick Q&A and lightweight questions answer **directly inline** (`outcome: 'answer'`, `completion: 'answered'`, 0 PR, `factoryOutcomeAllowsGitHubWrite('answer') === false`, visited-only `triage -> completed` with zero double-hop dispatch latency).
  - Engineering, research, and deliverable tasks dispatch tracked work items (`threads` + `factory_tasks.threadId`) and render **compact live status cards** inside `Bot Chat` (title, visited stage pill, semantic status, and jump action into **`Runs`** `thread:<threadId>`), keeping `Bot Chat` fast and uncluttered instead of an unbounded raw worker mega-log.
- **Backend domain stays strictly `threads` + `factory_tasks.threadId`:** Dispatched work items shown under the UI **`Runs`** navigation page are strictly backend `threads` linked via `factory_tasks.threadId`. Never resurrect retired `Run Chain` / `rootRunId` or legacy `Project`, never introduce a public `Run` domain model (`scripts/rules.mjs` `A03` continues to forbid `type Run`, `type Project`, `rootRunId`, `RunChain`), and never expose internal `agent_runs` execution IDs as user concepts.
- **Retire orphan `bot_id = null` creation; keep historical read compatibility:** Every newly created work Thread binds to its active Factory's Bot and inherits its immutable `Environment` (only `Model`, `Machine`, and thread-scoped env vars are overridable per Thread; Task attachment stays optional/secondary). Historical `bot_id = null` and `bot_home` rows returned by the backend during Expand–Migrate–Contract stay viewable read-only without reintroducing legacy creation paths.

### 3. Phase 1C — Two-Column Left Chrome, Dedicated `Runs`, Ultra-Quiet Sidebar & Live Steer + Split-Pane Sub-Workers

1. **Warp-Aligned Two-Column Left Chrome (`ApplicationShell.tsx`, `FactoryIconRail.tsx`, `NavigationSidebar.tsx`, `SidebarHeader.tsx`):**
   - **Far-left 44px slim Icon Rail (`FactoryIconRail.tsx`):**
     - Top group: Workspace menu trigger (Mikka logo button opening Workspace switcher dropdown), **`Home`** button (switches context to global **`Inbox / Waiting on you`**), individual **Factory avatars** (1 per Bot in workspace with active indicator and accessible label naming Bot + bound Environment; clicking opens that Factory's **`Bot Chat`** default home), and **`+ New factory`** button.
     - Bottom group: **Settings** gear icon and **Account** avatar menu (`Settings`, `Sign out`, WCAG 2.5.3 Label in Name).
   - **Inner Factory Sidebar (~220px):**
     - Single-line active context header (`<Factory Name>` or `Home`), `Search runs` trigger (opens `Runs` with search focus), and `Collapse sidebar` toggle.
     - Clean flat Factory nav list: **`Bot Chat`** (default active when entering a Factory), **`New run`**, **`Inbox`** (right-aligned non-overlapping count pill), **`Runs`**, **`Blueprint`**, **`Workers`**, **`Tasks`**, **`Pull requests`**, **`Automations`**, **`Environments`** (when on `Home`: global `Inbox` [default], `New run`, `Runs`, `Tasks`, `Pull requests`).
     - Completely retires the old 2-level `Bot -> Thread` work tree and expand/collapse Bot chevrons.
2. **Global `Inbox / Waiting on you` (`packages/patterns/src/Inbox.tsx`):**
   - Reachable immediately from `Home` on the Icon Rail and from `Inbox` in the inner sidebar so every item requiring human attention surfaces without expanding tree branches.
   - Driven exclusively by the backend's canonical 6-state `UserWorkStatus` (`working | waiting | needs_you | done | blocked | archived`) and closed `attentionKind` union (`'question' | 'answered_question' | 'spec_review' | 'pr_review' | 'blocked' | 'failed'`), with zero duplicate client-side status enums or heuristics.
3. **Dedicated Rich `Runs` Page (`Directory.tsx`, `DirectoryRow.tsx`) + Ultra-Quiet Sidebar `Pinned` / `Recents` (`SidebarThreadList.tsx`):**
   - **`Runs` list/search page (`Directory.tsx` / `DirectoryRow.tsx`):** Displays all dispatched work threads (`threads` + `factory_tasks.threadId`) with full bilingual copy (`en` + `zh-CN`), search input, canonical 6-state `UserWorkStatus` filter (`All`, `Working`, `Needs you`, `Waiting`, `Blocked`, `Done`, `Archived`), Factory scope indicator, semantic status icons & labels, Bot/Factory badges, PR metadata badges, relative timestamps, and `@ui-sdk/react/menu` L2/L3 `⋯` row actions.
   - **Ultra-quiet sidebar `Pinned` / `Recents` (`SidebarThreadList.tsx`):** Collapsible `Pinned` and `Recents` sections (`Recents` header keeps compact `+` and canonical 6-state `UserWorkStatus` filter popover). Each row renders **ONLY a Warp-style minimalist single-line truncated title**:
     - **NO** left colored status icon,
     - **NO** 2nd-line colored status text (`Working`, `Needs you`, `Waiting`, `Blocked`, `Done`),
     - **NO** relative timestamps (`14m`, `1h`),
     - **NO** inline pin icon on `Pinned` rows,
     - **ONLY** an ultra-quiet right-side indicator when `working` (subtle running dot/spinner) or unread (small unread dot); completed/read rows are pure clean single-line text, with hover/focus revealing the subtle `⋯` menu trigger.
4. **Work Item (`Runs`) Chat + Live `Follow up` Steer Composer + Right Split-Pane Sub-Worker Transcript (`ThreadScreen.tsx`, `FactoryFlow.tsx`, `ConversationPanes.tsx`, `ContextPanel.tsx`):**
   - **Main Foreman/Agent chat + live Steer + `Stop` (`ThreadScreen.tsx`):** Opening any dispatched Run shows its visited-only Warp Factory progression (`triage -> [spec] -> implement -> [review] -> handoff -> completed`, or `cancelled`), persistent same-worker conversation continuity, and a live **`Follow up` Steer composer** (remaining editable and submittable while active/working so users can steer mid-flight, preserving retry-stable `Idempotency-Key`) alongside a live **`Stop`** button (`api.stopThread`).
   - **Right-hand resizable Split Pane (`Worker run`) for sub-worker transcripts (`FactoryFlow.tsx`, `ConversationPanes.tsx`, `ContextPanel.tsx`):** Clicking any sub-worker step card (`Work steps`) inside the work item selects that step, auto-opens the right resizable Split Pane on desktop (or right-drawer `<Modal side="right">` on `<768px`), and renders the sub-worker's **`Worker run`** transcript (worker role, stage, semantic status pill, duration, harness/model metadata, attempt summary/verdict/failure reason, tool events, clickable Artifacts & safe HTTPS PR links) with a `← Inspector` back control switchable cleanly with **`Overview / Changes / Files / Sandbox`** tabs. Switching threads clears the selected sub-worker step automatically so state never leaks across work items.
   - **Single `WorkspaceTabBar` (`WorkspaceTabBar.tsx`):** One shared flat single-level dynamic `WorkspaceTabBar` across open `Bot Chat`, `Runs`, Work Items, `Inbox`, `Blueprint`, `Workers`, Planning, and Settings (distinct from fixed `@ui-sdk/react/tabs`). Closing a tab never cancels backend execution.

### 4. Phase 2B — Specialist `@xyflow/react` Blueprint Canvas & Unified Workers Panel

1. **Interactive Blueprint Canvas (`@xyflow/react`, MIT) & Definition Visualizer (`FactoryBlueprintView.tsx`, `BlueprintCanvas.tsx`, `BlueprintLayout.ts`, `BlueprintInspector.tsx`):**
   - On 2026-12-28, Alex explicitly approved **`@xyflow/react` (MIT)** as the **lazy-loaded specialist interactive graph engine** for `FactoryBlueprintView` (aligning with the public MIT Open Factory Spec `v0.2.0` and Warp Factories workflow visualization):
     - **Top-to-bottom deterministic DAG** (`BlueprintLayout.ts`) with **nested scope containers** (e.g., `Work` subflow container holding `Triage -> Plan -> Implement -> Review`) connecting `Research` through `Handoff` and `Completed`.
     - **Routed smooth edges with arrowheads** (`MarkerType.ArrowClosed`), including dedicated side-channel handles for bypass edges (`Triage -> Implement`, fast Q&A exit) and rework loopbacks (`Review -> Implement`) so edges never collide with the central spine.
     - **Live colored run tiles inside every stage node:** Custom semantic-token stage nodes render stage icon, title, live run count, assigned worker/human-gate indicator, and compact color-coded status square tiles (`bg-status-working`, `bg-status-attention`, `bg-destructive`, `bg-muted-foreground/40`) derived directly from real backend stage counts / runs.
     - **Interactive controls & inspector:** Pan/zoom/fit controls built with `@mikka/ui` `<Button>`s (zero raw `<button>` controls), top-left `Navigation map` tree popover (select + animated `fitView`), bottom-left human-review count bar linking to `Inbox`, `Diagram | Definition` switcher (with server-rendered YAML in `Definition` — zero client YAML parser dependency), and right-hand `BlueprintInspector` (`Overview` -> `Stage details` with `Config` / `Runs` tabs).
   - No competing generic UI primitive library (Radix, Base UI, Ark UI, Cytoscape, or external design system) is permitted; `@xyflow/react` is strictly scoped to the Blueprint graph canvas.
2. **Unified Workers Panel (`WorkersPanel.tsx`, `WorkerEditorPanel.tsx`):**
   - Surfaces the active Factory's unified **Workers** (consolidating backend `factory_agent_profiles` and `eve_factory` stage roles — core built-in stage workers plus custom workers) in a wired panel linked from Factory navigation, Settings (`agent` group), and Blueprint stage config — showing role, instructions, pinned Skills, routing, and enabled state using `@mikka/ui` controls with retry-stable `Idempotency-Key`, fail-closed reviewer isolation (`reviewer` locked to `isolated`), cloud-only `eve_factory` enforcement, zero Potemkin fields, and zero client-side permission fabrication.
3. **Governance Allowlist (`scripts/rules.mjs`) & Separate Lazy Specialist Chunk Budget (`scripts/budget.mjs`):**
   - **Exact version & license pinning:** `@xyflow/react` MUST be pinned to an exact `x.y.z` version in `packages/patterns/package.json` and `pnpm-lock.yaml` (no `^` range; `S02 pin`), with all transitive licenses verified in `scripts/policy.mjs`'s reviewed open-source license set (MIT / Apache-2.0 / BSD-3-Clause / ISC / MPL-2.0).
   - **`scripts/rules.mjs` allowlist (`packages/patterns` only):** Allowlist ONLY `'@xyflow/react'` and `'@xyflow/react/dist/style.css'` inside `layer === 'packages/patterns'` (never in `packages/ui`, `packages/client`, `packages/i18n`, `packages/contracts`, or `apps/web`). All other static rules (`U01`, `U02`, `U03`, `A01`–`A03`, `S01`–`S02` — including zero JSX `style={...}`, zero raw HTML `<button>` controls, and semantic token enforcement) stay 100% strict (node positions/dimensions pass through React Flow `Node[]`/`Edge[]` data objects, never JSX `style={...}`).
   - **`scripts/budget.mjs` separate lazy specialist chunk budget:** `FactoryBlueprintView` (and `WorkersPanel`) MUST be loaded via true `React.lazy()` + `Suspense` with zero dual static+dynamic imports so `apps/web`'s main entry chunk grows by **`0 B`**. Core web bundle ceilings stay strictly **`<= 506,000 B` gzip JS** and **`<= 10,500 B` gzip CSS** **unchanged** (`catalog` stays `<= 80,000 B` JS / `<= 3,500 B` CSS); the lazy Blueprint specialist chunk (`FactoryBlueprintView` + `@xyflow/react`) is measured and enforced under a **separate explicit lazy specialist chunk budget** in `scripts/budget.mjs`.
   - Frontend remains a pure typed projection over backend Blueprint/Worker contracts — zero frontend-owned state machine execution or runtime orchestration.

## Verification & Acceptance

- Zod v4 schemas in `packages/client` parse canonical `UserWorkStatus`, `attentionKind`, Factory/Bot payloads, `Bot Chat` dispatched status cards, sub-worker step details, and Phase 2B Blueprint/Worker responses once at the boundary.
- No fake data, empty handlers, or new polling (`lib/live/*` invalidation only).
- Full browser acceptance (`pnpm test:browser` + axe WCAG 2.2 AA accessibility) at desktop (`1280px`/`1440px`) and narrow (`390px`) viewports in both light and dark themes, covering keyboard navigation, focus restoration, IME input, 44px Icon Rail + inner Factory Sidebar, `Bot Chat` default home + compact dispatched status cards, dedicated `Runs` page + ultra-quiet single-line `Pinned` / `Recents`, `Inbox / Waiting on you`, live `Follow up` Steer + `Stop` + right Split-Pane `Worker run` transcript, and lazy-loaded `@xyflow/react` Blueprint canvas + Workers panels.
- `pnpm verify` (`lint`, `boundaries`, `anti-bloat`, `check`, `test`, `build` including `scripts/budget.mjs`) passes cleanly.
