# Frontend architecture baseline

Status: active baseline (updated 2026-12-28 under [ADR 0003](docs/adr/0003-one-factory-bot-flat-threads-blueprint.md); `Mikka-frontend` is the sole active frontend).
Read [ADR 0001](docs/adr/0001-greenfield-ui-stack.md), [ADR 0002](docs/adr/0002-capy-figma-warp-factory-and-stripe-standards.md), [ADR 0003](docs/adr/0003-one-factory-bot-flat-threads-blueprint.md), [DESIGN.md](DESIGN.md) and [engineering gates](docs/engineering/quality-gates.md).

## 1. Scope and boundaries

- Greenfield frontend. No compatibility with the old frontend's component APIs, routes, layout state, local caches, style system, or historical shims. Old code may be consulted as requirements evidence, not copied as architecture. No dual frontend implementation or transition layer. This does not authorize deleting historical repositories or data.
- Independently buildable and deployable Vite frontend; the existing backend owns domain logic, durable execution, permissions, resources, storage and billing. No server source, private infrastructure configuration, DB access or secret keys in browser code.
- The frontend consumes only a versioned, public API/event contract and a typed client. Contract discovery and actual backend behavior are required before integration; do not invent endpoints, payloads, capabilities, or mock success. Request upstream changes if the current interface conflicts with the approved domain. See [Mikka #4066](https://github.com/aspectly-labs/Mikka/issues/4066).
- A new frontend has no legacy frontend compatibility obligation. New release and contract compatibility policies, supported CLI/daemon consumers, and safe deployment/data recovery still matter.

## 2. Product domain (follow backend ADR; not a new backend model)

Canonical backend references: [Unify Bot & Factory and flatten sidebar tree (Option A)](https://github.com/aspectly-labs/Mikka/blob/main/docs/design/decisions/2026-12-28-1417-unify-bot-factory-flatten-tree.md), [One Bot model](https://github.com/aspectly-labs/Mikka/blob/main/docs/design/decisions/2026-12-17-1800-one-bot-model.md), [Product architecture subtraction](https://github.com/aspectly-labs/Mikka/blob/main/docs/design/decisions/2026-12-06-1325-product-architecture-subtraction.md) and [#4066](https://github.com/aspectly-labs/Mikka/issues/4066).

| Object | Semantics |
| --- | --- |
| Workspace | Membership, scope and authorization boundary |
| Bot | One **Factory** (rigidly bound to one `Environment`) + its **Foreman** front-door voice; triages requests, answers simple Q&A inline, and orchestrates dynamic coding stages |
| Thread | First-class durable unified Work Item and conversation identity owned by its Factory's Bot (no Task required; no new orphan `bot_id = null` standalone Threads or `bot_home` vs. `WorkThread` split) |
| Environment | Sole runtime resource configuration: repositories, setup, credentials scope, variables, defaults |
| Task, Automation, PR, Artifact | Auxiliary product capabilities, not mandatory wrappers around a Thread |
| Run | Internal execution/ledger record owned by Thread; not a separate user-facing product object |
| Project | Retired Mikka domain entity; no UI, routes, DTOs, state, adapters or compatibility mappings for it |

Every Bot binds rigidly to one Environment; "Coordinator" is only the initial display name of the first Bot, never a workspace-level exception. Every new Thread binds to the active Factory's Bot and inherits its immutable Environment (only `Model`, `Machine`, and thread-scoped env vars are overridable per Thread). Same-Environment Bot-to-Bot reparenting is allowed subject to authorization; cross-Environment reparenting, detaching into an orphan `bot_id = null` state, and reparenting historical `bot_home` threads are forbidden. Historical `bot_id = null` and `bot_home` rows remain read-compatible when returned by the backend. A Task must not be required to start or continue a Thread.

No new frontend use of rootRunId as Thread identity, recursive Run Chain, or runId as the ordinary conversation target. Execution identifiers may be carried for precise cancellation, reconciliation and diagnostics where the canonical API requires them. Run/Turn/Attempt mappings are provider-specific until the backend contract settles them; no new frontend-owned execution entities.

## 3. Multiple harnesses, one product contract

Keep Eve for Bot/Foreman front-door interaction, low-latency inline Q&A, and durable orchestration; keep coding Workers / Claude Code / Codex for specialized coding execution. This is a deliberate role split, not a reason to implement separate products.

- Bot remains capable of direct coding on explicit user direction and authorized tools/resources, while defaulting to inline Q&A, triage, orchestration, supervision, and verification handoff. Future optional Bot VM is a capability, not a new product entity or a requirement to provision machines now.
- Prefer on-demand machine lifecycle and isolation of writable workspaces. Never infer capabilities or permissions just from a harness name. Backend enforces authority.
- One `ThreadScreen` and canonical message/status/attention/usage/control projection across all unified Factory Threads (plus read-only compatibility for historical `bot_home` / `bot_id = null` rows), with same-worker persistent conversations and in-thread worker expansion; adapt native provider events at the client boundary where necessary. Preserve genuine provider-specific capabilities without fabricating unsupported operations.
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

One ApplicationShell, NavigationSidebar, ContextPanel, ThreadScreen, Composer, MessageRenderer, ModelPicker, command registry and theme contract. Share these across every unified Factory Thread (and read-only historical `bot_home` / `bot_id = null` views). Under [ADR 0003](docs/adr/0003-one-factory-bot-flat-threads-blueprint.md), the left sidebar uses a top Workspace / Factory (Bot) switcher, `Inbox (Waiting on you)`, unified `New thread`, and flat `Pinned` / `Recents` driven by canonical 6-state `UserWorkStatus` + `attentionKind` (`question | answered_question | spec_review | pr_review | blocked | failed`), retiring the 2-level `Bot -> Thread` work tree while retaining **Capy / Figma** visual craft, grouped L2/L3 Settings, nested `⋯` menus, flat single-level `WorkspaceTabBar`, right rail, and **Warp Factory** visited-only stage progression (low-latency inline Q&A + dynamic coding stages with same-worker persistent conversations and in-thread worker expansion). Phase 2B adds a lazy-loaded, lightweight Blueprint Diagram/Definition visualizer (MIT Open Factory Spec `v0.2.0`) and unified Workers panel within bundle budgets. See [ADR 0002](docs/adr/0002-capy-figma-warp-factory-and-stripe-standards.md), [ADR 0003](docs/adr/0003-one-factory-bot-flat-threads-blueprint.md), and [DESIGN.md](DESIGN.md). Right-panel capabilities are based on actual available resources, permissions and capabilities (not hardcoded by harness). Tab lifecycle, layout, selection and visibility belong to the shell's UI state, not execution state.

## 7. Contract-first and quality strategy

- Define versioned API/event/SDK sources and error/authorization contracts (`X-Mikka-Api-Version: 1`, `Idempotency-Key` on mutating RPC/POST requests reused across retries and rotated on input edits, `X-Request-Id` propagation on `ApiError`, fail-closed HTTP `426` upgrade handling). No frontend dependency on obsolete Project/Run Chain paths or orphan `bot_id = null` thread creation.
- Map each feature to backend capability, canonical contract, screens/states and acceptance tests before development. Unavailable backend features must be marked unavailable, never deceptively implemented.
- First working vertical slice: create/open a unified Factory Thread, submit message, verify fast inline Q&A and dynamic stage execution streaming actual events from a deterministic test harness, in-thread worker expansion, stop/reconnect and persist/reload from the isolated real backend alongside a capability-driven right panel. No paid-model calls in routine tests.
- Define performance budgets, security boundaries, accessible keyboard behavior, test fixtures, observability and release/rollback procedure before feature scale-out. See [quality gates](docs/engineering/quality-gates.md).
