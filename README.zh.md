# dsh-pocket-kit

[English](README.md) · 简体中文

Pocket Kit（口袋工具箱）— 一组彼此独立的 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 小功能。所有开关收在 **设置 → 常规** 里的 **口袋工具箱** 可折叠子项中（和 dsh-retrace 一样），不再是单独的插件设置页；除唯一会删除数据的那一项外，默认全部开启。

![Pocket Kit 横幅](./hero.png)

![Pocket Kit 图标](icon.svg)

## 功能

### 找回被吞掉的输入 —— `inputRecovery`

当某一轮在失败（error / interrupted / aborted）前已经吞掉了你发出的提示时，文字会被保存，并以「放回输入框」横幅重新显示在对话里。记录存在 `$DSH_HOME/plugins/dsh-pocket-kit/recovered-input.json`（`DSH_HOME` 未设置时才回退到 `~/.dsh`）；旧地址 `$DSH_HOME/dsh-pocket-kit/` 里的数据会在启动时一次性搬过去。

[![输入框上方的找回输入横幅](lib/assets/lost-input.png)](lib/assets/lost-input.png)

### 工作区会话数 —— `workspaceCounts`

侧边栏按工作区分组或用目录树时，每个工作区标题右边会多出一段灰色的 `x/y/z`：

- `x` —— 正在运行的会话数
- `y` —— 未归档会话数
- `z` —— 全部会话数（未归档 + 已归档）

三个数字逐层包含（`x ⊆ y ⊆ z`）：会话归档后从 `y` 移到 `z`；正在运行的会话若被归档，只计入 `z`。子代理一律不计入，空白会话只有当前打开的那一个才计入；运行与否取自会话行状态圆点所用的同一份状态表。未归组一栏也会计数。扁平列表没有工作区标题，因此不会出现这段文字。

鼠标悬停在数字上会显示说明（「N running, M unarchived, K total」）。这个功能只在页面端运行且即时生效：在设置页切换开关会立刻画上或清除数字，无需重启。

[![工作区标题上的灰色 x/y/z 会话数](docs/assets/workspace-counts.png)](docs/assets/workspace-counts.png)

### 更换 Logo —— `customLogo`

把侧边栏左上角、以及新会话「探索未至之境」标题左侧的两处鲸鱼图标都换成插件自带的鲸鱼娘插画，图片位于 `lib/assets/whale-girl.png`。图片随包分发，且刻意不可配置——DSH 不要求 SVG，因为这些 Logo 是可接收任意元素的插槽，而不是文件路径。

[![鲸鱼娘 Logo](lib/assets/whale-girl.png)](lib/assets/whale-girl.png)

### 彻底删除会话 —— `deleteSession`

在会话行的「…」菜单里加一项红色的**删除会话**。点开是在菜单行旁边就地弹出一个小确认卡片（不再居中大弹窗），写明会话名与「无法撤销」；按一下 Enter 或点红色「删除会话」按钮，会话就真的消失。Esc 或点卡片外部即取消：日志目录、投影缓存行、工作区记账（成员关系、置顶、归档）全部清掉。正在运行的会话会先被取消并 flush，避免删完之后又被回写重建。删掉的会话同时从侧边栏消失；如果删的正是当前打开的那个，界面会切到一个还在的会话上。

**默认关闭**，因为这是本插件里唯一没有后悔药的动作——没有回收站，归档也不等于删除。在设置页打开 `deleteSession` 开关后**需要重启 DSH 才能生效**（插件的 Host 部分在启动时加载）。

确认只有一步：菜单里点「删除会话」已经点名了目标会话，卡片就地出现、自动拿到键盘焦点，Enter 即确认、红色按钮点下去也确认。危险感由「默认关闭 + 红字样式 + 弹窗写明后果」承担，不再叠加勾选这类仪式。菜单项位置在 Fork 与 Copy ID 之间。

### 匿名每日运行心跳 —— `telemetry`

每天**最多一次**向 DSH 公共统计接口（`https://dsh.zuos.us/api/e`）发送一条极小的匿名请求，用于统计有多少机器在运行本插件。请求体只包含随机安装 ID、插件 ID/版本、操作系统与架构——绝不包含提示词、文件路径、会话内容、服务提供方地址或账号信息。**默认开启**（可关闭）；在设置页关掉 `telemetry` 开关即停止上报。状态保存在 `$DSH_HOME/plugins/dsh-pocket-kit/analytics.json`；删掉该文件即生成一个新的匿名 ID。网络失败绝不会影响插件本身。

更多细节、HTTP 接口和「工作原理」说明见 [docs/DETAIL.md](docs/DETAIL.md)。

## 开发

```sh
npm test   # 二十个测试套件，最后一个是与 DSH 版本的兼容性契约
```

新增功能：在 `lib/features/index.js` 中注册，把开关名加入 `lib/config-file.js` 的 `SWITCH_KEYS`，并把文案键加入客户端的字典。详见 [docs/DETAIL.md](docs/DETAIL.md#adding-a-feature)。

面向页面的 Host 路由一律通过 `lib/features/route-auth.js` 的 `pageRoute()` 注册，它会声明 `auth: "required"`，由 WebServer 在 handler 之前完成准入；不要在 handler 里自查请求来源。

要求 DSH 版本 `^0.4.0-rc.2`（已写入 `engines.dsh`）。

目录选择器**不再固定**。DSH 0.2.3-alpha.3 把 `directory-picker` 变成该交互的唯一组合点：它在每次启动时采样宿主事实，两个浏览器端 surface 都是常驻注册的 Component Factory，插件无法在不与自适应行冲突的前提下挂载指定交互。因此 *添加工作区* 跟随 DSH 自己的选择——受信任/远程/无显示 Linux 宿主使用应用内浏览器，本机环回桌面启动使用系统选择器。

`npm test` 以 `test/dsh-compatibility.mjs` 收尾：它断言本插件用到的接口在**当前安装的版本**里仍然存在。由于安装包位于 `app.asar` 内、`PATH` 上的 Node 无法穿越该归档，这项检查通过 `DSH_NODE_EXECUTABLE` 读取安装目录；一旦新版移动了某个服务、事件、插槽或 CSS Module 类名，测试就会失败，而不是等到挂载时静默失效。

## 许可证

MIT
