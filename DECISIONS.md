## DEC-021 — 2026-12-31 — 适配 DSH 0.4.0-rc.2：注入键迁移、原生删除优先、引擎下限提升

背景：DSH 升级到 0.4.0-rc.2 后插件被宿主以 incompatible-version 拒绝（engines.dsh 仍是 ^0.3.0-rc.2），另有 0.4.0-alpha.1 的关联服务键迁移与 0.4.0 新增的原生会话删除接口需要对齐。

决定：
- `engines.dsh` 改为 `^0.4.0-rc.2`（按 dsh-version.md：下界精确复制当前运行版本，含预发布后缀）；包版本升到 1.7.0。
- Client `inject` 中 `uiSession.sessionStatus` 改为 `uiSession:sessionStatus`（0.4.0-alpha.1 cordis-associate-colon；`ctx.uiSession.sessionStatus` 属性访问不变）。
- `deleteSession` 优先调用 0.4.0 的 `workspaceRegistry.deleteSession(sessionId)`：它负责停止并释放运行中的会话与子代理、删除持久化日志、清理 workspace/归档/置顶记录并触发 `workspace/session-deleted`；仍执行投影缓存清理，并保留旧版无原生接口时的逐存储回退。
- 同步兼容性探针与测试断言到 0.4.0-rc.2，并补充关联键、原生删除路径的回归用例。

<!-- APPEND-ONLY LOG: 新条目插入到此行之后 -->

## DEC-020 — 2026-12-15 — 适配 DSH 0.3.0-rc.2：移除目录选择器固定，改为跟随宿主自适应

背景：DSH 升级到 0.3.0-rc.2 后插件不再加载。两个互相独立的原因：

1. `engines.dsh` 仍写 `^0.2.2-rc.2`。SemVer 下 `0.3.0-rc.2` 不满足该范围，宿主在组合阶段直接跳过整个 bundle（`skipping profile bundle`），插件行根本不出现——这解释了「插件消失」而不是「插件报错」。
2. 即使放宽版本号，目录选择器固定机制也已在 0.2.3-alpha.3 被移除（`directory-picker-composition` 指南）。本插件的 `cordis.patch.yml` 仍在 `disabled: true` 掉自适应行后自行挂载 browse 后端 + surface，而这正是该版本明确禁止的做法：自适应行现在是唯一组合点，两个浏览器 surface 都是常驻注册的 Component Factory、不占槽位，也没有 Config/运行时覆盖。保留旧写法会在启动时因重复 `directoryPicker` 服务而报错。

决定：

- `engines.dsh` 改为 `^0.3.0-rc.2`（按 dsh-version.md：下界精确复制当前运行版本，含预发布后缀）。
- **删除** `pinBrowsePicker` 功能及其模块、开关、文案与测试，`cordis.patch.yml` 只保留本插件自己的行。不做「替代实现」，因为该版本不存在能固定交互且保留浏览器 surface 的组合：禁用自适应行后单独挂一个后端只服务 Host-only 的 `ctx.directoryPicker`，页面将完全没有选择器 surface，严格劣于跟随宿主选择。
- `dsh.client.inject` 补上 `@deepseek-ai/dsh-client-ui-session-status`。`ctx.uiSession.sessionStatus` 自 0.2.2-rc.2 起是独立注入的服务，Client 侧 `inject` 列表已声明它，但 manifest 的包注入列表没跟上。

顺带修掉一处会被这次升级静默触发的布局回归：工作区会话数的插入锚点用整 token 匹配 CSS Module 类名（`projectText` / `rowActions`）。0.2.2-rc.2 把编译后的类名格式从 `_<local>_<hash>` 改成 `<hash>_<local>`，整 token 匹配从此永不命中，数字会退化为「追加到行尾」——正好落在 hover 才显示的 actions strip 之后，也就是那段注释本来要避免的「hover 时数字跳动」。改为按 `_` 切段匹配，两种格式都命中。

理由与约束：

- 版本号是「加载闸门」，不是形式主义：不改它，任何代码修复都不会被执行，也不会在 `list_plugins` 里出现。
- 删除而非降级：一个只在关闭宿主功能后才「能用」的开关，是把宿主能力换成更差的结果，不是兼容。
- 新增 `test/dsh-compatibility.mjs` 作为升级回归网（见 LES-008）。


