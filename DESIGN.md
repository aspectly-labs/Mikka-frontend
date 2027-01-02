# Mikka frontend design system and interaction direction

Updated 2026-12-30. [ADR 0006](docs/adr/0006-blueprint-worker-accounts.md) defines the two entry points and execution account rules. [ADR 0004](docs/adr/0004-agent-conversation.md) covers conversation UI. [ADR 0005](docs/adr/0005-sign-in-before-work.md) covers login and server isolation.

## 1. Reference hierarchy

A workspace contains Factories. Each Factory binds one Bot to one environment. **Bot** opens its ongoing conversation. **New chat** opens a draft in the selected Factory. Both use the same Blueprint. Match Capy’s grouped settings, simple tabs and contextual panels. Use Warp Factory as the reference for Worker roles, handoffs and progress based on recorded transitions.

Primary references:
- [Capy documentation](https://docs.capy.ai/) ([Threads](https://docs.capy.ai/threads), [Captains](https://docs.capy.ai/captains)) for visual craft, grouped Settings, tabs, and contextual surfaces
- [Warp Factory routes](https://docs.warp.dev/factories/blueprints/routes/) and [Worker configuration](https://docs.warp.dev/factories/factory-agents/configuration/) guide the execution model. The Blueprint visualizes the active graph and the steps visited on each turn.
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
- Framework-neutral presentation components and specialist tools (e.g. editor, terminal, syntax/diff, drag, virtualization, or Alex-approved `@xyflow/react` [MIT] for the lazy-loaded Blueprint graph canvas allowlisted in `scripts/rules.mjs` for `packages/patterns` only) may be admitted after necessity, license, accessibility, performance, and compatibility checks. This is not permission to install a second general design system.
- assistant-ui, coss ui and AffectUI are not approved wholesale under the new UI SDK choice. Any individual dependency-free visual component or independently verified adapter needs review; no unreviewed second chat runtime.
- Source review, license/provenance record, token normalization, API/variant contract, keyboard/focus/ARIA and story/interaction tests are required before admission. Use registry preview/diff where supported; pin dependencies. Missing native component: first search approved sources and UI SDK behaviors, then propose a narrowly scoped shared implementation with evidence; no silent fallback or blind code copying.

## 4. Shell, sidebar, menus, and tabs

Use the same shell for every role. Keep the icon rail and sidebar on the left, the active conversation, directory or Blueprint in the center and a resizable contextual panel on the right. At widths of 767px or less, open navigation and context in accessible drawers.

- Left navigation follows [ADR 0006](docs/adr/0006-blueprint-worker-accounts.md).
  1. **Icon rail (44px)** contains the workspace menu, Home, Factory avatars, New factory, Settings and Account. A Factory avatar opens its Bot. Preserve the actual names of the workspace and Factory in menus and navigation.
  2. **Factory sidebar** contains Bot, New chat, Inbox, Threads, Blueprint and Automations. Home contains Inbox and Threads. The header shows the current Factory or Home, thread search and a sidebar toggle. Threads includes the pull request filter. Worker settings are accessible from Blueprint. Pinned and Recents open existing threads. Keep creation out of their headers.
  3. **Pinned and Recents** use a single truncated title. A small spinner indicates active work and a dot marks unread items. Show the action menu on hover or keyboard focus. Keep detailed work state and attention labels in Inbox, Threads, the thread header and the dispatched thread card in Bot. Every new thread belongs to its Factory.
- Grouped L2/L3 Settings: follow Capy's 4 groups (个人 / 计算与环境 [divider] / Agent / 工作区) with live search and strictly wired real L3 panels (Appearance `--mikka-chat-font` wired to actual thread transcripts; unbuilt backend sections remain hidden until wired).
- Right resizable Split Pane (`ContextPanel`): one contextual panel container with a single typed surface registry; clicking any sub-worker `Work steps` card inside a Thread auto-opens the right Split Pane to **`Step details`** (`WorkerStepPane`: sub-worker transcript, tool events, verification output, artifacts, safe HTTPS PRs), cleanly switchable with **`Overview / Changes / Files / Sandbox`** tabs alongside capability-driven resources (Open PRs, Waiting Threads, Environment, Artifacts, Warp Factory acceptance & diff view, PR merge controls, and Blueprint stage inspector). Do not pretend every surface exists. One implementation per surface.
- Distinguish ordinary semantic Tabs (`@ui-sdk/react/tabs` for fixed sections, including `Overview / Changes / Files / Sandbox`, `Threads` `All | Pull requests`, and Blueprint `Diagram | Definition` views) from a shared dynamic flat single-level `WorkspaceTabBar` (width-aware labels/overflow, activation and focus, close and add actions, keyboard navigation, context menus, drag reorder and per-scope restore).
- Follow Modern Web Guidance and shadcn design rules: `overscroll-behavior: contain` on modal dialogs and `overflow: hidden; overscroll-behavior: contain` on backdrops, after-interaction `aria-invalid`, `data-slot` attributes, `flex`/`gap-*` (no `space-y-*`), `size-*`, and semantic CSS tokens only.
- Use native UI SDK behaviors for focus/selection/resize rather than unsafe low-level interactions. Closing a panel must not cancel a backend task unless explicitly requested. Do not share sensitive tab state across users or workspaces.
- Keep animation subtle; honor reduced motion and make resizing/overflow smooth. Test keyboard-only interactions, accessibility, narrow width, resize, focus restoration and multiple open tabs.

### Bot, New chat, Threads and Blueprint

After sign-in, set up Planner, Implementer and Reviewer before showing the workspace. Read the signed-in person's saved routes in the destination workspace. A Factory's custom overrides apply only within that Factory. Let the person connect a device or model account during setup, then resume the first unfinished role. Keep the destination URL and open it after the server confirms all three choices. A temporary disconnection leaves a saved choice intact.

On the first accepted send, replace the New chat draft with its permanent thread. Keep unsent text on failure. A dispatch from Bot links to a child thread while the Bot conversation stays open. Direct answers and requests for clarification have no file approval. Only show a review or merge action for a current, authorized target. Show progress from the recorded visits to the active Blueprint and let people open the transcript for a Worker step. The selected model and effort apply to the next eligible turn. A change of execution account always requires a deliberate choice.

Use the lazy-loaded `@xyflow/react` diagram, definition and inspector for the active Blueprint. Render live thread counts and link to Worker configuration. Keep the original conversation mounted across split panels. Key drafts, tabs and panel selection by browser tab, account, workspace and conversation. Recheck access on every resource read. Back, Forward, deep links and reload must restore the same active Factory, thread and title.

The far-left Icon Rail is 44px; the inner Factory Sidebar starts at ~220px (resizable within 200–320px). The conversation starts at 62% when split. Reserve 208px per group for the shared touch controls. At 767px and below, combine the groups in one strip and show one active surface. Keep the navigation drawer separate.

## 5. Agent Chat

One ThreadScreen, header, message list/renderer, Composer, ModelPicker, slash command registry, mention/resource selector and attachment handling. The Composer must support keyboard selection, IME composition (including Chinese), multiline entry, send/stop state, dynamic slash commands and @ references. Source of executable commands and capability/authorization is the backend; presentation shortcuts may be local. Avoid duplicating action handlers across toolbar, palette and slash entry.

Use Vercel AI Elements for the composer, AI SDK UI message parts for conversation content and Streamdown for streaming Markdown. Preserve the scroll anchor during refresh and when loading earlier history. Test IME input, long transcripts, tool results, approvals, code, diffs, terminal output and Worker handoffs.

## 6. Design handoff and acceptance

Before feature implementation, the design agent supplies original screen/interaction specs, route/navigation map, state and capability matrix, layout measurements, theme/preset tokens, light/dark and responsive examples. Cover normal, loading, empty, error, denied, offline, reconnecting, running/streaming and waiting-for-approval states where relevant. Approve one complete reference Thread and Settings screen before widespread UI development. Build accessible components to WCAG 2.2 AA target; use Storybook or an agreed equivalent for standard component states and Playwright for real browser verification. No unauthorized competitor assets in the public repository.
