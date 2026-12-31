## LES-009 — 2026-12-31 — 升级到 0.4.0-rc.2 时引擎闸门仍先挡路；关联服务键的兼容层只是暂时的

背景：0.4.0-rc.2 运行后 `list_bundles` 对 dsh-pocket-kit 报 incompatible-version（requirements engines.dsh ^0.3.0-rc.2）。同时 0.4.0-alpha.1 起 Cordis 关联服务键已改为冒号形式，`uiSession.sessionStatus` 只是被静默归一化，后续版本会移除兼容；此外 0.4.0 给 workspaceRegistry 增加了原生 `deleteSession`，旧版手工清盘路径应在新宿主上让位。

教训：
1. 每次升级先改 `engines.dsh` 下限，再核对 `cordis-associate-colon` 中 inject/get 的服务键（属性访问不改）。
2. 新宿主提供官方删除入口时，应优先使用它（停止/释放、日志、注册表、事件一步完成），插件自己的旧路径仅作回退并保留缓存清理。
3. 兼容性探针必须检查新版本的关联键与服务；只改版本号会把运行时断裂留到下一次。

<!-- APPEND-ONLY LOG: 新条目插入到此行之后 -->
## LES-008 — 2026-12-15 — 「插件升级后消失」先看 engines 闸门；兼容性测试必须读真实安装

背景：DSH 升到 0.3.0-rc.2 后本插件在设置里整行不见，`list_plugins` 里也没有条目，`plugin_manager.set_plugin` 报 `unknown-plugin`。21 个测试套件当时全绿。根因有两层，且第二层被第一层完全掩盖：

1. `engines.dsh` 还是 `^0.2.2-rc.2`。SemVer 预发布语义下 `0.3.0-rc.2` 不落在该范围内，宿主在组合阶段跳过整个 bundle——不是激活失败，是**没有行**。所以任何「插件报错」方向的排查都会扑空。
2. 放宽版本号后才会撞上真正的 API 断裂：目录选择器固定机制在 0.2.3-alpha.3 已被移除（自适应行成为唯一组合点，浏览器 surface 改为常驻 Factory）。旧 patch 会在启动时制造重复 `directoryPicker` 服务。

为什么全绿：套件全部只跑本仓库代码，从不问「宿主里还有没有这个东西」。LES-007 记的正是同一类事故——桩提供的是「旧世界仍然存在」这个前提。这次连桩都不涉及，纯属没人核对安装目录。

教训：
1. 升级宿主后第一件事是 `cordis_inspect` 的 `Runtime.getVersion` + 读 `docs/upgrade-guide/README.md`，然后**先核对 `engines.dsh`**。插件「整行不见」优先怀疑闸门，而不是代码异常。
2. 兼容性测试要断言「被用到的表面在新宿主里仍存在」，并且**从安装目录读**，不要用桩。安装目录在 `app.asar` 里，`PATH` 上的 Node 无法穿越该归档（`existsSync` 直接 false，会静默走成 SKIP），必须用 `DSH_NODE_EXECUTABLE` + `ELECTRON_RUN_AS_NODE=1` 起子进程探测。跳过要打印 SKIP，绝不能算通过。
3. 被删除的能力要区分「能替代」与「不能替代」。目录选择器固定属于后者：禁用自适应行后单独挂后端只服务 Host-only 服务，页面会完全没有选择器 surface——这比跟随宿主更差，所以正确动作是删除功能，而不是降级保留。
4. 升级会静默打断「按类名/结构定位 DOM」的装饰型功能。本次 `projectText` / `rowActions` 的整 token 匹配因 CSS Module 类名格式从 `_<local>_<hash>` 变成 `<hash>_<local>` 而永不命中，症状是数字跑到 hover 才出现的动作条之后（视觉上是「hover 时跳动」），没有任何报错。这类锚点要按分隔段匹配并覆盖两种格式，测试 fixture 必须用**真实编译后的类名**，用裸 `projectText` 的替身会结构性漏测。

## LES-007 — 2026-11-26 — 用「旧 API 的桩」写的单元测试会把升级断裂整片放过去

背景：DSH 升级到 0.2.3-alpha.2 后插件看起来「无法挂载」。真实原因是 5 条路由的 handler 都在调 0.2.2-rc.2 已删除的 `connection.requestRejection`，每次请求抛 TypeError，被 WebServer 兜底成空 400 且不打用户可见日志。开关文件读不到 → 设置页 `SwitchesPage` 因为 `values === undefined` 一直返回 null → 用户看到的是一张空白设置页，第一反应是「插件没挂上」。17 个测试套件当时全绿。

为什么全绿：每个测试 harness 都自己造了 `connection: { requestRejection: () => undefined }`。桩提供的是「旧世界里该 API 存在」这个前提，于是被测代码调用它永远成功——测试验证的是桩，不是宿主。这类断裂的判据很明确：**桩里出现的 API 名，若在目标版本里已不存在，则测试对该 API 的存在性完全不设防**。

教训：
1. 升级宿主版本后，第一件事是拿桩里出现的每个服务方法去新宿主里 grep 一遍；不在的就是定时炸弹。
2. 围栏/准入类断言要断言「注册上声明了什么」（`routes[0].auth === 'required'`），而不是断言「handler 收到拒绝后返回什么」——准入前移后，后者连能执行的前提都没了。
3. 造桩时要按新宿主的真实形状造（`webServer` + 不含 requestRejection 的 connection），并加一条静态扫描断言源码里不出现旧调用；新增路由就不可能悄悄退回旧写法。
4. 「插件挂不上」这类报告要先分清是 Host 装载失败、Client 注册失败，还是某条路由失败导致页面自渲染空——本例是第三种，Host 条目 fiberPhase 是 active，完全正常。


