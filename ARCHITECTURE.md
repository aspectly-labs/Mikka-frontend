# Frontend architecture baseline

Status: active baseline (updated 2026-12-28 under [ADR 0003](docs/adr/0003-one-factory-bot-flat-threads-blueprint.md); `Mikka-frontend` is the sole active frontend).
Read [ADR 0001](docs/adr/0001-greenfield-ui-stack.md), [ADR 0002](docs/adr/0002-capy-figma-warp-factory-and-stripe-standards.md), [ADR 0003](docs/adr/0003-one-factory-bot-flat-threads-blueprint.md), [DESIGN.md](DESIGN.md) and [engineering gates](docs/engineering/quality-gates.md).

## 1. Scope and boundaries

- [ADR 0006](docs/adr/0006-blueprint-worker-accounts.md) keeps Bot and New chat on the same Blueprint. Each assigned Worker uses the admitted account through retries and requires an explicit choice to change billing source.

- [ADR 0005](docs/adr/0005-sign-in-before-work.md) requires sign-in before any workspace, model selection, harness setup or Factory action, including on a personal device.

- Greenfield frontend. No compatibility with the old frontend's component APIs, routes, layout state, local caches, style system, or historical shims. Old code may be consulted as requirements evidence, not copied as architecture. No dual frontend implementation or transition layer. This does not authorize deleting historical repositories or data.
- Independently buildable and deployable Vite frontend; the existing backend owns domain logic, durable execution, permissions, resources, storage and billing. No server source, private infrastructure configuration, DB access or secret keys in browser code.
- The frontend consumes only a versioned, public API/event contract and a typed client. Contract discovery and actual backend behavior are required before integration; do not invent endpoints, payloads, capabilities, or mock success. Request upstream changes if the current interface conflicts with the approved domain. See [Mikka #4066](https://github.com/aspectly-labs/Mikka/issues/4066).
- A new frontend has no legacy frontend compatibility obligation. New release and contract compatibility policies, supported CLI/daemon consumers, and safe deployment/data recovery still matter.

## 2. Product domain (follow backend ADR; not a new backend model)

Canonical backend references: [Unify Bot & Factory and flatten sidebar tree (Option A)](https://github.com/aspectly-labs/Mikka/blob/main/docs/design/decisions/2026-12-28-1417-unify-bot-factory-flatten-tree.md), [One Bot model](https://github.com/aspectly-labs/Mikka/blob/main/docs/design/decisions/2026-12-17-1800-one-bot-model.md), [Product architecture subtraction](https://github.com/aspectly-labs/Mikka/blob/main/docs/design/decisions/2026-12-06-1325-product-architecture-subtraction.md) and [#4066](https://github.com/aspectly-labs/Mikka/issues/4066).

| Object | Semantics |
| --- | --- |
| Workspace | Membership, scope and authorization boundary; supports multiple Factories |
| Bot | One **Factory** (rigidly bound 1:1 to one `Environment`) + its **Foreman** front-door voice with a single default **`Bot Chat`** dispatcher home (quick Q&A inline; work dispatches tracked Threads with compact live `Dispatched thread` status cards offering `Open thread`) |
| Thread | The single user-facing execution concept: first-class durable tracked work and conversation container (`threads` + `factory_tasks.threadId`) owned by its Factory's Bot and surfaced in the unified **`Threads`** directory (`All \| Pull requests` tab) and ultra-quiet single-line sidebar `Pinned`/`Recents` (no Task required; no new orphan `bot_id = null` standalone Threads) |
| Environment | Sole runtime resource configuration: repositories, setup, credentials scope, variables, defaults (configured in `Settings → Cloud environments` + `Bot Chat` right-rail Environment card) |
| Task, Automation, PR, Artifact | Auxiliary product capabilities, not mandatory wrappers around a Thread |
| Run *(internal execution ledger)* | Strictly internal execution/ledger record (`agent_runs`) owned by Thread; **never** exposed to end users as `Run`, `Runs`, `New run`, or `Work item` and never a public domain entity (`type Run` stays prohibited by `scripts/rules.mjs` `A03`). All UI surfaces use **`Thread` / `Threads`** and **`Step details`** (`WorkerStepPane`) |
| Project | Retired Mikka domain entity; no UI, routes, DTOs, state, adapters or compatibility mappings for it |

One Workspace supports multiple Factories; every Bot binds rigidly 1:1 to one Environment ("Coordinator" is only the initial display name of the first Bot, never a workspace-level exception). Opening a Factory lands on its single default **`Bot Chat`** dispatcher home; every newly created work Thread binds to its active Factory's Bot and inherits its immutable Environment (only `Model`, `Machine`, and thread-scoped env vars are overridable per Thread). Same-Environment Bot-to-Bot reparenting is allowed subject to authorization; cross-Environment reparenting, detaching into an orphan `bot_id = null` state, and reparenting `bot_home` threads are forbidden. Historical `bot_id = null` and `bot_home` rows remain read-compatible when returned by the backend. A Task must not be required to start or continue a Thread.

No new frontend use of rootRunId as Thread identity, recursive Run Chain, `type Run` domain models, or runId as the ordinary conversation target. Execution identifiers may be carried for precise cancellation, reconciliation and diagnostics where the canonical API requires them. Run/Turn/Attempt mappings are provider-specific until the backend contract settles them; no new frontend-owned execution entities.

## 3. Multiple harnesses, one product contract

Keep Eve for Bot/Foreman front-door interaction in `Bot Chat` (low-latency inline Q&A + tracked dispatch cards) and durable orchestration; keep coding Workers / Claude Code / Codex for specialized coding execution. This is a deliberate role split, not a reason to implement separate products.

- Bot remains capable of direct coding on explicit user direction and authorized tools/resources, while defaulting to inline Q&A, triage, tracked dispatch into **Threads**, supervision, and verification handoff. Future optional Bot VM is a capability, not a new product entity or a requirement to provision machines now.
- Prefer on-demand machine lifecycle and isolation of writable workspaces. Never infer capabilities or permissions just from a harness name. Backend enforces authority.
- Shared `BotChat` (single default Factory dispatcher home), `ThreadScreen` (tracked Threads with live `Follow up` Steer composer + `Stop`), and right Split-Pane `ContextPanel` (`Step details` sub-worker transcript via `WorkerStepPane`, switchable with `Overview / Changes / Files / Sandbox`), all consuming one canonical message/status/attention/usage/control projection; adapt native provider events at the client boundary where necessary. Preserve genuine provider-specific capabilities without fabricating unsupported operations.
- Eve/native harnesses and backend Blueprint orchestration retain execution and recovery ownership; frontend must not implement a replacement orchestration engine.

## 4. Proposed source layout and dependency direction

Use a simple Vite application initially; the following logical boundaries may be directories rather than independently published packages. No microfrontend or new monorepo tooling solely for appearance.

    src/
      app/                 # bootstrap, providers, router, application shell
      features/            # thread, bot, environment, tasks, settings, etc.
      patterns/            # shared product interaction components
      ui/                  # approved reusable components and primitives
      styles/              # canonical theme, tokens, base CSS
      client/              # API, auth, event transport, cache/reconciliation
      contracts/           # public generated/imported schema and types
      shared/              # genuinely domain-neutral utilities
    docs/
    tests/

Allowed dependency direction: app -> features -> patterns -> ui -> approved primitives/styles. Features use client/contracts through public interfaces; client depends on contracts, not UI. Shared utilities must not reach up into features. Patterns should consume explicit view props/actions or public typed interfaces; do not hide business mutations in generic UI. Composition, not speculative abstraction. Feature-to-feature access only through defined public interfaces; no deep imports or cycles. Contracts are derived from the canonical backend, not handwritten guesses.

## 5. State ownership

| State | Owner |
| --- | --- |
| Durable Thread, message history, execution, permissions, machine state | Backend authoritative; client projection/cache only |
| Server query/cache | TanStack Query (baseline candidate); scoped keys, explicit invalidation |
| Navigation, deep links and shareable filters | TanStack Router (baseline candidate); URL is authoritative |
| Live execution events, resume cursor, deduplication, reconciliation | Shared client runtime |
| Workspace tab selection, tab order, panel layout, local preferences | Single scoped client UI store; exact store chosen in Phase 0 |
| Forms | TanStack Form where appropriate |
| Local transient component state | React state |

Never duplicate an authoritative message or execution store in the chat renderer. Handle reconnect, reload, missed/duplicate/out-of-order events, stale snapshots, concurrent sessions, queued messages, Stop vs confirmed cancellation, and authorization revocation. Scope caches and events by user/workspace/thread and purge or revalidate on scope change. Hidden tabs must not create duplicate streams or background resource sessions. Closing a UI tab is not equivalent to cancelling a backend task.

## 6. Shell and product patterns

One ApplicationShell, far-left 44px `FactoryIconRail`, inner `NavigationSidebar`, right `ContextPanel`, `BotChat`, `ThreadScreen`, `Composer`, `MessageRenderer`, `ModelPicker`, command registry and theme contract. Under [ADR 0003](docs/adr/0003-one-factory-bot-flat-threads-blueprint.md) (IA subtraction refined 2026-12-28 18:28 PT), the left chrome uses a **Warp-aligned two-column layout**: a **44px slim Icon Rail** (Workspace menu, `Home` -> global `Inbox / Waiting on you`, individual Factory avatars opening each Factory's `Bot Chat` home, `+ New factory`, Settings/Account) paired with a minimal **5-item Factory Sidebar** (**`Bot Chat`** [default], **`Inbox`**, **`Threads`** [unified directory with `All | Pull requests` tab, `Search threads`, `+ New thread`], **`Blueprint`** [with inline `Configure workers` link], **`Automations`**) and **2-item global `Home` Sidebar** (**`Inbox`** [default], **`Threads`** [`All | Pull requests` tab]), followed by ultra-quiet collapsible **`Pinned` / `Recents`** showing **only minimalist single-line truncated titles** (no 2nd-line status text, no left colored status icon, no timestamps, no inline pin icon — only subtle right-side running or unread dot; direct thread creation via `Recents +`, `⌘N`, or `Threads` `+ New thread`). `New run`, `Tasks`, `Environments`, `Workers`, and `Pull requests` are removed from primary sidebar navigation (`Environments` lives in `Settings → Cloud environments` + `Bot Chat` right-rail Environment card; `Workers` lives in `Settings → Agent → Workers` + `Blueprint` inline `Configure workers`; `Pull requests` is a tab inside `Threads`; simple primary flow: `Bot Chat → Thread → Inbox → PR`). Dispatched threads (`threads` + `factory_tasks.threadId`) live in the unified **`Threads`** list/search page (rich canonical 6-state `UserWorkStatus` + `attentionKind`: `question | answered_question | spec_review | pr_review | blocked | failed`, filters, PR badges, timestamps — zero user-facing `Run`/`New run`/`Work item` copy), and opening any Thread renders its main Foreman/Agent chat with live **`Follow up` Steer composer + `Stop`** plus clickable sub-worker `Work steps` cards opening transcripts in the right resizable Split Pane (**`Step details`** via `WorkerStepPane`, switchable with **`Overview / Changes / Files / Sandbox`**). Phase 2B adds a lazy-loaded interactive Blueprint Visualizer using Alex-approved **`@xyflow/react` (MIT)** (`scripts/rules.mjs` `packages/patterns`-only allowlist + separate lazy specialist chunk budget in `scripts/budget.mjs`; `3 threads` / `1 thread` stage badges and `Threads` inspector tab) and a unified Workers panel in `Settings → Agent → Workers`. Retain **Capy / Figma** visual craft, grouped L2/L3 Settings, nested `⋯` menus, flat single-level `WorkspaceTabBar`, right rail, and **Warp Factory** visited-only stage progression. See [ADR 0002](docs/adr/0002-capy-figma-warp-factory-and-stripe-standards.md), [ADR 0003](docs/adr/0003-one-factory-bot-flat-threads-blueprint.md), and [DESIGN.md](DESIGN.md). Right-panel capabilities are based on actual available resources, permissions and capabilities (not hardcoded by harness). Tab lifecycle, layout, selection and visibility belong to the shell's UI state, not execution state.

## 7. Contract-first and quality strategy

- Define versioned API/event/SDK sources and error/authorization contracts (`X-Mikka-Api-Version: 1`, `Idempotency-Key` on mutating RPC/POST requests reused across retries and rotated on input edits, `X-Request-Id` propagation on `ApiError`, fail-closed HTTP `426` upgrade handling). No frontend dependency on obsolete Project/Run Chain paths or orphan `bot_id = null` thread creation.
- Map each feature to backend capability, canonical contract, screens/states and acceptance tests before development. Unavailable backend features must be marked unavailable, never deceptively implemented.
- First working vertical slice: open a Factory's `Bot Chat` home (verify fast inline Q&A + compact `Dispatched thread` status card with `Open thread`), open a dispatched Thread from `Bot Chat` or `Threads` (`All | Pull requests` tab), stream actual events from a deterministic test harness, live Steer (`Follow up`) + `Stop`, inspect a sub-worker `Work steps` transcript in the right Split Pane (`Step details`), and verify reconnect/persist/reload alongside a capability-driven right panel. No paid-model calls in routine tests.
- Define performance budgets for the web app, lazy Blueprint canvas and component catalog in [the build check](scripts/budget.mjs), security boundaries, accessible keyboard behavior, test fixtures, observability and release/rollback procedure before feature scale-out. See [quality gates](docs/engineering/quality-gates.md).