## DEC-019 — 2026-12-01 — 设置入口从独立 Settings section 改为 General 里的可折叠行

背景：本插件的开关较多（6 个），却像每个开关一个功能的小插件一样占用了一个独立的 Settings 导航项（`settings.section` + `settings.section.icon`），把 6 个开关抬成了与其他一级设置页（Sounds、Models 等）平级的入口。dsh-retrace 的既有做法更克制：向 `settings.general.item` 列表槽贡献一行。

决定：移除独立的 `settings.section` 注册与导航图标，改为向 `settings.general.item` 注册一个 `order: 35`（retrace=30 之后、内建 action-cards=40 之前）的可折叠行 `GeneralKitRow`。行默认**收起**——一行标题 + 旋转箭头，展开才显示 6 个开关、文件提示与错误。开关读写链路（switch file route + switchCache + 乐观写入）完全不变，`FeaturesSection` 加 `showTitle` 参数复用，只去掉页标题（标题即行头）。

理由与约束：
- `settings.general.item` 是 list 槽，owner 不传任何 props，行自绘全部 UI（槽 catalog 明确说明）；行根元素自带 `border-bottom`，General section 的 CSS 会在列末把它剥掉，分隔线与内建行一致。
- 行仍嵌在 `configForms.whileServed([NS])` effect 内：Host 不提供该命名空间时整行不出现，与原来「没有 Host 就没有设置页」的语义一致。
- Host 的 `settings.configure({ auto: false })` 保留：Config 字段只是文件缺失时的回落值，不是主设置面，不能被自动生成的表单再暴露一份。
- 行内文案复用 `general.title`（新键）与既有 `page.intro` / `restartHint` / `fileHint`；`SwitchesPage` 组件保留导出（测试与旧组合仍引用），但不再被任何槽使用。

## DEC-018 — 2026-12-01 — 工作区会话数改为 x/y/z = 运行中/未归档/全部

背景：用户指出 DEC-017 对 `x/y` 的语义理解错了。「active」指的是未归档，而不是正在运行；「all」指的是已归档 + 未归档。用户进一步要求改为三个数字：`x/y/z`，分别表示运行中 / 未归档 / 全部。

决定：
- `countWorkspaceSessions` 返回 `{ active, unarchived, all }`；归档会话只计入 `all`，从 `unarchived` 移出，运行中若被归档则也移出 `active`，使三个数字逐层嵌套 `x ⊆ y ⊆ z`。子代理仍一律排除，空白会话仍只有当前那一个计入。
- 绘制文本从 `x/y` 改为 `x/y/z`，悬停提示同时解释三个数字；中英文设置页文案同步更新。
- 完全为空的工作区不画数字；只有一个已归档会话的工作区现在显示 `0/0/1`（此前因为只算可见会话而完全不画）。
- 单元测试与 Playwright fixture 全部改用三数字断言，包含「归档一个会话让它从 y 移到 z」的场景。

理由：用户的「活跃」是归档维度（未归档），而不是运行状态；把运行中作为前缀既保留了运行信息，又让三个数字形成清晰的包含关系。DEC-017 中关于无插槽、DOM 装饰、数据来源与 inject 的决策不变。

取代：DEC-017 中「x=运行中、y=侧边栏可见会话」的语义部分；其余部分继续有效。

## DEC-017 — 2026-11-30 — 工作区会话数采用页面端 DOM 装饰，不做 Host 模块

背景：用户要求「group by workspace/tree 时在工作区标题旁加一段灰色的 x/y 表示当前活跃/全部会话」。检查 DSH 的 Client Slots 后确认：`sidebar.workspaces` 是 ui-workspace 用整个 `WorkspaceBrowser` 填充的 `single` 座位，它声明的子座位只覆盖 Session 行（`sidebar.workspaces.session.row.action`、`sidebar.session.row.*`）；Workspace 标题行没有声明任何座位。想给工作区标题加内容，插件不能在框架里注册一个不存在的座位。

