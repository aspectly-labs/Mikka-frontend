# ADR 0009 · Reorder pending thread replies

2027-01-01 · Proposed. Extends [ADR 0004](0004-agent-conversation.md).

## Context

[Warp prompt queueing](https://docs.warp.dev/agents/local-agents/interacting-with-agents/prompt-queueing/) lets a user change which follow-up runs next. Two adjacent rows on screen can have a hidden system event between them. Another device can move or claim either reply while the menu is open.

## Decision

The server supplies optional nullable UUIDs `moveUpToken` and `moveDownToken` on each queue row. A token identifies the adjacent reply at its current ordering revision. The existing `agents.changeQueuedThreadReply` mutation accepts `moveUp` or `moveDown` with the corresponding `neighborToken`. A successful swap returns `moved` and rotates both revisions. A stale request returns `tooLate`. The client refreshes the thread after either result and displays the returned order.

Reuse the row's UI SDK menu pattern for keyboard and touch. This leaves room for message text and avoids a drag-only gesture. Hide unavailable directions, including both directions on servers that omit the tokens.

## Rollout and checks

Apply the additive migration and update all queue readers and claimers before releasing the client. Old claimers still use creation order. Verify concurrent moves, stale retries, hidden events, ownership and actual delivery in the backend PostgreSQL suites. Check projection parsing in `thread.test.ts` and direction selection in `ComposerPower.test.ts`.
