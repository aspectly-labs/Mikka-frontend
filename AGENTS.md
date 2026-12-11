# AGENTS.md — Mikka frontend development contract

Read [ARCHITECTURE.md](ARCHITECTURE.md), [DESIGN.md](DESIGN.md), [ADR 0001](docs/adr/0001-greenfield-ui-stack.md) and [quality-gates.md](docs/engineering/quality-gates.md) before changing this repository. These are the baseline for humans and coding agents. They do not imply that any executable gate or dependency is already installed.

## Non-negotiable decisions

- Greenfield public frontend. No old frontend compatibility, duplicate old implementations, legacy migrations of local UI state or workarounds that reintroduce deprecated concepts.
- Vite, UI SDK single default generic interaction system, shadcn.io UI SDK-compatible component source, shadcn semantic CSS tokens. Official shadcn/ui native UI SDK variants may be used when verified. Do not switch to Base UI, Radix or another competing primitive, even as an automatic registry fallback.
- LobeHub-first interaction and workspace layout; Capy complementary for agent flows. T3 Code / Open Vetta engineering references only. Do not install their whole design systems or copy proprietary assets.
- One ApplicationShell, left NavigationSidebar, right ContextPanel, shared dynamic WorkspaceTabBar (where required), ThreadScreen, Composer, ModelPicker, MessageRenderer and command registry. Fixed Tabs and dynamic workspace tabs have different contracts; use one shared implementation of each pattern, not separate per-feature systems.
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

## Acceptance

Follow [quality-gates.md](docs/engineering/quality-gates.md): isolated local/cloud environment (Medium default), local verification before review/CI; isolated PG17 if needed, no Neon previews, no paid-model calls for normal tests, no developer Mac build/browser/DB acceptance. CI comes last. No direct push to main, force push, workflow bypass or overwrite of others' changes. Documentation may use a normal docs-only PR without claiming application tests were run; respect required repository checks. Record results, blockers and limitations. Do not report implementation or merge completion without evidence.
