# ADR 0005 · Sign in before entering a workspace

2026-12-30 · Accepted. Applies to the web and installed clients. Extends [ADR 0003](0003-one-factory-bot-flat-threads-blueprint.md).

## Decision

Every new user must sign in before using Mikka. A returning user can resume a valid session after the service verifies it. Running the harness on the user's device leaves this requirement unchanged.

While authentication is pending, show only the sign-in flow and the controls needed to complete it. Do not mount workspace content, restore a private draft, discover models, start device setup or dispatch a request. A local address, saved account label, installed CLI or provider login cannot grant workspace access.

After sign-in, resolve the account and workspace on the selected server. Only restore a deep link if that account can open it. Both Bot and New chat use this check. Opening a screen after authentication must never send a draft or repeat a human decision.

Sign-out or a rejected session closes the active workspace and live streams. A different account cannot see the previous account's messages, tabs, drafts or approval controls. Network failure never opens a guest workspace.

## Switching accounts and servers

Both the official service and a user's own Mikka server can authenticate a person. Use the selected server for all account data, settings, device enrollment, relay traffic and results. The paired device runs the harness. Self-hosted sessions must never use a Mikka-operated relay, a cloud configuration fallback or vendor telemetry.

Partition state by canonical server URL including its path, account, workspace and, for device settings, device identity. On switching, cancel old requests and reset live connections, cached content, pending decisions, drafts and preferences before reading the new profile. Show empty defaults until the selected server supplies the active account's configuration. Any load error stays within that scope. Credentials cannot move between issuers.

## Verification

Test clean launch, session restoration, direct links, account switching and expiry with a pending request. Use the same account ID on two test servers, change the first server's settings, then sign out and switch. Delay the second server's response, verify empty defaults, and then verify only that server's settings and traffic. Disconnect it and ensure the app never contacts the official service. Before sign-in, verify that no private data or model picker appears and no work starts. Verify the same restrictions on the service, including CLI and device requests.