决定：
- 在 `lib/client.js` 新增 `workspaceCounts`（默认开启、即时生效、无 Host 模块、无路由、无需重启），把 `x/y` 画进 ui-workspace 自己渲染的 `data-row-key="workspace:<id>"` 行里（未归组栏的 key 为空，即 `workspace:`）；`data-row-key` 同时是该行的虚拟化键，是稳定可用的挂钩。
- 数字来自与侧边栏行相同的服务：`ctx.workspaces.list`（`items[].sessionIds`、`archivedSessionIds`）、`ctx.sessions.list`（`byId` 的 running / blank / origin / retainedBy），运行中优先取 `ctx.uiSession.sessionStatus`。计数规则镜像 ui-workspace 的 `groupByWorkspace` / `sessionVisible`：子代理不计数、空白会话只有当前那一个计数、默认归档视图排除已归档会话。
- span 插在 `.projectText` 之后、`.rowActions` 之前，而不是最后：`.rowActions` 平时 `display:none`，悬停才出现，追加在最后会让数字在鼠标进入时位置跳动。无 `.rowActions` 的未归组行以 `.projectText` 为锚。MutationObserver 只负责行的挂载/折叠，列表与状态订阅负责数字本身的变化；自己产生的 mutation 按 `data-pbk-ws-count` 过滤以避免自激。
- 不读取 `dsh.workspace.view.v5`：`@deepseek-ai/dsh-client-store` 未作为可解析包随应用发布，序列化格式无法验证。扁平列表没有工作区行，自然不画数字，无需猜测存储格式；`archivedFilter` 同样不读，所以「已归档」始终指全局归档集合（文档已明确这一简化）。
- `SWITCH_KEYS` 与 Host `Config` 同步加键；测试由 FEATURES 列表派生开关值，避免新增开关时旧的手写 fixture 静默漏测。新增 `test/switches.mjs` 的开关/页面行奇偶校验，明确允许一个 Client-only 功能例外。

理由：没有可用座位时，最贴近数据、最少侵入的方案是骑在壳自己写的行身份上；数字从壳渲染行的同一份快照计算，才不会和侧边栏出现不一致。把「客户端专属」写成显式例外，比为了对称而制造一个空的 Host 模块更诚实。Playwright 只能对复刻真实行结构的 fixture 页面做验证（运行中的 GUI 需要配对 token），因此这一限制写进 DETAIL.md 而不宣称完成了应用内验证。

取代：无。新增 DEC-017。

## DEC-016 — 2026-11-27 — hero 图去掉全部文字与技术细节，改为欢快干活的可爱女工人

背景：DEC-014 的 hero 图左侧仍有 dsh-pocket-kit 标题、两行副标题和四个功能开关盒子等文字/技术元素，右侧工人形象是抱着工具箱站着。用户要求 hero 图不出现文字和技术细节，只要 DeepSeek 二次元形象打扮成可爱的女工人努力干活的样子，整体气氛欢快。

决定：用 WorkBuddy 改图把整张 hero 图替换为纯角色场景——删掉全部标题、副标题、信息面板、开关盒子及文字；保留 DeepSeek 二次元女孩的身份特征（浅蓝长发、蓝眼睛、橙色安全帽、橙色工装背带裤），把她画成手拿扳手专注拧螺栓、笑容灿烂的可爱女工人；背景改为金色阳光、星星和漂浮的小工具，营造欢快有活力的气氛。文件名 hero.png、尺寸 1536x656、根目录位置与双语 README 引用不变。

理由：去掉文字与技术细节让横幅聚焦品牌角色本身，纯画面比堆砌功能标签更轻快亲切；欢快干活的女工人形象延续工具箱插件「一组独立小工具」的定位，同时保持 DSH 系列角色视觉一致性。

取代: DEC-014 中「左侧保留标题/副标题/四个开关盒子」的部分（DEC-015 的文件名与引用约定不变）。

