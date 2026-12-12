# Mikka frontend design system and interaction direction

Baseline: 2026-12-10. Approved direction, not a completed visual design. Actual design files/screens and final theme selection remain Phase 0 deliverables.

## 1. Reference hierarchy

**LobeHub is the primary reference for interaction quality, shell/sidebar behavior, desktop/workspace tabs, panel resizing, overflow, shortcuts and layout polish.** Prefer its experience over T3 Code where they differ. Capy is a complementary reference for Agent Chat, Bot/Captain, managed Threads and contextual panels. T3 Code and Open Vetta can inform engineering and state-management choices, not override the LobeHub-first UX direction.

Reference implementations inspected:
- [LobeHub desktop TabBar](https://github.com/lobehub/lobehub/blob/cc6a2a8e76ade1ffe8259c0f5bb6a386de23697d/src/features/Electron/titlebar/TabBar/index.tsx)
- [LobeHub RightPanel](https://github.com/lobehub/lobehub/blob/cc6a2a8e76ade1ffe8259c0f5bb6a386de23697d/src/features/RightPanel/index.tsx)
- [LobeHub ChatTerminal](https://github.com/lobehub/lobehub/blob/cc6a2a8e76ade1ffe8259c0f5bb6a386de23697d/src/features/ChatTerminal/index.tsx)
- [Capy documentation](https://docs.capy.ai/)

Reference UX and behavior, not branding, proprietary assets or an instruction to install Lobe UI. Respect third-party licenses and redistribution rights. The design agent owns screen reference research and original Mikka design deliverables.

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

## 4. Shell, sidebar and tabs (LobeHub-first)

Use one three-pane shell where screen width and content justify it: global navigation at left, thread/main content in center, contextual work surfaces at right. On narrow screens use accessible drawers/sheets instead of crushing the chat. Reuse shell across product roles.

- Left sidebar: a unified navigation and Thread directory with Bot ownership hierarchy and independent Threads. No Project or user-facing Run navigation. Exact order and grouping are design deliverables.
- Right sidebar: one contextual panel container with a single typed surface registry; actual capabilities/authorization determine available surfaces (e.g. Overview, managed Threads, PRs, files, diff, terminal, preview, subagents, machine). Do not pretend every surface exists. Bot VM later uses the same panels. One implementation per surface.
- Distinguish ordinary semantic Tabs (UI SDK-compatible shadcn component for fixed sections) from a shared dynamic WorkspaceTabBar / context-surface strip (product pattern). For the latter, borrow LobeHub's interaction principles: width-aware labels/overflow, activation and focus, close and add actions, keyboard navigation, context menus, drag reorder and per-scope restore where the design requires them. Pinning, reopen, split view and advanced floating/docking are optional and must be driven by product design, not assumed MVP.
- Use native UI SDK behaviors and approved libraries for focus/selection/drag/resize rather than implementing unsafe low-level interactions. Do not install Dockview or an entire competing layout framework by default. State contract: stable tab IDs, resource identity, active tab, ordered tab list, close fallback, width, collapse and scope. Closing a panel must not cancel a task/terminal session unless explicitly requested; release hidden renderer resources safely. Do not share sensitive tab state across users or workspaces.
- Keep animation subtle; honor reduced motion and make resizing/overflow smooth. Test keyboard-only interactions, accessibility, narrow width, resize, focus restoration and multiple open tabs.

### Bot and Thread work surfaces

Use the [Capy Thread](https://docs.capy.ai/threads) and [Captain](https://docs.capy.ai/captains) flows within this shell. The workspace strip opens a new Thread draft. Inside a conversation each group opens its own resource picker through the same tab pattern. Keep the original chat mounted and keep drafts keyed by conversation. Store panel identities and selection per browser tab, account, workspace and conversation. Recheck access on every resource read.

Navigation starts at 240px with a 224–330px range. The conversation starts at 62% when split. Reserve 208px per group for the shared touch controls. At 767px and below, combine the groups in one strip and show one active surface. Keep the navigation drawer separate.

## 5. Agent Chat

One ThreadScreen, header, message list/renderer, Composer, ModelPicker, slash command registry, mention/resource selector and attachment handling. The Composer must support keyboard selection, IME composition (including Chinese), multiline entry, send/stop state, dynamic slash commands and @ references. Source of executable commands and capability/authorization is the backend; presentation shortcuts may be local. Avoid duplicating action handlers across toolbar, palette and slash entry.

Evaluate native UI SDK Token Input/Trigger Menu and verified UI SDK-compatible shadcn.io chat components first. Do not infer they form a complete chat runtime. Test streaming markdown, large transcripts, user scroll position, tool calls, approvals, code/diff, terminal and subagent output. Reuse specialist libraries only after checking overlap with selected components.

## 6. Design handoff and acceptance

Before feature implementation, the design agent supplies original screen/interaction specs, route/navigation map, state and capability matrix, layout measurements, theme/preset tokens, light/dark and responsive examples. Cover normal, loading, empty, error, denied, offline, reconnecting, running/streaming and waiting-for-approval states where relevant. Approve one complete reference Thread and Settings screen before widespread UI development. Build accessible components to WCAG 2.2 AA target; use Storybook or an agreed equivalent for standard component states and Playwright for real browser verification. No unauthorized competitor assets in the public repository.
