<!-- APPEND-ONLY LOG: 新条目插入到此行之后 -->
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