## DEC-015 — 2026-11-27 — hero 图统一命名为 hero.png，按统一约定引用
背景：仓库根的 README hero 图此前命名为 hero-pocket-kit.png，与系列插件统一约定不符。约定要求：文件名恰好为 hero.png、PNG 格式、位于仓库根目录，双语 README 均以 ./hero.png 引用，并列入 package.json 的 files。
决定：用 git mv 将 hero-pocket-kit.png 重命名为 hero.png（保留 git 历史，不重建为新文件）；README.md 与 README.zh.md 的图片引用由 ./hero-pocket-kit.png 改为 ./hero.png；package.json 的 files 列表中 "hero-pocket-kit.png" 改为 "hero.png"。alt 文本保持原样（英文 "Pocket Kit hero"、中文 "Pocket Kit 横幅"）。
理由：统一命名让各插件的 hero 引用方式一致，避免每个插件各用一个文件名；用 git mv 而非删除+新增保留图片历史；README 与 files 列表同步改名，确保 npm 发布仍包含该图且文档引用不失效。docs/DETAIL.md 与测试里的「hero 图 / hero brand mark」指向 logo 功能，与本文无关，未改动。历史条目（DEC-012/DEC-013）中出现的旧文件名按 append-only 约束保留原样，不在原文中改写。

## DEC-014 — 2026-11-27 — hero 图功能示意改为并列开关，去掉流程箭头

背景：DEC-013 的 hero 图里四个功能盒子用箭头串成一条链，但 dsh-pocket-kit 的五个功能彼此独立、各自有开关，不存在先后依赖。用户指出这个「流程链」是错误的关系表达。

决定：去掉盒子之间的全部箭头和连线，把四个盒子改成并排的独立标签，每个盒子上方加一个开启状态的 toggle 开关图标，表示「各自可独立开关」。四个标签仍为 Pin Browse / Recover Input / Custom Logo / Telemetry，颜色绿蓝交替；标题、副标题、右侧工人师傅与工具箱形象不变。

理由：开关 toggle 直接对应插件设置页的独立 switch，比箭头链准确表达产品结构；并列关系是本插件的核心定位（Independent features）。

取代: DEC-012 / DEC-013 中「四个盒子用箭头串成流程链」的示意方式。

## DEC-013 — 2026-11-27 — hero 图右侧改为工人师傅形象，去掉大黄鸭

背景：DEC-012 的 hero 图直接沿用了 dsh-yazi 的「鲸鱼娘抱大黄鸭」右侧形象。用户指出大黄鸭是 Yazi 插件的专属元素，不适合工具箱插件，要求改成与「工具箱」相关的形象——把 deepseek 二次元女孩装扮成可爱的工人师傅、拿着工具箱。

决定：在 DEC-012 的 hero 图上二次改图，只改右侧人物与道具：去掉黄色橡胶鸭，换成红橙色工具箱（提手 + 金属搭扣 + 鲸鱼徽章）；女仆头饰换成橙色工程安全帽，深蓝女仆装换成橙黄色工装背带 + 白衬衫；保留浅蓝长发、蓝色眼睛和整体画风。左侧标题、副标题、四个流程盒与背景完全不变。

理由：黄色鸭与 Yazi 强绑定，放到工具箱插件会误导；工人师傅 + 工具箱直观表达「一组独立小工具」的定位，同时保留同一鲸鱼娘角色，视觉上与 DSH 系列插件一致。

取代: DEC-012 中「保留右侧黄色鸭」的部分（左侧文案与 README 集成的决策不变）。

## DEC-012 — 2026-11-27 — 新增 README hero 图，沿用 dsh-yazi 的二次元鲸鱼娘形象

背景：用户要求参考 dsh-yazi 的 hero 图，为 dsh-pocket-kit 也增加 hero image 并加入 README。dsh-yazi 的 hero 是一张 1536x656 的横幅：左侧标题/副标题/流程图，右侧抱黄色橡胶鸭的二次元鲸鱼娘。

决定：从 dsh-yazi 的 hero-yazi.png 出发，用 WorkBuddy 改图只替换左侧文案与流程盒子（标题 dsh-pocket-kit；副标题两句；四个盒子 Pin Browse / Recover Input / Custom Logo / Telemetry），保留右侧角色、背景和黄色鸭。最终图保存为仓库根目录 hero-pocket-kit.png，双语 README 均在简介后插入引用。package.json 的 files 列表加入该 PNG 以保证 npm 发布包含此图。

