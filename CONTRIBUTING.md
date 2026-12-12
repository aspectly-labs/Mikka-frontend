# Contributing to Mikka Frontend

Start with [the development contract](AGENTS.md) and [the gate matrix](docs/engineering/quality-gates.md). Use an isolated cloud workspace with Node 24.21.0 and pnpm 10.34.3. The catalog builds independently using public packages.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps --only-shell chromium
pnpm run ci
```

Use `pnpm dev` to work on the Vite catalog. Run `pnpm verify` for the offline subset after installation. The full command adds the high-severity dependency audit and Playwright against the production build. Use `pnpm run ci` explicitly because pnpm reserves `ci`. Inspect `apps/catalog/dist` for the static output. Restore a previous verified artifact to roll back a catalog deployment.

## Change a component

1. Check the [reuse register](docs/engineering/reuse.md). Compose registered controls through named imports from `@mikka/ui`. Keep business data and handlers in the consumer.
2. For an addition, review the pinned source, license, redistribution terms, dependencies, required variants and interaction contract. Run `pnpm licenses list --json` and review the lockfile diff. Record the evidence in the registry. Give policy changes separate justification and independent review.
3. Add catalog states, keyboard and axe coverage and a negative test for the relevant failure. Preserve accepted visual baselines until a reviewer approves a change.
4. Run the full suite from a clean checkout. Record the failing example and the passing result. Request independent review, then check the latest PR SHA and the main build after merge.

## CI and repository administration

The [workflow](.github/workflows/ci.yml) runs on pull requests, merge groups and pushes to main. The verify job runs the same install and CI commands above. Other jobs check workflow syntax using actionlint 1.7.9, review dependency changes on PRs and analyze JS/TS with CodeQL. Inspect each failing job before retrying. Deploy only an approved artifact from a verified SHA.

A maintainer with administration access must complete [#10](https://github.com/aspectly-labs/Mikka-frontend/issues/10).

- Verify the CODEOWNERS account has explicit write access. Add a second eligible owner or team before requiring reviews on PRs authored by the only owner. Validate ownership on a PR touching a workflow, a test and a baseline.
- Activate a ruleset targeting main. Require pull requests, an independent code-owner approval, dismissal of stale approvals, approval after the latest push, resolved discussions and the GitHub Actions status `frontend-required`. Require an up-to-date branch or a merge queue. Disallow direct pushes, force pushes, deletion and bypasses.
- Protect governance changes with a separately managed required workflow where available. A repository-local check can itself be edited in a PR. Require code scanning results under the organization policy. Verify dependency graph, Dependabot alerts, private vulnerability reporting, secret scanning and push protection.
- Confirm enforcement on a failing PR, review the branch rules and record evidence in #10. A successful workflow alone cannot enforce these settings.
