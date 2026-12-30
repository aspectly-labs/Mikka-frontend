# ADR 0006 · Follow the Blueprint and retain the selected execution account

2026-12-30 · Accepted. Extends [ADR 0003](0003-one-factory-bot-flat-threads-blueprint.md) and [ADR 0005](0005-sign-in-before-work.md).

## Decision

Bot and New chat are peer entry points into the same Factory. Bot dispatches from its continuing conversation. New chat creates a separate thread on the first successful send. Eve may answer through handoff, ask a question or delegate work. The server evaluates the Blueprint for each turn. Draw only the visits and transitions the server recorded. A waiting question and a submitted candidate have distinct actions and authorization.

The composer separates the model that answers the user from the Worker that could execute the request. Each Worker can inherit the task settings or select a supported harness, model, account and reasoning effort. A later selection applies to the requested work. Display the actual executing model on earlier messages. Never present a second harness selection as if it were a model.

When a reviewer replies last, the next implementation still belongs to the current candidate's producer. The menu shows that producer's account and reasoning effort. An explicit change starts a fresh provider session. Keep the reviewed work and history, and leave the review read-only. When all options disappear, offer a link to model settings and keep the draft.

An account ID is part of the selection. Reordering the list, reconnecting a provider, replacing a key, changing devices and receiving an error do not authorize choosing the next item. For a missing account, keep the draft and prompt for a choice. A failed or pending menu request must never authorize sending on an unknown account. A successful response of `null` explicitly omits the picker.

Use the same account identity when listing models, searching, setting a Worker default, disconnecting a source and confirming a paid continuation. Distinguish equal labels with the shortest useful suffix of the record ID. Never reveal a key or use display text to select a connection. Apply that rule to equally named devices too. A thread's model menu is scoped to its saved execution host and device. The Bot's new default cannot override it.

If the last device disappears, the Bot retains its unavailable selection. In New chat, choosing a server model by hand identifies both the replacement and the unavailable device shown by the menu. Changing the reasoning effort alone never confirms a replacement. Discard the confirmation on a Factory change. A different device, a changed Bot default, or a reconnected host needs a fresh selection. This one-time choice cannot reconfigure the Bot or move an existing thread.

Keep the original retry and a paid continuation separate. Require the person to choose the exact offered key and confirm the charge. Discard that choice when the paused run or available offers change. Never optimistically mark the run resumed.

## Rationale

Warp documents [worker settings](https://docs.warp.dev/factories/factory-agents/configuration/) and [harness credentials](https://docs.warp.dev/factories/harnesses/authentication/). Mikka binds each continuation to a specific account for billing clarity and privacy. Multiple accounts can expose the same model, even with the same display name. The server verifies ownership, the current attempt and the selected source before use.

## Verification

Exercise both entry points, a direct answer, a waiting question, execution, Stop and follow-up. Test revoked sources, delayed and failed menu loads, two matching model names, an explicit choice of the second account, stale replies and quota confirmation. Check desktop and narrow layouts.
