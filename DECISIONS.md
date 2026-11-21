<!-- APPEND-ONLY LOG: 新条目插入到此行之后 -->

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
