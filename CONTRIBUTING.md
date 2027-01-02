# Contributing to Mikka Frontend

Start with [the development contract](AGENTS.md) and [the gate matrix](docs/engineering/quality-gates.md). Use an isolated cloud workspace with Node 24.21.0 and pnpm 10.34.3. The catalog builds independently using public packages.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps --only-shell chromium
pnpm run ci
```

Use `pnpm dev` to work on the Vite catalog. Run `pnpm verify` for the offline subset after installation. The full command adds the high-severity dependency audit and Playwright against the production build. Use `pnpm run ci` explicitly because pnpm reserves `ci`. Inspect `apps/catalog/dist` for the static output. Restore a previous verified artifact to roll back a catalog deployment.

## Run the workspace

1. Prepare Mikka's [isolated development runtime](https://github.com/aspectly-labs/Mikka/blob/main/docs/local-runtime.md#local-development-without-github-pnpm-devlocal) in cloud Linux. Keep its loopback test database and Better Auth signing secret stable for this development environment. Run the following in the backend checkout with local test accounts configured.

   ```sh
   BETTER_AUTH_URL=http://127.0.0.1:5180 MIKKA_DEV_HOST=localhost MIKKA_DEV_PORT=3110 pnpm dev:local
   ```

2. Set `MIKKA_API_ORIGIN=http://localhost:3110` in the frontend shell or the ignored `apps/web/.env.workspace.local` file. This is the API listener. Port 3191 serves the backend's external service fixtures. Keep credentials in the backend environment.
3. Run `pnpm dev:web` from the repository root. Open `http://127.0.0.1:5180` in a browser profile dedicated to this environment. Sign in with your development account and select a workspace in the sidebar.
4. Reuse the same browser profile and address across frontend restarts. The server checks your login on each reload. Opening the root restores the last view for the active account and workspace. A thread link takes precedence. Sign out from the bottom account menu to test a fresh login.

Vite forwards `/mikka/api/` and gateway socket upgrades under `/mikka/v1/live/` and `/mikka/v1/devices/`, preserving Host and Origin. Production requires the same routing. If RPCs fail with 403, check that the browser origin matches the backend configuration exactly, including hostname and port.

The UI defaults to the origin root. For the hosted mount use `MIKKA_WEB_BASE=/mikka/ pnpm dev:web` or `MIKKA_WEB_BASE=/mikka/ pnpm build`. Serve `apps/web/dist` at that path. Serve the built assets under `/mikka/assets/` and route client pages such as `/mikka/settings` to the built index after matching the API and sockets above. Keep the API and socket paths unchanged for either mount. The router and copied workspace links use the same Vite base.

For a shared PR preview, use a stable protected preview URL and a separate backend and database. Set the backend's `BETTER_AUTH_URL` to that preview URL. Preview access controls who can open the deployment. Mikka checks account and workspace access on each request.

### Open a development workspace without typing a password

Run `pnpm dev:web:agent` from the frontend root after starting the isolated backend in step 1. It starts Vite, leases a test account pair and opens a dedicated Chromium window signed in through Better Auth. Keep the window open while editing. Close it or press Ctrl+C to release the pair. Use `pnpm dev:web:agent --check` to verify identity, reload, sign-out and cleanup. For a new workspace the check verifies that Worker setup still blocks entry after reload. With all three Workers configured it checks the time zone RPC and persisted appearance changes. Run it with `MIKKA_WEB_BASE=/mikka/` to exercise the hosted mount.

Configure the runner once in the isolated Linux environment.

1. Install Chromium with `pnpm exec playwright install --with-deps chromium`. The interactive command requires a display and port 5180 available.
2. Use the backend [test account runner](https://github.com/aspectly-labs/Mikka/blob/main/docs/test-accounts.md) environment in the parent shell. Export `MIKKA_LOCAL_TEST_ACCOUNTS=1`, an absolute `MIKKA_TEST_ENVIRONMENT_FILE`, the matching `MIKKA_TEST_DEPLOYMENT_SHA` and the runner's isolated `E2E_DATABASE_URL`, `MIKKA_DATABASE_URL` and `DATABASE_URL`. Keep database credentials in the runner's secret store.
3. Export `BETTER_AUTH_URL=http://127.0.0.1:5180` and `MIKKA_API_ORIGIN=http://localhost:3110` in that shell. Set `MIKKA_BACKEND_DIR` to the installed backend checkout if it differs from `../Mikka`. Vite loads its local env files after the runner validates the environment.

The local backend grants credits and the app records the time zone on first use. Each launch therefore quarantines one pair after closing. With provisioning enabled, the runner adds one pair when all previous pairs are quarantined, up to 32 pairs. At the limit, start a fresh isolated test environment. Use the regular `pnpm dev:web` flow above for a persistent personal development workspace.

### Test with isolated accounts

Use a fresh browser context for authentication cases. For real integration, the backend runner owns [test account leases](https://github.com/aspectly-labs/Mikka/blob/main/docs/test-accounts.md) and the isolated database. Assign a separate pair to each parallel worker that writes data. Keep the browser context within the lease, register its sessions with the runner and close it before release. Report writes as dirty and verify cleanup. The browser adapter for settings blocks WebSockets, so use the live gateway integration runner for multi-window tests.

The frontend Playwright suite uses test-only fixtures. Run `pnpm build` followed by `pnpm test:browser` to check sign-in, workspace navigation and account changes without an external backend.

## Change a component

1. Check the [reuse register](docs/engineering/reuse.md). Compose registered controls through named imports from `@mikka/ui`. Keep business data and handlers in the consumer.
2. For an addition, review the pinned source, license, redistribution terms, dependencies, required variants and interaction contract. Run `pnpm licenses list --json` and review the lockfile diff. Record the evidence in the registry. Give policy changes separate justification and independent review.
3. Add catalog states, keyboard and axe coverage and a negative test for the relevant failure. Preserve accepted visual baselines until a reviewer approves a change.
4. Run the full suite from a clean checkout. Record the failing example and the passing result. Request independent review, then check the latest PR SHA and the main build after merge.

## CI and repository administration

The [workflow](.github/workflows/ci.yml) runs on pull requests, merge groups and pushes to main. The verify job runs the same install and CI commands above. Other jobs check workflow syntax using actionlint 1.7.9, review dependency changes on PRs and analyze JS/TS with CodeQL. Inspect each failing job before retrying. Deploy only an approved artifact from a verified SHA.

A maintainer with administration access must complete [#10](https://github.com/aspectly-labs/Mikka-frontend/issues/10).

- Verify the CODEOWNERS account has explicit write access. Add a second eligible owner or team before requiring reviews on PRs authored by the only owner. Validate ownership on a PR touching a workflow, a test and a baseline.
- After the workflow runs, import [the main ruleset](.github/rulesets/main.json) in Settings → Rules → Rulesets → New ruleset → Import a ruleset. Check that GitHub resolves `frontend-required` to GitHub Actions and confirm the review team before saving. The template requires an up-to-date PR, independent code-owner approval after the latest push, stale review dismissal and resolved discussions. It blocks direct pushes, force pushes, deletion and bypasses. See [GitHub's ruleset recipes](https://github.com/github/ruleset-recipes).
- Protect governance changes with a separately managed required workflow where available. A repository-local check can itself be edited in a PR. Require code scanning results under the organization policy. Verify dependency graph, Dependabot alerts, private vulnerability reporting, secret scanning and push protection.
- Confirm enforcement on a failing PR, review the branch rules and record evidence in #10. A successful workflow alone cannot enforce these settings.
