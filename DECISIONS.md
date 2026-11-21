<!-- APPEND-ONLY LOG: 新条目插入到此行之后 -->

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
