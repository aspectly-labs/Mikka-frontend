# ADR 0004 · One conversation for each Agent thread

2026-12-29 · Implemented on the integration branch. Updates the conversation rendering and the core web limits in [ADR 0003](0003-one-factory-bot-flat-threads-blueprint.md).

## What a person sees

A question can end with an answer. A file or report can be delivered in the same turn. Review, acceptance and merging are separate actions, available only when the service supplies the corresponding request and current target. The Blueprint describes the rules. The thread shows what actually happened, including the reason for a transition and a link to the relevant work.

Show the reply first. Keep tool work in a compact trace. A single changed file opens its diff from its own row. Several files share one summary with individually expandable rows. Keep the original request, each response and each turn's result together after a follow-up or refresh. A later edit to the same path must not replace an earlier patch. Large or unavailable patches disclose their status. A missing patch does not imply a successful edit.

This follows the interaction patterns in [OpenVetta's edit viewer](https://github.com/openvetta/open-vetta/blob/1c5552d7ed6f5c100fe39db92009cb59df5ec97d/packages/theme-ui/src/chat/EditDiffView.tsx) and [Kettu's change list](https://github.com/KettuAI/Kettu/blob/da502a65c10fa8afa6fdc47a5c4ecd2a7bd86779/src/renderer/src/features/session/entries/changes-card.tsx). The implementations remain separate. [Capy threads](https://docs.capy.ai/threads) and [Warp blueprints](https://github.com/warpdotdev/open-factory-spec/blob/main/docs/blueprints.md) inform navigation and the distinction between a reply and a handoff.

## Ownership

- The service owns run status, turn attachments, the current request and the exact candidate. The UI reads historical changes using the producing run. It never infers acceptance from a missing PR URL. A mutation must be confirmed on the server. Refresh or a different browser sees the same result.
- The daemon emits Vercel AI SDK message chunks. The client projects text into SDK `TextUIPart` values with separate identities and streaming state. The SDK import in the web client is type-only. Mikka keeps its authenticated thread API, event replay and cancellation. Adding a second `useChat` store would split recovery and replay ownership.
- Use [AI Elements](https://github.com/vercel/ai-elements) registry components for the message, bubble and trace. Adapt the registry sources to the shared UI tokens, retain [the notice](../../packages/ui/notices/LICENSE.shadcn.md) and mark their origins in source. [Message Scroller](https://ui.shadcn.com/docs/react/message-scroller) follows new output only at the end. People reading earlier text can jump back to the latest response.
- [Streamdown](https://streamdown.ai/) owns streaming and completed Markdown, CJK parsing and code blocks. Render partial fences safely. Disable raw HTML and remote image loading. Apply citation labels after parsing. Keep the existing URL policy and localized copy feedback.
- Brand assets have [source and license records](../../packages/ui/notices/LICENSE.marks.txt). Role glyphs are original. Motion follows active work and respects reduced motion.

## R03 size checks

The web build uses Vite's [Terser option](https://vite.dev/config/build-options.html#build-minify) with two compression passes. It preserves the complete Streamdown parser and keeps the current web limit. In a paired build of the same chat and Inbox code, changing chunk groups alone increased the compressed size. Terser reduced the total from 725,175 to 721,210 bytes. The [BSD-2-Clause notice](../../packages/ui/notices/LICENSE.terser.txt) is retained for the build tool. The tool itself does not ship to the browser.

The full response renderer loads on demand. The production integration build measured 145,160 gzip bytes for that chunk. Charging the full renderer to the web total preserves visibility into the cost of a complete conversation. The initial HTML and its module preloads have their own limit so the total allowance cannot move the entire renderer onto the startup path.

| Build output | Measured gzip bytes | Limit |
| --- | ---: | ---: |
| Web entry and preloads, included in the total | 426,271 | 430,000 |
| Web JS including lazy conversation code | 718,438 | 725,000 |
| Web CSS | 28,662 | 29,000 |
| Lazy Blueprint JS | 96,652 | 98,000 |
| Lazy Blueprint CSS | 2,693 | 3,700 |
| Catalog JS | 141,513 | 155,000 |
| Catalog CSS | 6,431 | 6,500 |

The prior web limits were 650,000 JS and 28,000 CSS bytes. The catalog and Blueprint ceilings stay fixed. The new startup limit counts JS references from the production HTML. Time to interactive needs separate measurement. [The build check](../../scripts/budget.mjs) and its split-chunk and preload tests enforce these limits. Revisit actual load time and long-thread behavior using representative devices.
