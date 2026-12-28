# Component reuse register

The shared layer owns controls in `packages/ui`. Consumers declare `@mikka/ui` with `workspace:*` and import its public exports. The catalog imports `@mikka/ui/theme.css` once. The web app imports `@mikka/ui/workspace.css`, which includes the theme. The package exports TypeScript source for Vite to compile, following [Turborepo's internal package model](https://turborepo.com/docs/crafting-your-repository/creating-an-internal-package).

## Shared sources

The [registry](../../packages/ui/registry.json) maps each adapter to its authenticated [shadcn.io UI SDK source](https://www.shadcn.io/ui/ui-sdk), runtime binding, changes and tests. The [component terms](https://www.shadcn.io/terms) permit commercial use, modification and distribution of modifications. The adapters use React and core UI SDK 0.1.0-beta.19 (Apache-2.0). The [neutral theme](https://github.com/shadcnio/ui/blob/f4d135abd4fea3f5e8fc5a24533633a0518dc4bd/apps/v4/public/r/colors/neutral.json) retains its [MIT notice](../../packages/ui/notices/LICENSE.shadcn.md).

Use the [private UI SDK catalog](../../scripts/shadcnio/README.md) for the full shadcn.io directory. Its separate installation and dependency lock leave the reviewed adapter registry and application imports unchanged.

To inspect upstream, inject `SHADCNIO_TOKEN` into the registry command environment in `packages/ui`. The CLI reads [the registry configuration](../../packages/ui/components.json). Builds use the reviewed local adapters. We use static variants, the SDK portal and Lucide icons, omitting the docs preview frame, variant engine and loading spinner. ImagePicker uses File Upload's single-file input. MessageInput uses Textarea presentation with the SDK TriggerMenu for commands and mentions.

TanStack Router owns navigation and Query caches scoped reads. Zod validates the browser projections, Eve handles Bot delivery, and react-markdown renders text with HTML disabled. Inter uses OFL-1.1. The additional package-specific license entries cover isbot (Unlicense) and json-schema (BSD-3-Clause option).

## Review queue

| Shared control | Installed UI SDK export to compare | Required evidence |
| --- | --- | --- |
| Button | button | Registry version, variants, focus and disabled behavior |
| Input | input | Labels, validation, IME and autofill |
| Dialog and narrow drawer | dialog | Modal stacking, focus return and Escape |
| Select | select | Typeahead, selection and accessible names |
| Fixed Tabs | tabs | Roving focus and panel linkage |
| Tooltip | tooltip | Focus, dismissal and pointer behavior |
| Dropdown Menu | menu | Nested navigation and focus restoration |
| Composer mentions and commands | trigger-menu, token-input | IME, caret positioning, slash and mention selection |
| Panel separator | resizable | Keyboard sizing, limits and per-scope restoration |

Reserve `packages/patterns/src/<Name>.tsx` for each shared product pattern. Applications supply typed state and actions. The shared `commandRegistry.ts` owns commands. Track interaction and visual review in #8, #12 and #13.

| Pattern | Reference or candidate | Review gap |
| --- | --- | --- |
| ApplicationShell, NavigationSidebar, ContextPanel | Capy workspace/right rail and LobeHub resize mechanics | Responsive layout, L2/L3 menus and focus ownership |
| WorkspaceTabBar | Flat single-level Capy tabs with LobeHub overflow/reorder mechanics | Overflow, close, reorder, focus and persistence |
| Settings | Capy 4-group L2 navigation + live search + real L3 panels | Backend write endpoints for read-only capability sections |
| ThreadScreen, FactoryFlow, Composer, ModelPicker | Capy & Warp Factory flows, UI SDK and shared controls | Durable identity, event replay and scoped drafts |
| MessageRenderer | react-markdown candidate | Sanitization, links, resource isolation and streaming |
| Diff and Terminal | Monaco diff editor and xterm.js candidates | Lazy loading, license, untrusted output and disposal |

## Toolchain

Use [the lockfile](../../pnpm-lock.yaml) for exact transitive versions. Run `pnpm licenses list --json` for installed license metadata and `pnpm licenses list --prod --json` for the production subset. Inspect notices and terms separately. Development dependencies include MPL-2.0 axe packages.

| Task | Packages | License metadata |
| --- | --- | --- |
| Build and cache | Turbo 2.9.14, Vite 8.3.6, React 19.2.7, Tailwind 4.2.2 | MIT |
| Types and syntax trees | TypeScript 5.9.3 | Apache-2.0 |
| Static checks | Oxlint 1.89.0, Prettier 3.8.1, dependency-cruiser 17.4.3, PostCSS 8.5.35 | MIT |
| Unit and browser tests | Vitest 5.0.5, Playwright Test 1.60.0, axe Playwright 4.11.1 | MIT, Apache-2.0, MPL-2.0 respectively |

[ADR 0001](../adr/0001-greenfield-ui-stack.md) tracks the Router, Query and Form evaluation and optional specialist libraries. The catalog needs only React state. The design review uses [Cloudflare's semantic theme approach](https://blog.cloudflare.com/dark-mode/) and [Stripe's constrained component styling](https://docs.stripe.com/stripe-apps/style). The verification sequence follows [Google's presubmit guidance](https://testing.googleblog.com/2018/09/efficacy-presubmit.html).
