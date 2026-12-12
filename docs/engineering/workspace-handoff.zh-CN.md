# Mikka 工作区交接 · Bot、线程和资源分栏

请从 [工作区 PR #15](https://github.com/aspectly-labs/Mikka-frontend/pull/15) 的最新提交接手。先在 1440px 下复现「Bot 旁打开线程 → 切到 PR → 关闭 PR → 返回原草稿」，再检查 767px 合并标签。产品目标是按 Capy 的实际操作与画面对齐工作区。已交付的是这条流程，完整视觉对齐仍需继续。

## 接手分支

| 入口 | 用途 |
| --- | --- |
| [基础 PR #14](https://github.com/aspectly-labs/Mikka-frontend/pull/14) | `devin/1797041886-shared-ci` → `main`，共享组件准入、独立构建和 CI |
| [工作区 PR #15](https://github.com/aspectly-labs/Mikka-frontend/pull/15) | `devin/1797048022-workspace-chat` → #14，包含基础层及应用 |
| [分栏实现 45ae80d](https://github.com/aspectly-labs/Mikka-frontend/commit/45ae80d4dd3fe78aa913ba698ff8f6209fe5dd2f) | 本交接文档对应的代码版本。用它定位分栏增量，继续开发时保留后续提交 |
| [接口联验 #7](https://github.com/aspectly-labs/Mikka-frontend/issues/7) | 后端版本、线程身份、执行和设备联验记录 |

在干净的前端仓库中执行以下命令。接手前核对远端分支和 PR 最新提交，避免与其他 Agent 同时写入同一分支。合并需另行授权。

```sh
git fetch origin
git switch devin/1797048022-workspace-chat
git pull --ff-only origin devin/1797048022-workspace-chat
git status -sb
git rev-parse HEAD
```

先读 [开发约定](https://github.com/aspectly-labs/Mikka-frontend/blob/45ae80d/AGENTS.md)、[架构](https://github.com/aspectly-labs/Mikka-frontend/blob/45ae80d/ARCHITECTURE.md)、[设计](https://github.com/aspectly-labs/Mikka-frontend/blob/45ae80d/DESIGN.md)、[ADR 0001](https://github.com/aspectly-labs/Mikka-frontend/blob/45ae80d/docs/adr/0001-greenfield-ui-stack.md) 和 [质量门禁](https://github.com/aspectly-labs/Mikka-frontend/blob/45ae80d/docs/engineering/quality-gates.md)。仓库以 LobeHub 为通用工作区参考，本次按用户要求以 Capy 核对 Bot、线程和资源区。涉及整体设计基线变更时记录决策。

## 复现和验证

在隔离的云端开发环境使用 Node 24.21.0、pnpm 10.34.3。以下命令适用于 Linux。Playwright 使用测试数据和构建产物，端口 4173、4182 需空闲。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps --only-shell chromium
pnpm run ci
```

修改后先重新构建，再单独复测关键路径。测试名称见 [工作区用例](https://github.com/aspectly-labs/Mikka-frontend/blob/45ae80d/e2e/workspace.spec.ts)。

```sh
pnpm build
pnpm test:browser -g 'Bot and adjacent|long Bot|delayed historical|touch tab strip|overflow holds'
```

真实登录需另起隔离后端和 PG17。按 [运行说明](https://github.com/aspectly-labs/Mikka-frontend/blob/45ae80d/CONTRIBUTING.md#run-the-workspace) 配置后，在两个仓库分别执行以下命令。

```sh
# 后端仓库
BETTER_AUTH_URL=http://127.0.0.1:5180 MIKKA_DEV_HOST=localhost MIKKA_DEV_PORT=3110 pnpm dev:local
```

```sh
# 前端仓库
MIKKA_API_ORIGIN=http://localhost:3110 pnpm dev:web
```

打开 http://127.0.0.1:5180，复用专用浏览器配置和隔离账号。403 时核对 Host、Origin 和端口。3191 提供外部服务模拟。需要自动登录时，按运行说明配置账号池后改用 `pnpm dev:web:agent --check`，验证身份、刷新、退出和清理。常规验收使用隔离设备或测试替身，避免真实付费调用。

## 共享层和状态归属

- 先查 [复用清单](https://github.com/aspectly-labs/Mikka-frontend/blob/45ae80d/docs/engineering/reuse.md) 和 [组件登记表](https://github.com/aspectly-labs/Mikka-frontend/blob/45ae80d/packages/ui/registry.json)。通用控件从 `@mikka/ui` 导入，复用 UI SDK、兼容的 shadcn.io 免费组件和 shadcn 语义变量。保持单一交互基础库。
- `packages/ui/src/resizable.tsx` 的 SplitView 封装 UI SDK，外层导航按像素保存，内层按比例保存。通用标签样式在 `packages/ui/src/workspace.css`。
- `packages/patterns/src/ApplicationShell.tsx` 管理工作区导航、账号和工作区作用域、内存草稿。顶层标签保存在 localStorage。Bot 和每条线程各有草稿，切换资源时保留。刷新后恢复布局，草稿只在当前页面内保留。
- 同目录 `ConversationPanes.tsx` 管理主区和侧区标签，sessionStorage 按账号、工作区和所属对话隔离。原聊天保持挂载，覆盖时使用 inert。两层标签复用 `WorkspaceTabBar.tsx`。工具选择页在 `ContextPanel.tsx`，列表复用 `Directory.tsx`。
- `controls.tsx` 的 openView 让左栏和资源区共用一次选择顺序。旧记录缺少 threadId 时，经授权详情解析。迟到的响应必须服从最后一次选择。禁止把目录、根执行或最新执行 ID 当作线程 ID。
- `ThreadScreen.tsx`、`BotChat.tsx`、`Composer.tsx` 复用现有消息与输入能力。后端负责权限、消息和执行，前端通过 `@mikka/client` 和 TanStack Query 读取。Bot 由 Eve 协调，线程可直接创建，也可选「同时创建任务」。模型与设备以 getModelOrder 和 listDevices 为准，未选 effort 时省略该字段，停止时携带 expectedLatestRunId。

## Capy 对照及验收步骤

参考 Capy 0.12.0 官方 Linux x64 桌面包、[全窗图](https://docs.capy.ai/images/ui/phone-thread-light.webp)、[工具页](https://docs.capy.ai/images/ui/thread-tabs-light.webp)、[Threads](https://docs.capy.ai/threads) 和 [Captains](https://docs.capy.ai/captains)。尺寸来自发布包静态核对和官方资料。Capy 登录后实际拖动、重启和手机键盘行为仍待实机复核。参考材料只用于研究，在公开仓库保留链接和结论。

1. 在 1440×900 打开 Bot。顶层加号新建线程，聊天区和侧区的加号分别打开各自的工具页。Mikka 在宽度至少 1360px 且无已保存布局时默认展开侧区。
2. 左栏初始 240px，范围 224–330px。方向键调整 8px，Shift 加方向键调整 32px，双击恢复 240px。主侧区初始 62∶38，方向键调整 2 个百分点，Shift 加方向键调整 10 个百分点，双击均分。Mikka 为触控保留每区 208px，Capy 的布局基数约为 160px。
3. 在 Bot 写草稿，右侧搜索一条工作线程并打开。地址仍指向 Bot。在线程写另一份草稿，打开 PR 后用 Delete 关闭，检查两份草稿和选中的线程。再打开环境，核对主聊天阅读位置。
4. 缩到 767px，主侧区合为一组标签，导航改用抽屉。在 390px 和 320px 下通过完整标题菜单切换，检查触控关闭和焦点。放回宽屏，刷新后检查侧区选中项和分栏比例。
5. 延迟旧目录详情，先点击旧行再打开旁边的新线程。放行旧响应，确认地址、侧区标签和正文仍匹配最后一次选择。

## 接手第一项 · 合并标签时保留键盘焦点

独立测试在 `45ae80d` 复现了下面的问题。现有自动化检查了合并后的可见内容，缺少跨断点的焦点断言。

1. 在 1440px 打开 Bot 和右侧「校对文档」线程，分别写入草稿。缩到 768px，用键盘把焦点移到当前选中的侧区线程标签。
2. 缩到 767px。实际结果是线程和草稿正确，焦点落到 document.body。预期焦点转移到合并栏内对应的线程标签，方向键能继续切换。
3. 在 `e2e/workspace.spec.ts` 的 `Bot and adjacent thread` 用例加入焦点断言，先确认失败。沿 ConversationPanes 和 WorkspaceTabBar 复用现有焦点恢复逻辑，检查反向放宽、标签溢出和输入框正在编辑的情况，避免无条件抢焦点。

### 一起复查的三条路径

- **关闭侧区后的焦点。** 桌面上对最后一个侧区标签按 Delete，或用键盘收起侧区。原按钮随侧区卸载，检查焦点能否回到主区当前标签或可见的「线程上下文」按钮。
- **合并标签的跨组排序。** 窄屏下将侧区标签拖到主区标签之前，或用 Shift 加方向键移动。当前保存逻辑按原组过滤，跨组顺序丢失。接手时先确定恢复双栏时的归属规则，再验证鼠标与键盘结果一致。
- **从 Bot 打开 PR。** 在 Bot 的「开放的 PR」中打开自己拥有的线程，目前侧区只展示聊天，工具页仍显示 Bot 概览。可先从工作区侧栏打开该线程访问合并操作。补齐直达入口时复用现有权限与合并逻辑，并验证只读用户的可见范围。

## 证据和下一步

[68 秒独立录屏](https://app.devin.ai/sessions/64ba4d6770e544e69b9c8f1f0e68d74d?testRecording=c7a16dbd-c35c-47a8-806b-ae6c87e1ff63) 使用 Chrome 和隔离数据。确认了两层加号、分隔条拖动、键盘调整、双击均分、关闭 PR 后焦点与草稿恢复、390px 模拟触控切换、320px 标签和工具可读性、刷新恢复选中线程与比例。真实设备和最新后端仍待验证。

视觉复审发现 Bot 输入框居中，线程输入框靠底。工具页相对 Capy 分组较少、留白较多。手机两层加号形状相同，用户难以判断哪个新建线程、哪个打开工具。官方全窗图中的手机是桌面内的设备预览，移动端布局仍需独立验证。

分栏代码通过独立复审后，GitHub 检测到 Web JS 超出预算 927 B。相同产物在 Homebrew Node 和官方 Node 的 gzip 测量有差异。已将 UI SDK React 绑定与 React 合并打包，保留 Sheet、Eve 和 Markdown 按需加载。官方 Node 24.21.0 的 `pnpm run ci` 通过 79 条单元与工程检查、30 条浏览器用例，包含迟到请求、长聊天位置、分栏比例和草稿隔离。Web gzip JS 409946 / 410000 B，CSS 7874 / 8000 B。JS 只剩 54 B，接手后优先处理体积。已有构建可用 `npx --yes --package=node@24.21.0 node scripts/budget.mjs` 对照官方版本。最新检查和实图见 [PR #15](https://github.com/aspectly-labs/Mikka-frontend/pull/15)。

1. **先对照实图。** 用同一状态检查桌面和手机、浅色和深色、空态和长线程。重点核对工具选择页的分组、搜索、标签密度、左侧线程树和输入区。把差异、原因及独立截图评审写进 PR。区分浏览器模拟触屏与真机键盘验证。
2. **再补资源能力。** 已接入线程、PR 和环境。浏览器、桌面、终端、文件、变更、子 Agent 仍需逐项确认后端合同和权限。先验证真实读取、拒绝和恢复路径，再通过共享工具页开放入口。
3. **重新联验最新版本。** Linux 真实设备守护进程的历史结果对应前端 `51fdc9da`、后端 `93163978`。按 #7 在新版本复测显式和默认模型、排队、续聊、旧轮停止保护、当前轮取消和租约清理。继续核实线程分支、历史分页与云端启动并发。
