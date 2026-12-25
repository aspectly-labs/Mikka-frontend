# ADR 0002: Capy-first Figma blueprint, Warp Factory flow, Modern Web Guidance, and Stripe frontend standards

- Date: 2026-12-25
- Status: Accepted (Product Owner Alex, 2026-12-25)
- Scope: `aspectly-labs/Mikka-frontend` (sole active frontend; `mikka-hosted-ui` and `MikkaUI` retired)
- Supersedes in part: [ADR 0001](0001-greenfield-ui-stack.md) item 5 (LobeHub-first UX hierarchy)

## Context

ADR 0001 established the greenfield Vite + `@ui-sdk/react` + shadcn semantic CSS token + TanStack Router/Query foundation, while temporarily referencing "LobeHub-first, Capy complementary". Product design, Figma specifications (Settings v4, Workspace split panes, Warp Factory flow), and real workspace usage have since converged on **Capy** for workspace information architecture and **Warp Factory** for unified Thread execution flow. Retaining conflicting "LobeHub-first" rules created ambiguity across L2/L3 menus, Settings navigation, and Thread lifecycle surfaces.

## Decisions

### 1. Sole active frontend

- `aspectly-labs/Mikka-frontend` is the **sole active frontend repository**. Legacy frontends (`mikka-hosted-ui`, `MikkaUI`) are retired and must not receive duplicate implementations or compatibility shims.
- ADR 0001's technical foundation remains unchanged: Vite, `@ui-sdk/react` as the single default generic interaction primitive system (registered in `packages/ui/registry.json`), shadcn semantic CSS tokens (`packages/ui/src/theme.css`), TanStack Router/Query, and the canonical backend domain (`Workspace`, `Bot`, `Thread`, `Environment`, plus auxiliary `Task`/`Automation`/`PR`/`Artifact`).

### 2. Capy-first UX & Figma blueprint

- **Capy** is the primary UX and layout reference for workspace chrome:
  - Left `NavigationSidebar` work tree (Workspace switcher, Search, Bots with nested Threads, standalone Work Threads, L2/L3 `⋯` action menus, account/page footer).
  - Flat single-level `WorkspaceTabBar` with drag reorder, overflow menu, and per-scope restoration.
  - Right `ContextPanel` rail with capability-driven surfaces (Open PRs, Waiting Threads, Environment bindings, Artifacts, Warp Factory acceptance & diff view, PR merge controls).
  - Grouped **L2/L3 Settings** matching Capy & `Mikka/lib/settings-sections.ts` (4 groups: 个人 / 连接与算力 [untitled divider] / Agent / 工作区) with live instant search and real L3 panels.
- LobeHub and T3 Code remain engineering and interaction mechanics references only; they never override the Capy/Figma IA.

### 3. Warp Factory convergence for every Thread

- Every Thread — including simple Q&A (`快速问答`) — converges into the **Warp Factory** flow (`分诊 → 方案 → 实现 → 审阅 → 交给你 → 完成`, or `已取消`).
- Unneeded stages are skipped and never rendered (visited-only progression):
  - Simple Q&A (`快速问答`) fast-completes from `分诊` directly to `完成`, skipping `方案`, `实现`, and `审阅`.
  - Code & delivery work surfaces visited stages, PR/acceptance evidence, and a `查看 PR 并合并` CTA. Agents never auto-merge without explicit user consent.
- `NewThread` remains Thread-first with Warp Factory delivery mode (`快速问答` / `代码与交付`); Task attachment (`同时创建任务`) stays optional/secondary rather than forcing a separate Task-first flow.

### 4. Modern Web Guidance & shadcn Design Specification

- **Modal scroll containment**: Modal `<dialog>` / `.modal` sets `overscroll-behavior: contain`; modal backdrop sets `overflow: hidden; overscroll-behavior: contain`. Never lock root `<html>`/`<body>` overflow.
- **L2/L3 nested submenus**: `@mikka/ui` `DropdownMenu` wraps `@ui-sdk/react/menu` with `MenuSub`, `MenuSubTrigger`, `MenuSubContent`, `MenuCheckboxItem`, `MenuGroup`, and `MenuSeparator` (`render={<hr aria-hidden="true" />}`), supporting `ArrowRight`/`ArrowLeft`/`Escape` one-level-at-a-time close, diagonal safe-triangle hover, viewport-aware collision flipping, and fixed-width leading check/icon alignment.
- **After-interaction form validation**: `Input` synchronizes `aria-invalid` after user blur or failed submit (`:user-invalid`), never flagging untouched fields on initial load.
- **shadcn design discipline**: Semantic tokens only (`--background`, `--foreground`, `--muted`, `--border`, `--accent`, etc.), `data-slot` attributes on UI primitives, `flex` + `gap-*` (no `space-y-*`), `size-*` for equal dimensions, zero hardcoded palette colors, zero fake/inert controls.

### 5. Stripe frontend engineering standards (`@mikka/client` & UI error handling)

- Every request carries `X-Mikka-Api-Version: 1`.
- Every mutating RPC/POST carries an `Idempotency-Key` header, reusing the exact same key across retries of the same user intent and rotating only when the user edits input.
- Responses extract `X-Request-Id` onto `ApiError`; `Notice` presents single-CTA error recovery alongside a copyable Request ID for support and debugging.
- HTTP `426` (`update_required` / `hosted_api_upgrade_required`) fails closed across the shell and `Notice`, cancelling stale queries and presenting a single `刷新页面` refresh CTA.
- Zero fake/inert controls, zero empty `() => {}` handlers, zero silent swallows. Unavailable backend write APIs display honest read-only capability notices.

### 6. Performance and bundle discipline

- Enforce `scripts/budget.mjs` (`web` JS <= 410,000 gzip bytes, CSS <= 8,000 gzip bytes; `catalog` JS <= 80,000 gzip bytes, CSS <= 3,500 gzip bytes).
- Lazy-load heavy secondary routes (`Settings`, `Planning`, `Directory`) via `React.lazy()` + `Suspense` to minimize initial paint cost while staying comfortably within total gzip budgets.