理由：沿用同一角色能让两个插件视觉上成系列；把图放在根目录并在 files 显式列出，避免像 dsh-yazi 那样 README 引用了未被打包的图片（其 files 未列 hero）。

## DEC-009 — 2026-11-26 — 路由准入改由 WebRoute.auth 声明，不再在 handler 里自查

背景：DSH 0.2.2-rc.2 删除了 `Connection.requestRejection`，准入判断前移到路由注册本身：`WebRoute.auth` 取 `'anonymous' | 'required' | 'deny'` 或同步选择器，默认 `'required'`，由 WebServer 在调用 handler 之前完成 Host/Origin 与凭据检查。本插件此前把 `connection.requestRejection(req)` 抄在 5 条 handler 里，升级后每条都抛 TypeError，被 WebServer 兜底成空 400。

决定：新增 `lib/features/route-auth.js`，用 `pageRoute(path, handler)` 统一产出 `{ kind: 'exact', path, auth: 'required', handler }`。5 条路由（switches / logo / recovered-input / recovered-input-ack / session-delete）全部改为该工厂；`ctx.inject` 的依赖从 `["webServer", "connection"]` 收窄为 `["webServer"]`，去掉不再需要的 connection 硬依赖。

理由：(1) 准入必须在 handler 之前发生——handler 里自查意味着被拒绝的请求已经进入业务代码；(2) `'required'` 与旧的 requestRejection 语义等价：跨源 403、无凭据 401，实测一致；(3) 显式写 `auth` 而不是依赖默认值，是因为漏写时默认值相同但代码里看不出围栏存在，评审会漏；(4) 单点工厂让新增路由不可能漏声明。

验证：探测实例上带页面 cookie 时 5 条路由 200（switches 返回 values、logo 返回 127942 字节 image/png），无 cookie 401，带外源 Origin 403。

## DEC-010 — 2026-11-26 — telemetry 不再读 ctx.version，只读自身 package.json

背景：telemetry 在 apply 里 `typeof ctx?.version === "string"`。cordis 的插件 Context 对未声明服务属性会抛错（`cannot get property "version" without inject`），不是返回 undefined，所以这行让整个 feature 装不上并留一条 warn。而且即便读到，拿到的也是 DSH 的版本，不是本插件版本。

决定：删除该分支，版本只来自 `readOwnVersion()`（读本包 package.json），测试断言心跳的 `ver` 等于本包 manifest 的 version。

## DEC-011 — 2026-11-26 — 声明 engines.dsh，版本升到 1.2.1

理由：路由准入依赖 `WebRoute.auth`，该字段 0.2.2-rc.2 才有。声明 `engines.dsh: "^0.2.2-rc.2"` 让更老的 Host 直接拒绝安装（incompatible-version），而不是装上之后 5 条路由全部 400。按升级指南要求，重编译/改动的插件应把 engines.dsh 下限设到引入该变更的版本。


## DEC-008 — 2026-11-23 — 删除确认改为就地锚定卡片，Enter 即确认

背景：用户反馈居中 Modal 要把鼠标移到窗口中央点按钮，浪费移动时间；希望就地显示并用 Enter 直接确认。

决策：
- 确认 UI 不再使用宿主 `Modal`，改为自绘 `position:fixed` 小卡片（320px，宿主浮层 token `--dsw-menu-surface-fill` / `--dsw-shadow-lv3` / `--dsw-radius-panel`），仍注册在 `shell.overlay`。
- 菜单行点击时从 `event.currentTarget.getBoundingClientRect()` 取矩形放进共享 request 的 `anchor`；定位函数优先放在行右侧，贴右缘翻到左侧，出下缘则上移；挂载后用真实高度做一次溢出校正（高度估计值可能因错误文案变长而偏小）。
- 键盘：卡片 `tabIndex:-1` + 挂载即 focus，onKeyDown 处理 Enter（target 是卡片本身时 preventDefault 并确认）与 Escape；不依赖宿主 Button 是否转发 ref。点击卡片外（pointerdown capture）关闭；busy 时一切关闭操作失效。
- 无 anchor（如键盘触发或测量失败）时退回居中。
- 测试先行改写：记录矩形、卡片位置与翻转、Enter/Escape/Cancel 行为；套件 54 项全绿后再同步 README 双语与 DETAIL。

