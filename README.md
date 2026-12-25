# Mikka Frontend

Public greenfield frontend for Mikka. This repository is the new frontend development line; it is not a migration of the former frontends.

Phase 0 includes a Vite component catalog and automated checks. Start with [local verification](CONTRIBUTING.md), [component reuse](docs/engineering/reuse.md) and the [remaining acceptance work](docs/engineering/quality-gates.md#automation-coverage).

## Start here

- [ARCHITECTURE.md](ARCHITECTURE.md) — system boundaries, domain and client contracts.
- [DESIGN.md](DESIGN.md) — design system, component admission, and LobeHub-first interaction direction.
- [AGENTS.md](AGENTS.md) — mandatory development rules for humans and coding agents.
- [Architecture decision 0001](docs/adr/0001-greenfield-ui-stack.md) — selected stack and open decisions.
- [Engineering gates](docs/engineering/quality-gates.md) — implementation sequence, acceptance, and required checks.

## Selected direction

Vite + React + TypeScript, UI SDK as the single default interaction primitive system, shadcn.io as an approved component source (UI SDK-compatible variants only), shadcn semantic CSS tokens with Tailwind CSS. LobeHub is the primary interaction and workspace-layout reference. Capy is a complementary Agent product/interaction reference.

The existing Mikka backend remains independent: [aspectly-labs/Mikka](https://github.com/aspectly-labs/Mikka). Its approved product domain is Bot, Thread and Environment; see [backend architecture tracking #4066](https://github.com/aspectly-labs/Mikka/issues/4066). Do not treat any legacy backend endpoint as a new frontend contract.

This repo's existing GPLv3 LICENSE remains unchanged. Review every imported component's license, source and redistribution terms before admission. Do not commit private hosted code, credentials, real user data or third-party design assets without redistribution rights.
