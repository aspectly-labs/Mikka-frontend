# Component reuse register

The shared layer owns controls in `packages/ui`. Consumers declare `@mikka/ui` with `workspace:*` and import its public exports. The application entry imports `@mikka/ui/theme.css` once. The package exports TypeScript source for Vite to compile, following [Turborepo's internal package model](https://turborepo.com/docs/crafting-your-repository/creating-an-internal-package).

## Catalog scope

[Button](../../packages/ui/registry.json) is an isolated interoperability example for review. Its consumer is the [catalog](../../apps/catalog/src/main.tsx). The default text button uses UI SDK's React Button and core 0.1.0-beta.19, both Apache-2.0. React 19 and its type packages satisfy the peer dependencies. The shared adapter forwards children, type, disabled, onClick, aria-pressed and aria-label. It defaults to a non-submitting button. The [browser tests](../../e2e/catalog.spec.ts) cover Tab, Space, disabled state, ARIA and theme switching.

The MIT [Nova source](https://github.com/shadcnio/ui/blob/f4d135abd4fea3f5e8fc5a24533633a0518dc4bd/apps/v4/styles/base-nova/ui/button.tsx) supplies presentation only. The adapter extracts the default size and color classes, uses a full-strength focus ring, adjusts hover opacity and sets a coarse-pointer minimum height. The upstream Base UI primitive and variant engine are excluded. [Neutral tokens](https://github.com/shadcnio/ui/blob/f4d135abd4fea3f5e8fc5a24533633a0518dc4bd/apps/v4/public/r/colors/neutral.json) supply light and dark values. See [MIT notice](../../packages/ui/notices/LICENSE.shadcn.md). Button uses primary, primary-foreground, ring and radius. Product admission awaits source and design review in #4 and #5.

## Admission queue

The [shadcn.io UI SDK directory](https://www.shadcn.io/ui/ui-sdk) is the preferred registry. The [Button endpoint](https://www.shadcn.io/r/ui-sdk/button.json) requires account access (HTTP 401). Every registry entry below still needs free-tier and public redistribution verification, a source diff, transitive license checks and interaction tests before admission. Registry credentials belong only in the developer's secure installation environment.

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

Reserve `packages/patterns/src/<Name>.tsx` for each shared product pattern. Applications supply typed state and actions. The shared `commandRegistry.ts` owns commands. These are planned owners, pending #8, #12 and #13.

| Pattern | Reference or candidate | Review gap |
| --- | --- | --- |
| ApplicationShell, NavigationSidebar, ContextPanel | LobeHub panel behavior and Capy agent flows | Responsive layout and focus ownership |
| WorkspaceTabBar | LobeHub TabBar | Overflow, close, reorder, focus and persistence |
| ThreadScreen, Composer, ModelPicker | Capy flows, UI SDK and shared controls | Durable identity, event replay and scoped drafts |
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