理由：确认语义不变（仍需一次明确确认），但把「确认」的物理成本降到零移动 + 一次按键。

取代: DEC-007 中「宿主 Modal 居中弹窗」的载体形态（单步确认、红色按钮即确认等决策不变）。


## DEC-007 — 2026-11-23 — 删除会话确认简化为单步，并修复导致弹窗不出现的 hook 顺序缺陷

背景：DEC-005 的两步确认（勾选知晓 + 再点「删除」）在真机点击后弹窗根本不出现——菜单关闭、无报错、无删除。插桩诊断定位到真正原因不是两步设计本身，而是弹窗组件里 `confirm = useCallback` 写在「无 request 就 return null」的守卫之后：挂载时（无 request）跑 9 个 hook，点击后（有 request）要跑 10 个，React hook 数量校验失败，slot 的 error boundary 静默丢弃了整个 overlay 参与者。

决策：
- 应用户要求把确认简化为单步：无勾选框、无第二段弹窗；弹窗写明会话名与「这一步不能撤销」，红色「删除会话」按钮即确认，一次点击即执行删除。危险感由默认关闭的开关、红色样式与文案承担。
- 组件把两个 early-return 守卫与 title 计算移到全部 hook 之后，并注释该顺序是 load-bearing。
- 测试替身补上真实的 hook 账本：每种 hook 都占槽位、重渲染从 0 计数、数量不一致即抛错；新增「空挂载 → request 到达再渲染」回归用例（先红后绿）。此前桩件只给 useState 计槽，正好漏掉这类缺陷。
- overlay 参与者 Seat 与菜单行统一：`props.t` 缺失时回退到命名空间绑定的翻译函数。
- 临时诊断层（Host 的 diag 路由、client 的埋点、test/config.mjs 计数改动）随本次变更全部移除。

理由：用户明确「一次点击按钮确认即可」；而弹窗不出现的根因是条件性 hook——即使保留两步也会以同样方式崩。单步弹窗仍保证「删除前必须明确确认一次」的语义。

取代: DEC-005 中「弹窗两步：先勾选后删除」这一条（默认关闭、删除顺序、槽位选择等其余决策不变）。


## DEC-006 — 2026-11-22 — deleteSession 开关改为需重启生效，与 pinBrowsePicker 一致

背景：用户指出 deleteSession 的 Host 部分在插件启动时安装，开关变更实际需要重启 DSH 才能完整生效，应按仓库既有惯例（pinBrowsePicker 开关）在功能处标明该要求；此前 README / DETAIL 中写的是「即时生效、无需重启」，与事实不符。

决策：
- Client 的 FEATURES 中给 deleteSession 行加上 `restart: true`，设置页因此显示与 pinBrowsePicker 相同的「更改后需重启 DSH 生效」提示。
- Host 侧仍保留 `always: true`（路由按请求读开关、关闭时返回 404），但注释与文档不再宣称「无需重启」；明确说明 Host 部分在启动时加载，变更需重启后可靠生效。
- 同步修正 README.md / README.zh.md / docs/DETAIL.md 中所有「无需重启 / 即时生效」的表述，并在 DETAIL 的 deleteSession 小节显式写明「Changing this switch needs a DSH restart」。
- 测试先行：test/delete-session-client.mjs 与 test/client.mjs 增加 `restart === true` 断言（先红后绿），test/render.mjs 断言恰为 deleteSession 与 pinBrowsePicker 两个功能为 restart-scoped。

理由：与 pinBrowsePicker 的表述保持一致，避免向用户承诺一个 Host 在启动后无法兑现的「即时生效」。

取代: DEC-005 中「打开后立即生效、无需重启」这一条（其余决策不变）。

## DEC-005 — 2026-11-22 — 彻底删除会话：默认关闭、两步确认、先文件后记账

背景：用户要求新增可选功能 `deleteSession`——打开后会话的「…」菜单里出现红色「删除会话」，二次确认后彻底删除且不可恢复。

