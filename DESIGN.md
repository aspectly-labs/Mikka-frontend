# Mikka frontend design system and interaction direction

Baseline: updated 2026-12-25 under [ADR 0002](docs/adr/0002-capy-figma-warp-factory-and-stripe-standards.md).

## 1. Reference hierarchy

**Capy (with our Figma blueprint) and Warp Factory are the primary references for workspace layout, navigation, grouped L2/L3 Settings, nested `⋯` menus, flat single-level tabs, right rail contextual surfaces, and Thread lifecycle flow.** Every Thread — including simple Q&A (`快速问答`) — converges into the Warp Factory flow (`分诊 → 方案 → 实现 → 审阅 → 交给你 → 完成`), displaying visited-only stages and skipping unneeded stages. LobeHub and T3 Code/Open Vetta remain engineering and interaction references only; they do not override the Capy-first + Warp Factory UX direction.

Primary references:
- [Capy documentation](https://docs.capy.ai/) ([Threads](https://docs.capy.ai/threads), [Captains](https://docs.capy.ai/captains))
- Warp Factory flow (`分诊 → 方案 → 实现 → 审阅 → 交给你 → 完成`, visited-only stages, PR/acceptance handoff)
- Engineering mechanics references: [LobeHub desktop TabBar](https://github.com/lobehub/lobehub/blob/cc6a2a8e76ade1ffe8259c0f5bb6a386de23697d/src/features/Electron/titlebar/TabBar/index.tsx), [LobeHub RightPanel](https://github.com/lobehub/lobehub/blob/cc6a2a8e76ade1ffe8259c0f5bb6a386de23697d/src/features/RightPanel/index.tsx)

Reference UX and behavior, not branding, proprietary assets or an instruction to install external design systems. Respect third-party licenses and redistribution rights.

### Product design in Figma

Use [Mikka in Figma](https://www.figma.com/file/DVpO3mn0OGxORxl6Zp2ROt?locale=en&type=design) as the **only Figma file for Web and Electron product design**. Link the matching frame and state in the handoff. Node IDs belong to their file. If a state is missing, record the gap for review. Check design approval and backend support separately.

| Surface | Design references |
| --- | --- |
| Workspace | [Home & search](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=3-4439) · [Desktop tabs](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=10-372) · [Command palette](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=10-2120) · [Dark desktop](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=37-11054) |
| New Thread | [New thread](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=10-7) · [Ready to send](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=10-202) · [Machine](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=10-828) · [Model](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=10-1260) · [Context](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=10-1488) |
| Thread states | [Thread](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=12-49764) · [Working](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=12-49992) · [Interrupted](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=12-53258) |
| Thread tools | [Terminal](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=13-1343) · [Machine](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=13-2926) |
| Bot and work | [Bot chat (Captain in the reference)](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=14-1293) · [Board](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=15-392) · [Review](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=15-11097) · [Automations](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=3-4444) |
| Settings | [General (12:7)](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=12-7) · [General (12:714)](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=12-714) · [Models](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=12-11418) · [GitHub](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=12-23295) · [Cloud credentials](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=12-29070) |
| Sign-in and devices | [Sign in](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=20-125) · [Devices](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=12-12430) · [Pair](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=12-12759) · [Review pairing](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=12-13050) · [Pair another computer](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=22-1540) |
| Shared components | [Components](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=3-4459) · [Kbd row](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=6-4390) · [Kbd instance](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=6-4392) |
| Shared layout | [Workspace sidebar](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=9-227) · [Settings sidebar](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=9-332) · [New Thread composer](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=9-664) · [Thread composer](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=9-709) · [Desktop tabs](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=9-741) |

Page 22, [Mikka Web 实跑对照](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=85-4464), pairs the Capy reference on the left with the running Mikka Web build on the right. Use these captures only to spot differences, as in the [Automations comparison](https://www.figma.com/design/DVpO3mn0OGxORxl6Zp2ROt?node-id=85-4523). Use the approved design frame as the visual baseline.

## 2. Visual system

- Single shadcn semantic CSS-variable contract with Tailwind CSS. UI SDK is the interaction primitive system; tokens are independent of it. Do not use a second global CSS theme/variable convention.
- Maintain one authoritative token source for light/dark color, text hierarchy, surfaces, status, border, radius, typography, spacing, density, elevation, focus and motion. Extend the standard only when a concrete product semantic is missing; document it centrally.
- Prefer existing shadcn-compatible themes and presets rather than inventing values. tweakcn VTRON is a candidate only; exact theme, preset (e.g. Mira/Nova), typography, density, spacing and icons require design review. Do not present placeholder colors as approved.
- Visual quality: compact, coherent productivity tool; restrained color, clear text hierarchy, subtle dividers, no gratuitous gradients, decorative cards, duplicated toolbars or colorful badges. Meaningful accessible status colors are allowed. No fictitious AI scores or fake controls.
- Business components consume standard semantic tokens and component variants. Do not hardcode colors, radii, shadows, arbitrary overrides or restyle a standard control in a feature. Legitimate exceptional layout/semantic values belong in a reviewed shared token or variant. Use one icon system (final selection pending). DESIGN.md explains usage; token files define actual values.

## 3. Components and admission

- Use existing Mikka standard components first.
- Primary approved external component source: [shadcn.io UI SDK directory](https://www.shadcn.io/ui/ui-sdk). It is a third-party registry distinct from [official shadcn/ui](https://ui.shadcn.com/). Prefer native UI SDK variants of official shadcn/ui for basic primitives where available; verify actual source and compatibility, not just CLI installation success.
- **UI SDK is the single default interaction foundation.** Every copied or installed component, including transitive registry dependencies, must be inspected for actual UI SDK compatibility and semantic token use. No automatic fallback to Base UI, Radix UI, React Aria, Ark UI or another competing generic primitive library when a variant is missing.
- Framework-neutral presentation components and specialist tools (e.g. editor, terminal, syntax/diff, drag or virtualization) may be admitted after necessity, license, accessibility, performance, and compatibility checks. This is not permission to install a second general design system.
- assistant-ui, coss ui and AffectUI are not approved wholesale under the new UI SDK choice. Any individual dependency-free visual component or independently verified adapter needs review; no unreviewed second chat runtime.
- Source review, license/provenance record, token normalization, API/variant contract, keyboard/focus/ARIA and story/interaction tests are required before admission. Use registry preview/diff where supported; pin dependencies. Missing native component: first search approved sources and UI SDK behaviors, then propose a narrowly scoped shared implementation with evidence; no silent fallback or blind code copying.

## 4. Shell, sidebar, menus, and tabs (Capy-first)

Use one three-pane shell where screen width and content justify it: global navigation at left, thread/main content in center, contextual work surfaces at right. On narrow screens use accessible drawers/sheets instead of crushing the chat. Reuse shell across product roles.

- Left sidebar: a Capy-style unified navigation and Thread work tree with Bot ownership hierarchy, independent Work Threads, header state filter (`MenuRadioGroup`), and L2/L3 nested `⋯` action menus (`@ui-sdk/react/menu` with `MenuSub`, `MenuGroup`, `MenuRadioGroup`, `MenuCheckboxItem`, `<hr aria-hidden="true">` separators, uniform leading icon slots, mobile-safe placement, and `ArrowRight`/`ArrowLeft`/`Escape` one-level-at-a-time close). No Project or user-facing Run navigation.
- Grouped L2/L3 Settings: follow Capy's 4 groups (个人 / 计算与环境 [divider] / Agent / 工作区) with live search and strictly wired real L3 panels (Appearance `--mikka-chat-font` wired to actual thread transcripts; unbuilt backend sections remain hidden until wired).
- Right sidebar: one contextual panel container with a single typed surface registry; actual capabilities/authorization determine available surfaces (e.g. Overview, Open PRs, Waiting Threads, Environment, Artifacts, Warp Factory acceptance & diff view, PR merge controls). Do not pretend every surface exists. One implementation per surface.
- Distinguish ordinary semantic Tabs (`@ui-sdk/react/tabs` for fixed sections) from a shared dynamic flat single-level `WorkspaceTabBar` (width-aware labels/overflow, activation and focus, close and add actions, keyboard navigation, context menus, drag reorder and per-scope restore).
- Follow Modern Web Guidance and shadcn design rules: `overscroll-behavior: contain` on modal dialogs and `overflow: hidden; overscroll-behavior: contain` on backdrops, after-interaction `aria-invalid`, `data-slot` attributes, `flex`/`gap-*` (no `space-y-*`), `size-*`, and semantic CSS tokens only.
- Use native UI SDK behaviors for focus/selection/resize rather than unsafe low-level interactions. Closing a panel must not cancel a backend task unless explicitly requested. Do not share sensitive tab state across users or workspaces.
- Keep animation subtle; honor reduced motion and make resizing/overflow smooth. Test keyboard-only interactions, accessibility, narrow width, resize, focus restoration and multiple open tabs.

### Bot, Thread, and Warp Factory work surfaces

Use the [Capy Thread](https://docs.capy.ai/threads), [Captain](https://docs.capy.ai/captains), and Warp Factory flows within this shell. Every Thread converges into visited-only Warp Factory stages (`分诊 → 方案 → 实现 → 审阅 → 交给你 → 完成`); simple Q&A (`快速问答`) fast-completes from `分诊` to `完成`. The workspace strip opens a new Thread draft. Inside a conversation each group opens its own resource picker through the same tab pattern. Keep the original chat mounted and keep drafts keyed by conversation. Store panel identities and selection per browser tab, account, workspace and conversation. Recheck access on every resource read.

Navigation starts at 240px with a 224–330px range. The conversation starts at 62% when split. Reserve 208px per group for the shared touch controls. At 767px and below, combine the groups in one strip and show one active surface. Keep the navigation drawer separate.

## 5. Agent Chat

One ThreadScreen, header, message list/renderer, Composer, ModelPicker, slash command registry, mention/resource selector and attachment handling. The Composer must support keyboard selection, IME composition (including Chinese), multiline entry, send/stop state, dynamic slash commands and @ references. Source of executable commands and capability/authorization is the backend; presentation shortcuts may be local. Avoid duplicating action handlers across toolbar, palette and slash entry.

Evaluate native UI SDK Token Input/Trigger Menu and verified UI SDK-compatible shadcn.io chat components first. Do not infer they form a complete chat runtime. Test streaming markdown, large transcripts, user scroll position, tool calls, approvals, code/diff, terminal and subagent output. Reuse specialist libraries only after checking overlap with selected components.

## 6. Design handoff and acceptance

Before feature implementation, the design agent supplies original screen/interaction specs, route/navigation map, state and capability matrix, layout measurements, theme/preset tokens, light/dark and responsive examples. Cover normal, loading, empty, error, denied, offline, reconnecting, running/streaming and waiting-for-approval states where relevant. Approve one complete reference Thread and Settings screen before widespread UI development. Build accessible components to WCAG 2.2 AA target; use Storybook or an agreed equivalent for standard component states and Playwright for real browser verification. No unauthorized competitor assets in the public repository.
