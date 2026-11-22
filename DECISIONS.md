<!-- APPEND-ONLY LOG: 新条目插入到此行之后 -->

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