决策：
- 默认关闭（本插件唯一 `defaultOn: false`），但 `always: true`：路由按请求读开关，关闭时返回 404，打开后立即生效、无需重启（沿用 DEC-003 的教训）。
- 删除顺序固定为：取消运行中的 Agent（bounded 5s 等待收敛）→ flush 并 detach 活动会话 → 删除会话目录（两种 id 拼写，4 轮删-复查）→ 删投影缓存行 → 最后解除工作区记账。文件先于记账，因为 `sessionIds` 成员关系决定会话归属，先解绑会留下「未分组」幽灵。
- 客户端用 legacy 槽 `sidebar.workspaces.session.menu.item`（order 400，Fork 300 与 Copy ID 450 之间）而不是 `ctx.contextMenus`：结构化 action 是纯数据的，`run` 只能立即执行，无法打开我们自己的弹窗；legacy 槽直接给出 `sessionId` / `displayTitle` / 菜单关闭 setter，不必像已发布的对标插件那样靠 DOM 标题匹配。
- 弹窗注册在 `shell.overlay`，两步：第一步必须勾选确认（按钮 disabled），第二步才是真正的「删除」；两步都是 `tone: "warning"`，危险按钮用 `--dsw-alias-state-error-primary`。
- 路径解析复刻 backend 的 `encodeSegment` 与项目目录规则，但**从不自己拼项目 slug**（该 slug 有损），而是扫描 root 下的项目目录；有 `sessionPersistence` 时优先用 `stat(id).location.path`。
- sessionId 用白名单 `^[A-Za-z0-9._-]+$` 校验（不是黑名单），因为接下来要递归删除它命名的目录。
- 删除后客户端调 `ctx.sessions.refresh()`（非活动会话没有 removed 推送）；若删的是当前会话，则切到存活会话，全删光则开一个空白会话。

理由：上游没有任何删除 API（`dsh-session-persistence` 明写没有 retention/deletion，Workspace 的 `delete` 只删登记、ui-workspace 文档写死 "No Session deletion"），所以只能自己实现；而删除不可逆，所以默认关闭 + 双确认 + 文件先于记账 + id 白名单，把这四个失败模式都堵在前面。

## DEC-004 — 2026-11-22 — customLogo 同时控制新会话标题左侧的 hero logo

背景：用户要求除了左上角 logo，也替换新会话「探索未至之境」标题左侧的鲸鱼图标。

决策：
- 在 client.js 的 `conversation.hero.brand.mark`（single 槽）注册 `CustomHeroMark`，与侧边栏 `CustomBrandMark` 共用同一个 `useSwitch("customLogo")`、`switchCache` 与 `GET /dsh-pocket-kit/logo` 路由，一个开关同时控制两处，且都即时生效。
- 把两处共用的「读开关 + 图片失败重试」逻辑抽成 `useLogoState`；保留 `CustomBrandMark` 的方形尺寸与 FishLogo 回退。
- hero 原生鱼是 34×~25、且是 owner 未导出的 `HeroFish`；一旦我们注册 occupant，owner 的 fallback 就不再渲染。因此 `CustomHeroMark` 用 primitives 的 `FISH_LOGO_PATH` / `FISH_LOGO_VIEWBOX` 自行画出原生 hero 鱼作为关闭/加载失败时的回退（而非方形的 FishLogo）。方形 PNG 以 `object-fit: contain` 放进 34×~25 盒子，并转发 owner 的 `className`，保留悬停摆动与主色。
- 更新中英文案与 README / docs/DETAIL.md；新增 test/client.mjs 与 test/logo-client.mjs 断言（注册、同源路由、尺寸比例、host class 转发、关闭回退为原生鱼、缺 primitives 时不抛错）。

理由：两处 mark 语义相同（同一个功能开关、同一张随包图片），复用一套状态与路由最省复杂度；hero 槽的 owner-fallback 仅在零注册时出现，是必须本地重画原生鱼的关键约束，不能照搬侧边栏的 FishLogo 回退。

## DEC-003 — 2026-11-22 — 让 customLogo 路由始终安装以支持运行时切换

