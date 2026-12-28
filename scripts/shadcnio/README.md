# Private shadcn.io UI SDK catalog

Use this installation to inspect [shadcn.io UI SDK](https://www.shadcn.io/ui/ui-sdk) components before adapting a control for Mikka. The public [manifest](catalog.json) pins the 173 directory entries and five support items captured on 2026-12-28. The [component terms](https://www.shadcn.io/terms) govern the upstream material. Keep registry responses, original source, generated files and credentials private.

## Install and verify

After the normal frozen workspace install, supply `SHADCNIO_TOKEN` through your authorized secret manager for the first command only. Run from the repository root.

```sh
pnpm ui:install
pnpm ui:install --check
```

To use already authorized registry responses, run `pnpm ui:install --from /absolute/path/to/snapshot`. Store each response as `ui-sdk--<name>.json` or `<name>.json` for root support items. Both paths use shadcn CLI 4.24.1 with the [registry configuration](../../packages/ui/components.json). The first installation may also require access to the npm registry. The check runs locally without a registry token.

The installer creates `packages/ui/node_modules/.shadcnio/` and refuses to overwrite it. Reinstall after a clean dependency checkout. For a refresh, move the previous directory into private storage first. The two Vite development servers deny access to this directory. Git, Tailwind and the workspace package list omit it by design. Do not expose it through a static server, a public package or a build artifact.

## Inspect a component

- Start at the generated `inventory.json`. Each registry address lists its local files and direct registry dependencies. Of the 173 public directory entries, 153 supply source files. The other 20, including `@shadcnio/ui-sdk/chat`, are compositions. Follow their dependencies to the installed components.
- The snapshot contains 158 source files including Locale, the highlighting hook and libraries, and MapLibre's runtime. The CLI resolves aliases in this private project. A local `cn` helper composes clsx and tailwind-merge. The private stylesheet uses the existing theme and adds the registry variables, Scroll Fade, Shimmer and other rules. It preserves nested Prose media queries that the CLI otherwise flattens.
- The [private lockfile](pnpm-lock.yaml) pins UI SDK React and core 0.1.0-beta.26 and the registry dependencies, including Lucide, class-variance-authority, TanStack Highlight and MapLibre GL. The application keeps its own lock and SDK version. License metadata for the 39 isolated packages includes MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause and a dual MIT or Apache-2.0 grant. To review the private dependency tree, run `pnpm --ignore-workspace licenses list --json` and `pnpm --ignore-workspace audit --audit-level high` inside the installation.
- Installation checks the source digest, follows registry dependencies, installs frozen dependencies with lifecycle scripts disabled and verifies the local inventory. Both commands run strict TypeScript and an in-memory Vite and Tailwind build with every installed module as an entry. Upstream changes require source, dependency, licensing and digest review before updating the pin.

## Admit a control

Use the [normal admission process](../../CONTRIBUTING.md#change-a-component) before exposing a named adapter from `@mikka/ui`. Review behavior, tokens, keyboard use, accessibility and browser permissions. Pay particular attention to the MapLibre worker and external resources, iframe policies, and microphone access where applicable. Compilation alone cannot establish those properties. Keep application imports on the reviewed public API.
