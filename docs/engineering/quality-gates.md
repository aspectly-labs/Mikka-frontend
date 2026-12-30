# Frontend engineering foundation and quality gates

The target gates below apply throughout delivery. See [automation coverage](#automation-coverage) for current evidence and gaps.

## Development phases

| Phase | Deliverables and exit criteria |
| --- | --- |
| 0A: architecture/product | Approved architecture and ADR; canonical backend capability, API/event contract and domain audit; route/navigation and screen-state matrix; license/security policy |
| 0B: design and engineering (parallel) | LobeHub/Capy-informed design specs, exact theme and component catalog; clean Vite/React/TS bootstrap, pinned toolchain, UI SDK PoC, fixtures and executable architecture checks |
| 1: client and reference slice | Typed client and shared streaming/reconnect path; approved UI foundation; real isolated end-to-end Thread flow including Bot home/work Thread; reference Chat and Settings UI |
| 2: feature delivery | Only after foundation and reference slice pass; independent work by approved modules, with feature/contract/test coverage |
| 3: release | Full local acceptance, review, required CI, normal merge, post-merge verification and safe deployment/rollback |

Design research and backend/contract audit can proceed concurrently. Do not block necessary PoCs, but prohibit broad feature development until the architecture, design and core gates are accepted.

## Required machine-enforced checks

Use existing tools rather than a bespoke governance platform. Examples: TypeScript, ESLint/Oxlint, dependency-cruiser, package exports if applicable, Vitest, Playwright, Storybook, axe, GitHub rulesets. Pick one supported primary lint tool and one authoritative command sequence. The concrete tools/scripts and negative fixtures must be implemented during foundation.

| ID | Check | Fail condition |
| --- | --- | --- |
| A01 | Dependency graph | Forbidden layer or cross-feature deep import, cycles, UI dependence in client/contracts |
| A02 | API boundary | Feature directly accesses business transport bypassing client; backend internal/server-only modules in browser |
| A03 | Product domain | Legacy Mikka Project resource, user-facing Run, rootRunId thread identity or obsolete Run Chain contract introduced. External GitHub/cloud projects and historical reference docs are not prohibited terms. |
| A04 | Contract integrity | API/event schema or generated client drifts from canonical published version; unsupported capability represented as available |
| U01 | UI primitive/registry admission | Unapproved direct/transitive generic UI dependency; Base UI/Radix fallback, second global design system, unreviewed copied registry code |
| U02 | Tokens and variants | Unapproved hardcoded visual values or feature-level restyling of standard controls. Explicit reviewed exceptions for genuine layout, charts, code and other specialized rendering only. |
| U03 | Single implementation | Duplicate shell, sidebar, context panel, ThreadScreen, Composer, command registry, model picker, tab pattern or generic control. Enforce ownership/export/import rules plus review for semantic duplication. |
| U04 | Behavior | Keyboard/focus/ARIA, IME, resizing, overflow, reduced motion, contrast and responsive checks fail |
| U05 | Visual regression | Unapproved change to accepted component and feature baselines |
| S01 | Security | Credentials/private data/server modules in public bundle, unsafe HTML/Markdown/URL/file render paths, unauthorized resource access |
| S02 | Dependencies | Unreviewed packages/registry sources, incompatible license, missing attribution or vulnerable dependency under policy |
| R01 | Runtime | Duplicate delivery, incorrect stop/retry/reconnect, loss of Thread state, cross-scope leakage, unbounded renderer resources |
| R02 | Independent build | Frontend fails clean install, types, lint, unit/component/integration checks, production build or browser startup |
| R03 | `pnpm build` runs [the size check](../../scripts/budget.mjs). It gzips each file and sums the bytes by app and file type. The web total includes lazy chunks except the separately measured Blueprint canvas. Splitting files cannot bypass the limits. | Maximum gzip bytes for JS and CSS respectively are [732,000 and 29,000 for web](../adr/0004-agent-conversation.md), with a separate 430,000 JS cap for the requested entry and module preloads, 98,000 and 3,700 for Blueprint, and 155,000 and 6,500 for the component catalog. Review load and long-thread budgets in #11 |
| G01 | Gate integrity | Agent weakens rules, deletes failing tests, adds broad ignores, modifies expected snapshots or baselines without authorized review |

No grandfathered baseline for this greenfield codebase. Add failure fixtures proving critical lint, dependency, contract and security rules reject violations; do not confuse written guidelines with an automated gate. Semantic design quality and architectural necessity still require review. Protect architecture/lockfiles, gate definitions, workflows, baseline images and approval paths. Never bypass a required check.

## Automation coverage

Run [the full suite](../../CONTRIBUTING.md) with `pnpm run ci`. The commands below are focused diagnostics. Vitest exercises [policy fixtures](../../scripts/rules.test.mjs) and [workflow and size invariants](../../scripts/governance.test.mjs). Each row describes the current scope. Keep [Epic #2](https://github.com/aspectly-labs/Mikka-frontend/issues/2) open through full acceptance.

| ID | Command and failure case | Remaining evidence |
| --- | --- | --- |
| A01 | `pnpm boundaries` checks cycles, unresolved imports, reverse edges, private paths and workspace exports | Review new package APIs and feature ownership |
| A02 | Same command rejects direct browser transports, server imports and service API paths | Typed client integration in #7 |
| A03 | Same command checks retired domain type declarations and execution identity names | Review semantics and external project references |
| A04 | Pending a published browser schema and event revision in #7 | Test incompatible revisions against real reads and reconnects |
| U01 | `pnpm boundaries` checks registry entries, SDK paths, license metadata and forbidden transitive dependencies | Verify registry sources and rights in #4 |
| U02 | Same command checks theme mapping, literal colors, style overrides and spreads | Review density, motion, focus contrast and specialized exceptions in #5 |
| U03 | Same command checks raw controls, re-exports and reserved patterns | Review equivalent renamed implementations and shared adoption in #12 and #13 |
| U04 | `pnpm test:browser` after build checks keyboard, focus, ARIA, overflow and axe at 390 and 1280 px | IME, resizing, touch and manual assistive technology review in #8 |
| U05 | Pending independently reviewed baselines in #8 | Add pinned browser screenshot comparisons after approval |
| S01 | `pnpm boundaries` checks selected HTML sinks, unsafe URL literals and environment access. CI runs CodeQL | Review bundle, Markdown, uploads, authorization and cross-workspace isolation in #9 |
| S02 | `pnpm boundaries`, `pnpm audit --audit-level=high` and PR dependency review reject unapproved licenses, floating versions and high advisories | Review source terms and GitHub security settings in #9 |
| R01 | Client tests cover append, reset, stale cursors and reconciliation. Playwright simulates two windows receiving thread events | Verify replay, stop, reconnect, persistence, scope change and cleanup with a real backend in #7 and #12 |
| R02 | Frozen install and `pnpm run ci` include strict types, lint, tests, production build and startup | Verify each new application independently |
| R03 | `pnpm build` sums gzip bytes over all JS and CSS chunks per app, including lazy Eve and Markdown modules. Split oversized fixtures must fail | Catalog limits are 80,000 JS and 3,500 CSS bytes. Proposed web limits of 410,000 JS and 8,000 CSS bytes cover measured 386,626 and 7,024. Review load and long-thread budgets in #11 |
| G01 | `pnpm test` checks workflow triggers, pinned actions and blocking job aggregation. CI runs actionlint | CODEOWNERS and required checks need administrator enforcement and independent review in #10 |

## Required tests and evidence

- Static: clean dependency install with lockfile, strict types, lint, architecture rules and registry/source/license inspection.
- Component: stories for each supported variant/state; keyboard, focus, accessible names and axe where applicable. Test dialog/menu nesting and dark/light token behavior.
- Chat: deterministic fixtures plus real isolated backend integration; message submission, duplicate/idempotency handling, partial/ordered/replayed streaming events, scroll anchoring, long transcript, IME, slash commands/mentions, attachments, approval and denial, Stop vs confirmed cancellation, disconnect/reconnect, refresh and persisted state. Test bot_home and work Threads with one renderer.
- Shell: left/right panel toggle and resize, focus return, responsive drawers, dynamic tab overflow, reorder, close fallback, active resource and per-scope restore. Closing tabs must not accidentally stop remote jobs. Hidden content must not spawn duplicate PTYs/streams.
- Security: auth expiry, workspace/tenant changes, denial paths, cache clearing, content sanitization, unsafe links and no credentials in Vite bundles. The backend remains authoritative; hiding a control is not authorization.
- Performance: agree measurable budgets and representative devices/networks during foundation. Suggested initial Web Vitals goals: p75 LCP <=2.5s, INP <=200ms, CLS <=0.1; profile large threads (e.g. 1000+ messages), streaming, Composer and panel resizing. Set and record measured local budgets rather than promising untested thresholds.
- Observability: frontend errors, requests/stream reconnect and correlation IDs, user-visible recovery; redact private content and tokens. Define logging/analytics consent and retention before enabling production collection.
- Release: independent immutable build artifact, configuration contract, smoke checks and rollback. No old-frontend migration or dual running requirement.

## Execution and merge policy

Use an isolated cloud development environment (Medium default) rather than developer Mac for builds, DB or browser acceptance. Use local PG17 and isolated test databases when real backend testing requires PostgreSQL. No Neon preview branches, production mutations or paid-model requests for ordinary tests. Mocks/fixtures are useful but not evidence of real integration.

Sequence for executable changes: reproduce and define acceptance -> implement -> local full relevant static/build/unit/component/integration/real API/persistence/negative/E2E/visual verification -> independent review -> CI -> fix any failures locally -> normal merge -> post-merge verification. CI is last, not a remote debugging loop. Docs-only changes follow normal review/merge; do not pretend there is runtime CI evidence for documentation. Respect any required repository checks. No force pushes, direct pushes to main, bypass or overwriting others' work.

## Public repository and supply-chain setup

The current repository has GPLv3 LICENSE. Preserve it; audit imported source/registry terms (including paid blocks) for redistribution compatibility and attribution, don't assume free viewing or installation grants redistribution. Never add private hosted code, production credentials, real user data or unauthorized competitor assets. Enable secret scanning/push protection, dependency review, CodeQL or equivalent, Dependabot, branch rules and ownership of sensitive paths as supported; create SECURITY.md and contribution guidance during foundation. Report missing platform capabilities rather than claiming they are configured.

## Definition of done

Every feature links to its product capability, design/state contract, canonical API, approved component source and tests; documents actual acceptance results and remaining limitations. No fake buttons, mock-success path, duplicate state machine, gratuitous compatibility wrapper or unchecked alternative primitive. Update docs/ADR if the architecture changes; no silent decision reversal.