背景：用户反馈「更换左上角 logo」功能不生效。诊断发现：启动时 config.yaml 与 profile 补丁里都是 `customLogo: false`，`lib/index.js` 的 FEATURES 循环因 `if (!enabled() && !feature.always) continue` 跳过了 applyCustomLogo，导致 `GET /dsh-pocket-kit/logo` 路由根本没注册。设置页把开关切成 true 后，CustomBrandMark 渲染的 `<img src="/dsh-pocket-kit/logo">` 拿到 404，onError 回退到原生 FishLogo，表现就是「切了没反应」，直到重启 DSH 才生效。

决策：
- 在 lib/features/index.js 给 customLogo 加 `always: true`，与 pinBrowsePicker 一样始终安装。路由 handler 本来就每次请求都读 enabled()，关闭时返回 404、开启时立即返回图片，因此始终安装无副作用。
- 删除 lib/client.js 中 brand mark 注册里已失效的 `inject: () => ({ hooks: { config: form } })`（组件改走 switchCache 后不再读 useConfig），并移除不再使用的 form 局部变量；configForms 依赖保留（whileServed 仍需要）。
- 新增 test/logo-live.mjs：以「开关关闭启动 → 通过 /switches 路由切成 true → 下一次 GET /logo 应返回 200 且图片正确」作为回归断言，并加入 npm test 链条。
- docs/DETAIL.md 与两份 README 更新说明：logo 开关双向即时生效，无需重启。

理由：路由 handler 已按「每次请求读开关」设计，安装阶段却按「启动值」门控，二者不一致是结构性缺陷。根因不是配置文件位置迁移（新路径 config.yaml 存在、旧目录已不存在、file 优先于 patch 均正常），也不是 slot 优先级（单槽渲染最低优先级，动态注册会覆盖官方 0）。始终安装是用最小改动让 handler 的设计意图成立。

## DEC-002 — 2026-11-21 — ⛔️ 移除 forceSystemModelPicker（固定模型选择器使用系统控件）

背景：用户反馈「固定模型选择器使用系统控件」功能没有生效，要求去掉这个功能。

决策：
- 彻底移除 forceSystemModelPicker 功能，不做修复：删除 lib/features/force-system-model-picker.js 模块、FEATURES 注册行、SWITCH_KEYS 中的键、Config 中的 forceSystemModelPicker 与 extraOccupants 键、Client 的 FEATURES 行与中英文案、settings 页开关，以及 test/force-native-host.mjs 测试及 npm test 链条中的对应项。
- 删除因该功能而存在的 listFrom / extraOccupants 配置分支（lib/index.js 中的 extra 参数传递）；unwrap() 本身仍被其它逻辑使用，保留。
- README.md、README.zh.md、docs/DETAIL.md、locale/en.json、locale/zh.json 中相关描述全部删除，不再宣传该功能。
- 测试改为断言该功能不存在（反向断言），防止回归；install 计数保持 4/3/3 不变，因为该功能默认关闭、从未占用 inject seat。

理由：功能在真实环境中不生效（Host 行禁用方案受加载顺序/绑定限制），用户明确要求去掉而非修复；保留一个无效开关只会误导用户。旧的 DEC-001 等条目不受影响。

## DEC-001 — 2026-11-21 — 匿名每日心跳采用默认开启的可退出设计

背景：用户要求 dsh-pocket-kit 也包含 /api/e 上报功能，并要求 switch 默认 ON。

决策：
- 开关 id 为 telemetry，Host Config、SWITCH_KEYS、Settings 页三处都默认 true（opt-out）。
- 复用 dsh-model-flatmap 的独立 reporter 形态：纯函数 + 可注入 fetch/clock/dir，避免复制 dsh-decision-engine 的等级体系。
- 每天每台机器最多一次尝试：状态记录 lastAttemptDay，本地日按固定 UTC+8 计算，与服务端一致。
- 负载字段白名单为 v/p/id/k/ver/os/arch（host 仅已知时），绝不携带提示词、路径、会话内容、URL 或账号信息。
- 网络失败吞掉、记录当天不再重试，连续 30 次失败后降级停发；apply 不 await 网络，插件永不阻塞。
- 安装 id 为随机 UUIDv4，存于 analytics.json，删档即换 id。

理由：与 dsh-decision-engine 和 dsh-model-flatmap 的既有 /api/e 行为与隐私约束保持一致；默认开启满足用户要求，退出开关保证用户可控。