## LES-006 — 2026-11-23 — 「先空挂载、后有内容」的组件里，hook 不能放在 early return 之后；测试替身必须像 React 一样数 hook

背景：删除确认弹窗常驻注册在 shell.overlay：无 request 的第一次渲染 return null，request 到达的第二次渲染 Modal。`confirm` useCallback 写在守卫之后，真实 React 两次渲染的 hook 数 9→10 不一致，直接拒绝该组件重渲染，error boundary 静默吞掉——用户看到的现象是「点了菜单项，菜单关闭，弹窗从不出现，也没有任何可见报错」，而本地 16 个测试套件全绿。

教训：凡是「挂载时返回 null、之后才渲染内容」的常驻参与者（overlay、条件卡片），任何 hook 放在条件 return 之下都会造成 hook 数量漂移，这是 Rules of Hooks 的经典事故形。修法固定：先调用全部 hook，守卫与提前返回放最后。测试替身要能拦住它：fake React 的 useState/useEffect/useCallback/useMemo/useRef 全部要消耗槽位，mount 夹具重渲染要归零计数并与首次数量比较，不一致即抛错——只给 useState 计数的桩件恰好放走这类 bug。排查手法同样值得记录：出现「操作无反应且无报错」时，先给组件的挂载/每次渲染/元素构建埋点确认执行到了哪一步，再去想样式或路由；「渲染函数被调用但产物未出现」几乎总是渲染中途抛错被边界吞了。


## LES-005 — 2026-11-22 — 删除会话时，dispose 阶段的 flush 会把刚删掉的目录重建回来

背景：实现 `deleteSession` 时，先 `rm -rf` 会话目录、再让活动会话走正常 dispose，结果目录又出现了——持久化层在 `session/disposed` 时做最后一次 drain，`open(path,'a')` 会把不存在的日志当成新文件创建，于是留下一个没有 header 的坏日志（若整个目录已被删，则 append 报 ENOENT 并把 writer 卡死）。

教训：删除一个「仍被 writer 持有」的会话，顺序必须是「先让它安静，再删文件」：cancel → 有界等待收敛 → flush → detach（走 store 自己的 teardown，仍会发 `session/disposed`）→ 删目录。而且删完之后要再扫一遍确认，因为 teardown 可能比我们的 `rm` 更晚落地；删「整个会话目录」而不是只删日志文件，可以顺带清掉 `session.lock`，也避免 append 路径重建出无 header 的文件。

## LES-004 — 2026-11-22 — 占用 single 槽后，owner 的 fallback 就消失了

背景：为替换新会话标题左侧的 hero 鱼而注册 `conversation.hero.brand.mark` 时，原以为关闭开关时只要不渲染即可退回宿主自带的 `HeroFish`。但渲染器源码表明：single 槽的 owner fallback 只在 `entriesOfSlot(key).length === 0` 时渲染；一旦有注册项，即使组件返回 null 也只会得到空的 dead-cell，而不是 owner 的 fallback；唯一的注册项抛错同样退化成空锚点。

教训：给带 fallback 的 single 槽写替换组件时，关闭/失败态必须自己画出等价的原生内容，不能依赖 owner fallback。先读渲染器的 outlet 逻辑确认 fallback 触发条件，并且让组件在依赖常量（如 primitives 的路径）缺失时安全降级而不是抛错。侧边栏方形 FishLogo 与 hero 的 34×~25 原生鱼是两种不同图形，回退要分别处理。

## LES-003 — 2026-11-22 — 支持运行时切换的功能不能用启动值决定「是否安装」

背景：customLogo 的路由 handler 每次请求都读开关，看起来支持即时切换；但安装阶段用启动时的开关值把它整个跳过。开关在启动时是关的，用户在设置页打开后，客户端开始请求一个从未注册的路由，拿到 404 后回退到原生图标，表现为功能失效，而且现有 14 个测试套件全绿——它们要么直接用默认开启的开关驱动，要么只单独测组件，没有覆盖「关闭启动 → 打开 → 路由可用」这条链路。

教训：判断一个「开关控制的功能」是门控安装还是始终安装，要看它的关闭语义——如果关闭时只是一个降级响应（如 404、空数据、回退图标），就应当始终安装并在调用点读开关；只有关闭时必须彻底不占用 seat/副作用的功能才做启动门控。写这类功能的测试时，必须包含「关闭启动再打开」的用例，否则 handler 与安装器的不一致会被结构性漏测。

## LES-002 — 2026-11-21 — 删除默认关闭的功能时，不要想当然地改 install/inject 计数

背景：移除默认关闭的 forceSystemModelPicker 时，我预测 config 测试里的 installed.length 会从 4/3/3 降到 3/2/2，改完反而让测试变红。原因是该功能默认关闭，从未在默认路径占用 inject seat；基线本来就是 4/3/3。

教训：改动测试期望值前，先用探针脚本在「原始代码」和「改后代码」上实测计数，确认变化确实由本次改动引起；默认关闭的功能在默认路径上可能完全没有可观测副作用，删除它不应改变与它无关的计数断言。

## LES-001 — 2026-11-21 — 新增默认开启的 Host 功能时，测试里的 apply() 会触发真实网络

背景：为 telemetry 写测试后，完全无关的 host/config 测试开始产生真实 /api/e 请求。

教训：任何默认开启、且 apply() 内触发副作用（网络/计时器）的功能，都必须在其调用 Host apply() 的测试文件顶部把 globalThis.fetch 打桩；否则测试会依赖外网且产生不可控上报。
