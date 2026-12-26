# AGENTS.md — Mikka frontend development contract

Read [ARCHITECTURE.md](ARCHITECTURE.md), [DESIGN.md](DESIGN.md), [ADR 0001](docs/adr/0001-greenfield-ui-stack.md), [ADR 0002](docs/adr/0002-capy-figma-warp-factory-and-stripe-standards.md) and [quality-gates.md](docs/engineering/quality-gates.md) before changing this repository. These are the baseline for humans and coding agents.

## Non-negotiable decisions

- `aspectly-labs/Mikka-frontend` is the **sole active frontend** (`mikka-hosted-ui` and `MikkaUI` are retired). Greenfield public frontend: no legacy frontend compatibility, duplicate old implementations, legacy migrations of local UI state or workarounds that reintroduce deprecated concepts.
- Vite, UI SDK (`@ui-sdk/react`) single default generic interaction system, shadcn.io UI SDK-compatible component source, shadcn semantic CSS tokens, `data-slot` attributes, `flex`/`gap-*` (no `space-y-*`), and Modern Web Guidance patterns (modal `overscroll-behavior: contain`, L2/L3 nested submenus with `ArrowRight`/`ArrowLeft`/`Escape`, after-interaction `aria-invalid`). Do not switch to Base UI, Radix or another competing primitive.
- **Capy-first** interaction, Figma blueprint, and workspace layout (sidebar work tree, flat single-level tabs, right rail, grouped L2/L3 Settings, nested `⋯` menus, task detail) combined with **Warp Factory** (every Thread — including simple Q&A — converges into the Warp Factory flow, showing visited-only stages and skipping unneeded stages). LobeHub / T3 Code / Open Vetta are engineering references only. Do not install their design systems or copy proprietary assets.
- **Stripe frontend engineering standards** in `@mikka/client`: send `X-Mikka-Api-Version: 1` on requests and `Idempotency-Key` on every mutating RPC/POST (reused across retries of the same intent, rotated on input edit); propagate `X-Request-Id` on `ApiError` with copyable Request ID + single-CTA recovery; fail closed on HTTP `426` (`update_required` / `hosted_api_upgrade_required`) with a refresh CTA.
- One ApplicationShell, left NavigationSidebar, right ContextPanel, shared dynamic WorkspaceTabBar, fixed UI SDK Tabs, ThreadScreen, Composer, ModelPicker, MessageRenderer and command registry. Fixed Tabs and dynamic workspace tabs have different contracts; use one shared implementation of each pattern.
- Backend domain is Bot, Thread, Environment, plus auxiliary Task/Automation/PR/Artifact. No new legacy Project entity or public Run model; no Run Chain, root Run as Thread identity, or frontend-generated runtime orchestration.
- Bot uses Eve, retains coding ability but defaults to management/delegation; CC/Codex serve coding execution. One product contract; native harness differences stay at the adapter boundary. Bot VM future capability uses existing Environment/machine/Thread contracts.

## Before touching feature code

1. Read the linked product capability, approved design/state spec and canonical backend contract. If absent, resolve/document the gap; do not invent API or user-facing behavior.
2. Inspect the existing component catalog, official library/registry docs, dependencies, licenses, and mature reference implementations. Reuse first. Report why any new dependency or shared component is necessary and what alternatives were checked.
3. Plan scope, layer ownership, source-of-truth, acceptance cases, permission/denial paths, and responsive/keyboard behavior. Coordinate concurrent work to avoid overlap.
4. Verify the prerequisite foundation gates and reference vertical slice are accepted before broad business UI implementation. Foundation tasks and integration PoCs are allowed within their scope.
5. Only implement the approved scope. A changed framework, primitive, CSS token contract, domain identity, API or architectural boundary requires a new ADR and explicit approval. Do not reinterpret pending candidates as selected decisions.

## Rules while developing

- Import standard controls from the central UI layer; inspect registry source including transitive dependencies, token usage, API and licenses before installation. No shadow controls, unauthorized global CSS, arbitrary colors or no-restyle violations.
- Keep business state authoritative on backend; share a typed client and streaming/reconnect projection. Do not mirror server state into multiple local stores or implement a second Chat Runtime. Authorization cannot depend on frontend checks.
- No fake data as final integration, fake success, empty handlers, or unsupported actions presented as usable. Fixtures must be explicitly test-only.
- Minimize abstractions and dependencies. Professional specialist libraries are permitted after review; no unnecessary microfrontend/docking platform, custom UI engine or broad install of unneeded packages.
- Maintain public boundaries: no secret values, private hosted source, internal deployment credentials, real user data or unlicensed competitor screenshots.
- Do not modify gates, allowlists, expected snapshots or tests merely to make a change pass. Changes to governance require separate justified review.
- Continuously record unspecified taste and design decisions made during implementation—including alternatives considered and rationale—and present this decision list on delivery.

## Anti-bloat & boundary discipline

- **Parse, Don't Validate:** Parse external HTTP, RPC, WebSocket, and URL/storage payloads once at the `packages/client` boundary with Zod v4 into narrow discriminated unions (e.g. `ThreadChangesResult`, `ThreadGitStatus`). Components in `packages/patterns` and `packages/ui` consume those narrowed types directly without repeating redundant null/shape re-checks or defensive coercion wrappers.
- **Hard Boundaries (Keep) vs Speculative Defense (Ban):**
  - **Keep:** Auth/session expiry and scope isolation, Zod v4 boundary validation, Stripe API contract handling (`X-Mikka-Api-Version`, retry-stable `Idempotency-Key`, `X-Request-Id`, fail-closed HTTP `426`), explicit safe-URL/XSS guards, and real external I/O failure surfaces (`<Notice error retry />`).
  - **Ban:** Swallowing HTTP `5xx`/`401`/`403` or unexpected RPC failures as empty states (`null`/`[]`/`false`), empty `catch {}` or `.catch(() => null)` without a documented `// boundary-fallback: <reason>` (only explicit `packages/client` HTTP `404` mapping rethrowing all other errors may return `null`), speculative fallbacks for impossible internal states, and ungrounded compatibility shims. Every `fallback`, `retry`, or `compat` branch must name a real backend/browser contract and have a test exercising that trigger.
- **Mechanical AST Gate (`pnpm anti-bloat`):** Enforced in `pnpm verify` / CI via `scripts/anti-bloat.mjs` + shrink-only `scripts/anti-bloat-baseline.json`: production files `<= 450` lines, functions `<= 120` lines, control-flow nesting `<= 5`, and zero undocumented silent catches. Existing hotspots are shrink-only; never raise baseline caps to bypass refactoring.
- **Subtraction-First Blind Review Gate:** Independent reviewers must challenge every new defensive `if`, `catch`, `fallback`, `retry`, or `compat` branch with two questions: *"Can this actually trigger in production given upstream Zod/TS types?"* and *"What real backend/browser contract breaks if deleted?"* Flag untestable speculative defense or monolith growth as blocking.

## Acceptance

Follow [quality-gates.md](docs/engineering/quality-gates.md): isolated local/cloud environment (Medium default), local verification before review/CI; isolated PG17 if needed, no Neon previews, no paid-model calls for normal tests, no developer Mac build/browser/DB acceptance. CI comes last. No direct push to main, force push, workflow bypass or overwrite of others' changes. Documentation may use a normal docs-only PR without claiming application tests were run; respect required repository checks. Record results, blockers and limitations. Do not report implementation or merge completion without evidence.
