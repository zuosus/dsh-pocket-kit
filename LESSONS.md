<!-- APPEND-ONLY LOG: 新条目插入到此行之后 -->

## LES-001 — 2026-11-21 — 新增默认开启的 Host 功能时，测试里的 apply() 会触发真实网络

背景：为 telemetry 写测试后，完全无关的 host/config 测试开始产生真实 /api/e 请求。

教训：任何默认开启、且 apply() 内触发副作用（网络/计时器）的功能，都必须在其调用 Host apply() 的测试文件顶部把 globalThis.fetch 打桩；否则测试会依赖外网且产生不可控上报。
