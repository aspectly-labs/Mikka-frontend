# ADR 0001: Greenfield frontend and single UI primitive system

- Date: 2026-12-10
- Status: Superseded in part by [ADR 0002](0002-capy-figma-warp-factory-and-stripe-standards.md) (UX reference hierarchy changed from LobeHub-first to Capy-first + Warp Factory + Stripe frontend standards; Vite, UI SDK single primitive system, shadcn semantic CSS tokens, and backend Bot/Thread/Environment domain remain in force)
- Scope: Mikka-frontend only

## Decisions confirmed by the product owner

1. This public repository is the sole new frontend development line. Start from scratch; no legacy frontend compatibility or migration layer.
2. Build with **Vite**.
3. Use **UI SDK** as the single default generic interaction primitive system.
4. Use **shadcn.io** as an approved component source, selecting UI SDK-native components. Retain the shadcn semantic CSS-variable convention. shadcn.io is a third-party registry; official shadcn/ui and its CLI are distinct projects. Use their UI SDK variants for standard controls when available and verified.
5. *(Superseded by [ADR 0002](0002-capy-figma-warp-factory-and-stripe-standards.md))* Prefer **LobeHub's experience** over T3 Code for tabs, sidebars and workspace interactions. Capy remains a reference for agent product flows and design research. This does not select LobeHub's primitive, style, or state libraries.
6. Keep the existing backend independent. Follow its canonical Bot/Thread/Environment domain; no legacy Project or user-facing Run. Keep Eve for Bot, CC/Codex for coding work, with a shared product contract. Bot retains direct coding capability on explicit request; optional Bot VM is a future feature.

## Working technical baseline

| Area | Direction |
| --- | --- |
| Language and rendering | React + TypeScript strict |
| Build | Vite |
| Interaction | UI SDK, exact compatible version pinned after PoC |
| Components | shadcn.io UI SDK variants; official shadcn/ui UI SDK variants when applicable |
| CSS | Tailwind CSS v4 and one shadcn semantic token contract |
| Routing | TanStack Router |
| Server state | TanStack Query |
| Forms | TanStack Form |
| Large lists and tables | TanStack Virtual / Table when needed |
| Hotkeys and parsing | Evaluate relevant TanStack libraries against actual needs; verify official package and stable APIs |
| Rich-text editing | Plate candidate for genuine editing requirements, not a mandatory chat renderer |
| Package manager | pnpm, pinned lockfile |
| Chat | Native UI SDK-compatible source and one Mikka ThreadScreen; component selection/adapter PoC pending |
| Testing/governance | Vitest, Playwright, Storybook or equivalent, one supported linter, dependency-boundary checks |

Items in the working baseline are implementation directions from prior planning; do not install every package preemptively. In Phase 0 verify current package names, licensing, supported versions, framework interoperability and actual need. A major departure from the confirmed direction requires an explicit ADR and product-owner approval.

## Rejected or superseded for the new frontend

- Base UI as the default foundation: superseded by the UI SDK decision.
- Adopting assistant-ui / coss ui wholesale: not justified without verified native UI SDK compatibility. No silent fallback to their Base UI or Radix variants.
- Multiple generic primitive libraries or parallel CSS standards: rejected.
- T3 Code as the primary UX reference: superseded by LobeHub-first. Its architecture may still inform the implementation.
- Old frontend reuse/compatibility: rejected.
- Building a new general UI toolkit, full docking system or orchestration runtime without demonstrated need: rejected.

## Pending decisions (not approved defaults)

- Final CSS theme/preset, density, typography and icon system. VTRON and Mira/Nova are candidates, not final selections.
- Exact AI Chat/Composer/Markdown/Diff/Terminal components, tab drag implementation, store and event adapters. Assess native UI SDK support and specialist libraries; do not invent a second state authority.
- Exact API/event transport, authentication integration, and generated client distribution based on the current backend contract.
- Exact directory/package granularity, supported client platforms, performance budgets, accessibility and release environment configuration. Follow architecture and acceptance guidelines.

## Proof before broad implementation

Use an isolated clean Vite PoC to install representative UI SDK-compatible standard controls plus the candidate Composer and tab surface. Record the transitive dependency graph, source/license provenance, token coverage, accessibility and interaction tests. Verify slash commands, mentions, IME, streaming, resizing, overflow, focus and theme switching. Then integrate one end-to-end Thread flow against the real isolated backend. Do not switch primitives or quietly admit alternatives if a candidate is missing or fails; raise the decision with evidence.

Useful primary references: [UI SDK](https://ui-sdk.dev/), [shadcn.io](https://www.shadcn.io/ui/ui-sdk), [official shadcn theming](https://ui.shadcn.com/docs/theming), [LobeHub](https://github.com/lobehub/lobehub), [Vite](https://vite.dev/), [backend ADR](https://github.com/aspectly-labs/Mikka/blob/main/docs/design/decisions/2026-12-06-1325-product-architecture-subtraction.md).

This ADR does not claim that any library has been installed or validated in the repository.
