/**
 * Client half of `dsh-pocket-kit`.
 *
 * The package is a small collection of independent features, so this file has
 * two jobs:
 *
 *   1. one collapsible row inside Settings → General (`settings.general.item`),
 *      like dsh-retrace does, instead of a standalone Settings section. Opening
 *      it reveals one switch per feature, all on by default. The switches live
 *      in this package's own config file (not the profile patch). Most apply
 *      live, but two rows are marked restart-scoped — `pinBrowsePicker` (its
 *      picker pair is mounted at boot) and `deleteSession` (the Host half is
 *      installed at boot) — so the row shows a restart hint and those changes
 *      apply after DSH restarts;
 *   2. the browser side of the features themselves. Today that is
 *      `inputRecovery`: when a turn fails after claiming the user prompt but
 *      before logging it, the prompt is recovered from the Host and offered
 *      back above the composer, where one click returns it to the draft.
 *
 * A Module Loader package: this file is the package `./client` export, served
 * to the page as a `window.__ModuleLoader__.load({ id, factory })`
 * registration. React and the shared primitives come from the module table
 * instead of being bundled a second time.
 *
 * ## Why this is one long file
 *
 * The Client half cannot be split across files the way the Host half is. The
 * package ships no bundler: `dsh.client` serves exactly one artifact (the
 * `./client` export) to the page, and `require()` inside the factory resolves
 * only module-table entries — never a relative path — so a second local file
 * would simply not load. The regions below are therefore the unit of
 * navigation: each one is a self-contained responsibility, and the Host half
 * (which *can* be split, and is) carries the deep explanations.
 *
 * @module dsh-pocket-kit/client
 */

window.__ModuleLoader__.load({
	id: "dsh-pocket-kit",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const React = require("react");
		const primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		const { Switch, Button, IconTrashOutlineRegular, FishLogo, FISH_LOGO_PATH, FISH_LOGO_VIEWBOX } = primitives;
		const { createElement: h, useCallback, useEffect, useMemo, useRef, useState } = React;

		//#region shared contracts

		/** Settings namespace this package Host entry serves. */
		const NS = "dsh-pocket-kit";

		/** Route that lists a Session unacknowledged recoveries (Host half owns it). */
		const RECOVERED_PATH = "/dsh-pocket-kit/recovered-input";

		/** Route that acknowledges recoveries. */
		const RECOVERED_ACK_PATH = "/dsh-pocket-kit/recovered-input/ack";

		/** Route that serves this package's bundled logo (Host half owns it). */
		const LOGO_ROUTE = "/dsh-pocket-kit/logo";

		/** Route that reads and writes the switch file (Host half owns it). */
		const SWITCHES_PATH = "/dsh-pocket-kit/switches";

		/** Route that permanently deletes one Session (Host half owns it). */
		const DELETE_PATH = "/dsh-pocket-kit/session-delete";
		/**
		 * Every feature, in Settings display order: config key plus copy keys.
		 *
		 * `defaultOn: false` marks the one feature that is opt-in: permanent
		 * deletion has no undo, so it must be asked for rather than stumbled into.
		 */
		const FEATURES = [
			// The picker interaction is a Host backend + Client surface pair, and a
			// page only receives the surfaces that were Loader rows when its boot
			// graph was composed. Swapping mid-session would leave the open page
			// driving a capability the Host no longer serves, so this switch is
			// honest about needing a restart instead of half-applying.
			{ id: "customLogo", label: "feature.customLogo.label", description: "feature.customLogo.description" },
			// Lives entirely on the page: the numbers come from Client services the
			// sidebar already feeds itself, so there is no Host half to install and no
			// restart to wait for.
			{ id: "workspaceCounts", label: "feature.workspaceCounts.label", description: "feature.workspaceCounts.description" },
			{ id: "pinBrowsePicker", label: "feature.pinBrowsePicker.label", description: "feature.pinBrowsePicker.description", restart: true },
			{ id: "inputRecovery", label: "feature.inputRecovery.label", description: "feature.inputRecovery.description" },
			// The Host half is installed at boot, so enabling this switch needs a
			// restart before the delete route and its store cleanup exist. Mark it
			// restart-scoped exactly like the picker, rather than promising live
			// activation the Host cannot deliver.
			{ id: "deleteSession", label: "feature.deleteSession.label", description: "feature.deleteSession.description", defaultOn: false, restart: true },
			{ id: "telemetry", label: "feature.telemetry.label", description: "feature.telemetry.description" },
		];

		//#endregion

		//#region styles

		/** Stylesheet identity, keyed so a reloaded bundle reuses its tag. */
		const STYLE_TAG_ID = "dsh-pocket-kit/styles";

		const CSS = [
			".pbp-section{max-width:720px;color:var(--dsw-alias-label-primary);flex-direction:column;gap:12px;display:flex}",
			".pbp-title{color:var(--dsw-alias-label-primary);margin:0;font-size:16px;font-weight:500;line-height:24px}",
			".pbp-intro{color:var(--dsw-alias-label-tertiary);margin:0;font-size:14px;line-height:22px}",
			".pbp-rows{flex-direction:column;margin:12px 0 0;display:flex}",
			".pbp-row{border-bottom:.5px solid var(--dsw-alias-border-l2);justify-content:space-between;align-items:center;gap:16px 24px;padding:16px 0;display:flex;flex-wrap:wrap}",
			".pbp-row>div:first-child{flex:1;min-width:220px}",
			".pbp-rows>:last-child{border-bottom:none}",
			".pbp-rowTitle{font-size:14px;line-height:20px}",
			".pbp-rowDescription{color:var(--dsw-alias-label-secondary);margin-top:4px;font-size:12px;line-height:18px}",
			".pbp-rowHint{color:var(--dsw-alias-label-tertiary);margin-top:4px;font-size:12px;line-height:18px}",
			".pbp-error{color:var(--dsw-alias-state-error-primary);margin-top:4px;font-size:12px;line-height:18px}",
			// One row among the General preferences: it owns its separator, which
			// the section strips when this is the last row. The header is a
			// full-width button so the whole line toggles, not just the chevron.
			".pbp-general{color:var(--dsw-alias-label-primary);border-bottom:.5px solid var(--dsw-alias-border-l2);padding:16px 0}",
			".pbp-generalHeader{width:100%;border:0;background:transparent;color:inherit;font:inherit;justify-content:space-between;align-items:center;gap:12px;padding:0;text-align:left;display:flex;cursor:pointer}",
			".pbp-generalHeader:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:3px;border-radius:4px}",
			".pbp-generalTitle{font-size:14px;line-height:20px}",
			".pbp-generalChevron{border-right:1.5px solid var(--dsw-alias-label-secondary);border-bottom:1.5px solid var(--dsw-alias-label-secondary);width:7px;height:7px;margin:0 3px 3px 0;transform:rotate(-45deg);transition:transform .15s ease;flex:none}",
			".pbp-generalChevron[data-open=true]{transform:rotate(45deg);margin:0 3px 0 0}",
			".pbp-generalBody{padding-top:12px}",
			".pbp-generalFile{margin-top:12px;word-break:break-all}",
			// The composer dock is wider than the composer card, so a bare block
			// overhangs the input box. The width/max-width below are copied verbatim
			// from the shell's own dock panel (its todo panel), so this banner lines
			// up with the panels above the composer instead of overhanging them.
			".pbp-recovery{--pbp-mark:26px;--pbp-markGap:10px;box-sizing:border-box;width:calc(100% - var(--dsh-composer-side-clearance,16px)*2 - var(--dsh-composer-dock-inset,8px)*4);max-width:calc(var(--dsh-composer-card-max-width,952px) - var(--dsh-composer-dock-inset,8px)*4);margin:0 auto 8px;position:relative;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);border-radius:12px;flex-direction:column;gap:10px;padding:13px 15px 12px;display:flex;overflow:hidden}",
			".pbp-recoveryHeader{align-items:flex-start;gap:var(--pbp-markGap);display:flex}",
			".pbp-recoveryBadge{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-secondary);border-radius:8px;flex:none;justify-content:center;align-items:center;width:var(--pbp-mark);height:var(--pbp-mark);margin-top:1px;display:flex}",
			".pbp-recoveryHeading{flex-direction:column;gap:1px;min-width:0;flex:1;display:flex}",
			".pbp-recoveryEyebrow{color:var(--dsw-alias-label-tertiary);letter-spacing:.09em;text-transform:uppercase;font-size:10px;font-weight:600;line-height:14px}",
			".pbp-recoveryTitle{color:var(--dsw-alias-label-primary);letter-spacing:-.005em;font-size:14px;font-weight:500;line-height:20px}",
			".pbp-recoveryMeta{color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap;flex:none;padding-top:3px;font-size:11px;line-height:16px}",
			".pbp-recoveryPreview{border-left:2px solid var(--dsw-alias-border-l3);margin-left:calc(var(--pbp-mark) + var(--pbp-markGap));padding:1px 0 1px 12px}",
			".pbp-recoveryText{color:var(--dsw-alias-label-primary);white-space:pre-wrap;word-break:break-word;max-height:140px;overflow:auto;font-size:13px;line-height:1.72;overscroll-behavior:contain;scrollbar-width:thin}",
			".pbp-recoveryFooter{flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 16px;display:flex}",
			".pbp-recoveryCause{color:var(--dsw-alias-label-tertiary);align-items:baseline;gap:6px;min-width:0;flex:1 1 320px;margin-left:calc(var(--pbp-mark) + var(--pbp-markGap));font-size:11px;line-height:16px;display:flex}",
			".pbp-recoveryCauseLabel{flex:none}",
			// Two lines, not one: a provider error is the only explanation the user
			// gets, and a single clipped line usually cuts it before the useful part.
			".pbp-recoveryCauseText{-webkit-line-clamp:2;-webkit-box-orient:vertical;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:normal;word-break:break-word;text-overflow:ellipsis;min-width:0;overflow:hidden;display:-webkit-box;font-size:10.5px;line-height:15px}",
			".pbp-recoveryActions{align-items:center;gap:4px;margin-left:auto;display:flex;flex:none}",
			".pbp-logo{display:block;object-fit:contain;border-radius:6px}",
			// The hero mark sits in a 34x~25 box sized for the native fish. The
			// square artwork letterboxes inside it, so no border radius and the
			// host's .fish class keeps the hover sway and primary-ink color.
			".pbp-hero-logo{border-radius:0}",
			// The delete item is a plain <button role="menuitem"> because the legacy
			// menu seat hands us no styled row: reproduce the shared menu's own
			// geometry, and take the danger color from the same token the shell uses
			// for its destructive rows.
			".pbp-dangerItem{align-items:center;gap:8px;width:100%;border:0;background:transparent;color:var(--dsw-alias-state-error-primary);font:inherit;font-size:13px;line-height:20px;text-align:left;border-radius:6px;padding:6px 8px;display:flex;cursor:pointer}",
			".pbp-dangerItem:hover{background:var(--dsw-alias-interactive-bg-hover-danger,var(--dsw-alias-interactive-bg-hover))}",
			".pbp-dangerItem:focus-visible{background:var(--dsw-alias-interactive-bg-hover-danger,var(--dsw-alias-interactive-bg-hover));outline:none}",
			".pbp-dangerItem svg{flex:none}",
			".pbp-dangerAction:not(:disabled){color:var(--dsw-alias-state-error-primary)}",
			// The confirmation floats beside the menu row, painted with the shell's
			// own menu surface tokens so it reads as the same kind of popup.
			".pbp-deleteCard{background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-layer-2));border:1px solid var(--dsw-elevation-stroke-color,var(--dsw-alias-border-l3));border-radius:var(--dsw-radius-panel,10px);box-shadow:var(--dsw-shadow-lv3,0 12px 32px rgb(0 0 0/30%));color:var(--dsw-alias-label-primary);flex-direction:column;gap:10px;width:320px;max-width:calc(100vw - 16px);padding:14px;display:flex;position:fixed;z-index:2147483000}",
			".pbp-deleteCard:focus{outline:none}",
			".pbp-deleteTitle{margin:0;font-size:14px;font-weight:600;line-height:20px}",
			".pbp-deleteFooter{justify-content:flex-end;align-items:center;gap:8px;display:flex}",
			".pbp-deleteBody{margin:0;flex-direction:column;gap:10px;display:flex}",
			".pbp-deleteName{color:var(--dsw-alias-label-primary);margin:0;font-size:14px;font-weight:500;line-height:20px;overflow-wrap:anywhere}",
			".pbp-deleteWarn{color:var(--dsw-alias-state-error-primary);margin:0;font-size:13px;line-height:20px}",
			".pbp-deleteStatus{color:var(--dsw-alias-label-secondary);margin:0;font-size:12px;line-height:18px}",
			// A Workspace header row has no seat to contribute to, so the count is
			// painted into the row itself. It has to recede: tertiary ink, one step
			// smaller than the title, tabular figures so two rows line up, and never
			// wrapping, because the row is a fixed 32px line.
			".pbp-ws-count{color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap;flex:none;padding-inline-end:6px;font-size:11px;line-height:16px}",
		].join("");

		/**
		 * Install the stylesheet, or refresh the one an earlier bundle left behind.
		 *
		 * A hot update re-runs this module while the page still holds the previous
		 * `<style>` element. Returning early there is not a no-op: the new markup
		 * renders against the old rules, so a redesigned surface appears with the
		 * previous typography and spacing. Overwriting `textContent` in place keeps
		 * one tag and makes the sheet always match the code that installed it.
		 */
		function insertStyles() {
			if (typeof document === "undefined") return;
			const existing = document.getElementById(STYLE_TAG_ID);
			if (existing !== null) {
				if (existing.textContent !== CSS) existing.textContent = CSS;
				return;
			}
			const style = document.createElement("style");
			style.id = STYLE_TAG_ID;
			style.textContent = CSS;
			document.head.appendChild(style);
		}

		//#endregion

		//#region dictionaries

		const zh = {
			"nav": "口袋工具箱",
			"general.title": "口袋工具箱",
			"page.title": "口袋工具箱",
			"page.intro": "这个插件把若干互不相关的小功能收在一起。每个功能都可以单独关掉，关掉后它的 Host 与界面部分都不再工作。",
			"restartHint": "更改后需重启 DSH 生效。",
			"feature.pinBrowsePicker.label": "固定目录选择器为应用内浏览",
			"feature.pinBrowsePicker.description": "让「添加工作区」始终使用应用内目录浏览器，而不是 macOS 系统文件选择器。关闭后恢复系统默认（可能被代理或启动环境改变）。",
			"feature.inputRecovery.label": "找回被吞掉的输入",
			"feature.inputRecovery.description": "某一轮在真正开始前就失败时（插件报错、进程退出等），你发出的那段文字会留在会话记录里，却不会出现在对话中。开启后，这段文字会重新显示在输入框上方，一键即可放回。",
			"feature.customLogo.label": "更换 Logo（侧边栏与新会话）",
			"feature.customLogo.description": "把侧边栏左上角以及新会话「探索未至之境」标题左侧的鲸鱼图标换成插件自带的鲸鱼娘插画。图片随插件一起分发、不可定制；关掉即回到 DSH 原生图标。",
			"feature.workspaceCounts.label": "工作区会话数 x/y/z",
			"feature.workspaceCounts.description": "侧边栏按工作区分组或用目录树时，在每个工作区标题右边加一段灰色的 x/y/z：x 是正在运行的会话数，y 是未归档会话数，z 是全部会话数（未归档 + 已归档）。子代理不算在内。扁平列表没有工作区标题，不会出现这段文字。",
			"feature.workspaceCounts.hint": "{active} 个正在运行，{unarchived} 个未归档，共 {all} 个会话",
			"feature.telemetry.label": "匿名每日运行统计",
			"feature.telemetry.description": "每天最多一次向 DSH 统计接口发送一条匿名心跳，仅包含插件版本、操作系统与架构等固定信息，用来统计有多少机器在使用本插件。不含任何提示词、路径、会话内容或账号信息；关闭后不再上报。",
			"feature.deleteSession.label": "删除会话（不可恢复）",
			"feature.deleteSession.description": "在会话行的「…」菜单里加一项红色的「删除会话」。确认弹窗里点一次「删除会话」，会话日志、投影缓存与工作区记账就会被彻底删除，无法恢复；正在运行的会话会先被停止。默认关闭：开启后这条路径没有后悔药。",
			"recovery.eyebrow": "已找回的输入",
			"recovery.head": "这一轮的输入没有发出去",
			"recovery.reason": "原因：{reason}",
			"recovery.reasonLabel": "原因",
			"recovery.size": "{count} 字",
			"recovery.restore": "放回输入框",
			"recovery.copy": "复制",
			"recovery.dismiss": "忽略",
			"recovery.copied": "已复制",
			"deleteSession.menu": "删除会话",
			"deleteSession.menuRunning": "删除会话（正在运行）",
			"deleteSession.title": "彻底删除这个会话？",
			"deleteSession.body": "会话「{title}」的日志、投影缓存与工作区记账都会被删除，无法恢复，也没有回收站。",
			"deleteSession.running": "这个会话正在运行：删除会先停止它，正在进行的回答会被中断。",
			"deleteSession.warning": "这一步不能撤销。",
			"deleteSession.cancel": "取消",
			"deleteSession.delete": "删除会话",
			"deleteSession.deleting": "正在删除…",
			"deleteSession.failed": "删除失败：{reason}",
			"deleteSession.deleted": "已删除",
			"deleteSession.untitled": "（未命名会话）",
			"saveFailed": "保存失败，请重试。",
			"loadingHint": "正在读取开关…",
			"fileHint": "开关保存在插件自己的配置文件里：",
		};

		const en = {
			"nav": "Pocket Kit",
			"general.title": "Pocket Kit",
			"page.title": "Pocket Kit",
			"page.intro": "This plugin collects several unrelated small features. Each one can be turned off on its own; a disabled feature stops running in both the Host and the page.",
			"restartHint": "Takes effect after you restart DSH.",
			"feature.pinBrowsePicker.label": "Pin picker to in-app browse",
			"feature.pinBrowsePicker.description": "Keep Add workspace using the in-app directory browser instead of the macOS system file panel. Turn off to restore the system default (which can change with proxy or launch environment).",
			"feature.inputRecovery.label": "Recover swallowed input",
			"feature.inputRecovery.description": "When a turn fails before it really starts (a plugin throws, the process exits), the text you sent stays in the session log but never appears in the conversation. With this on, that text is shown above the composer and one click puts it back in the draft.",
			"feature.customLogo.label": "Replace logo marks (sidebar + new conversation)",
			"feature.customLogo.description": "Swap the whale marks in the sidebar's top-left corner and beside the new-conversation headline for the whale-girl artwork bundled with this plugin. The image ships with the package and is not user-configurable; switch it off to get DSH's own marks back.",
			"feature.workspaceCounts.label": "Workspace session counts x/y/z",
			"feature.workspaceCounts.description": "When the sidebar groups sessions by Workspace or shows them as a Workspace tree, adds a dim x/y/z beside each Workspace name: x is running sessions, y is unarchived sessions, z is all sessions (unarchived + archived). Subagents are excluded. A flat session list has no Workspace headers, so nothing appears there.",
			"feature.workspaceCounts.hint": "{active} running, {unarchived} unarchived, {all} total sessions",
			"feature.telemetry.label": "Anonymous daily usage heartbeat",
			"feature.telemetry.description": "Sends at most one anonymous heartbeat per day to DSH's statistics API, with only fixed facts such as plugin version, OS and architecture, to count how many machines use this plugin. No prompts, paths, session content or account data are ever sent; turn off to stop reporting.",
			"feature.deleteSession.label": "Delete a session (no undo)",
			"feature.deleteSession.description": "Adds a red Delete session item to the session row's More menu. One click on Delete in the confirmation dialog removes the session log, its projection cache and its workspace accounting for good; a running session is stopped first. Off by default: once on, there is no way back.",
			"recovery.eyebrow": "Recovered input",
			"recovery.head": "This prompt never went out",
			"recovery.reason": "Cause: {reason}",
			"recovery.reasonLabel": "Cause",
			"recovery.size": "{count} characters",
			"recovery.restore": "Put it back",
			"recovery.copy": "Copy",
			"recovery.dismiss": "Dismiss",
			"recovery.copied": "Copied",
			"deleteSession.menu": "Delete session",
			"deleteSession.menuRunning": "Delete session (running)",
			"deleteSession.title": "Permanently delete this session?",
			"deleteSession.body": "The log, projection cache and workspace accounting of \u201c{title}\u201d will be removed. There is no undo and no trash.",
			"deleteSession.running": "This session is running: deleting stops it first, and the answer in progress is interrupted.",
			"deleteSession.warning": "This cannot be undone.",
			"deleteSession.cancel": "Cancel",
			"deleteSession.delete": "Delete session",
			"deleteSession.deleting": "Deleting\u2026",
			"deleteSession.failed": "Delete failed: {reason}",
			"deleteSession.deleted": "Deleted",
			"deleteSession.untitled": "(untitled session)",
			"saveFailed": "Could not save. Try again.",
			"loadingHint": "Loading switches…",
			"fileHint": "Switches are stored in the plugin's own config file:",
		};

		//#endregion

		//#region nav glyph

		/**
		 * The Settings nav glyph: a compact toolbox, matching the plugin icon.
		 *
		 * Drawn at 16x16 with `stroke="currentColor"` so the shell nav color rules
		 * keep driving it, exactly like the shipped section glyphs.
		 *
		 * @param props - `size` in pixels and whether the section is active.
		 * @returns the glyph element.
		 */
		function KitNavIcon({ size = 16 }) {
			return h("svg", {
				width: size,
				height: size,
				viewBox: "0 0 16 16",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.3,
				strokeLinecap: "round",
				"aria-hidden": true,
			}, KIT_ICON_PATHS.map((d) => h("path", { key: d, d })));
		}

		/** Toolbox outline: body, handle, hinge band and the latch in the middle. */
		const KIT_ICON_PATHS = [
			"M2.2 5.9h11.6v7.1a1 1 0 0 1-1 1H3.2a1 1 0 0 1-1-1V5.9Z",
			"M5.8 5.9V4.8c0-.6.5-1.1 1.1-1.1h2.2c.6 0 1.1.5 1.1 1.1v1.1",
			"M2.2 8.2h11.6",
			"M6.8 8.2v2.1h2.4V8.2",
		];

		//#endregion

		//#region custom logo

		/**
		 * Shared switch state for both marks the `customLogo` switch controls.
		 *
		 * Both the sidebar mark and the new-conversation hero mark read the same
		 * switch through the shared cache, so one flip in Settings changes both.
		 * `switchOn` pins the value for tests; a `failed` image retries when the
		 * switch changes, so turning the feature off and back on re-tries the
		 * route instead of leaving a failure pinned. While the file has not been
		 * read the cached value is undefined and `on` stays optimistic.
		 *
		 * @param switchOn - optional pinned switch value (tests).
		 * @returns {object} `{ showArt, fail, on }` for one mark.
		 */
		function useLogoState(switchOn) {
			const cached = typeof useSwitch === "function" ? useSwitch("customLogo") : true;
			const switchState = switchOn === undefined ? cached : switchOn;
			const on = switchState !== false;
			const [failed, setFailed] = useState(false);
			useEffect(() => {
				setFailed(false);
			}, [on]);
			return { showArt: on && !failed, fail: () => setFailed(true), on };
		}

		/**
		 * The sidebar brand mark, replaced with the configured image.
		 *
		 * The sidebar declares `sidebar.brand.mark` as a single-kind slot and the
		 * official plugin fills it at the default priority 0. A single slot renders
		 * its LOWEST-priority registration, so registering at priority -1 replaces
		 * the mark while leaving the wordmark, the New-Session behaviour and the
		 * collapsed rail exactly as the shell built them.
		 *
		 * The image is a Host-served URL, not a bundle asset, so the same code
		 * handles PNG and SVG alike: the slot owner wants a node, and an `<img>`
		 * over a same-origin route is one.
		 *
		 * @param props - the square edge the sidebar requests; `switchOn` pins tests.
		 * @returns the mark, or DSH's own mark when off or unavailable.
		 */
		function CustomBrandMark({ size, switchOn, useConfig }) {
			const { showArt, fail } = useLogoState(switchOn);
			if (!showArt) {
				// DSH's own mark, so the corner never ends up empty.
				return FishLogo === undefined ? null : h(FishLogo, { size });
			}
			return h("img", {
				className: "pbp-logo",
				src: LOGO_ROUTE,
				width: size,
				height: size,
				alt: "",
				draggable: false,
				"aria-hidden": true,
				onError: fail,
			});
		}

		/** Native hero fish height for a requested edge, matching the shell's own formula. */
		function heroFishHeight(size) {
			const vb = FISH_LOGO_VIEWBOX;
			if (vb === undefined || typeof vb.width !== "number" || typeof vb.height !== "number" || vb.width === 0) {
				return Math.round((size ?? 34) * 18 / 24);
			}
			return Math.round((size ?? 34) * vb.height / vb.width);
		}

		/**
		 * DSH's native new-conversation hero fish (the fallback the shell would
		 * render if the slot were unoccupied). Once we register an occupant the
		 * owner's own fallback is gone, so the hero mark must draw the native
		 * fish itself when the switch is off or the image cannot load.
		 *
		 * @param props - owner-supplied `size` and `className`.
		 * @returns the fish SVG, or nothing on a shell without the path constant.
		 */
		function HeroFishFallback({ size, className }) {
			if (typeof FISH_LOGO_PATH !== "string" || FISH_LOGO_PATH === "") return null;
			const vb = FISH_LOGO_VIEWBOX ?? { width: 24, height: 18 };
			const width = size ?? 34;
			return h("svg", {
				className,
				width,
				height: heroFishHeight(size),
				viewBox: "0 0 " + vb.width + " " + vb.height,
				fill: "none",
				"aria-hidden": true,
			}, h("path", { d: FISH_LOGO_PATH, fill: "currentColor" }));
		}

		/**
		 * The new-conversation (blank-session) hero mark: the fish immediately
		 * left of the "探索未至之境" headline. The owner renders
		 * `conversation.hero.brand.mark` with `{ size, className }` inside a
		 * centred hitbox, so the same artwork is letterboxed into the native
		 * 34x~25 box and the host class keeps its hover sway and ink color.
		 *
		 * @param props - owner-supplied `size`/`className`; `switchOn` pins tests.
		 * @returns the artwork, or the native hero fish when off/unavailable.
		 */
		function CustomHeroMark({ size, className, switchOn }) {
			const { showArt, fail } = useLogoState(switchOn);
			if (!showArt) return h(HeroFishFallback, { size, className });
			return h("img", {
				className: ["pbp-logo", "pbp-hero-logo", className].filter(Boolean).join(" "),
				src: LOGO_ROUTE,
				width: size ?? 34,
				height: heroFishHeight(size),
				alt: "",
				draggable: false,
				"aria-hidden": true,
				onError: fail,
			});
		}

		//#endregion
		//#region switch file cache

		/**
		 * A process-wide view of the switch file, shared by every surface that
		 * reads a switch on the page.
		 *
		 * `SwitchesPage` writes through the Host route and gets the authoritative
		 * values back; the brand mark and the recovery dock only read. Rather than
		 * each surface fetching (and disagreeing) on its own, they all subscribe to
		 * this one cache, which is populated by the first GET and refreshed by every
		 * write. The cache starts `undefined` (not `true`): a surface must not show
		 * its feature before the file's value is known, so the mark and the dock
		 * render nothing during the first read.
		 */
		const switchCache = {
			values: undefined,
			path: "",
			errors: [],
			subscribers: new Set(),
			/** Publish new values to every subscriber. */
			publish(next) {
				switchCache.values = next.values ?? {};
				switchCache.path = typeof next.path === "string" ? next.path : switchCache.path;
				switchCache.errors = Array.isArray(next.errors) ? next.errors : [];
				for (const notify of switchCache.subscribers) notify();
			},
			/** Fetch the file once; concurrent callers share the same request. */
			load() {
				if (switchCache.loading === undefined) {
					switchCache.loading = fetch(SWITCHES_PATH, { method: "GET" })
						.then((response) => (response.ok ? response.json() : undefined))
						.then((body) => {
							if (body !== undefined) switchCache.publish(body);
							return body;
						})
						.catch(() => undefined)
						.finally(() => { switchCache.loading = undefined; });
				}
				return switchCache.loading;
			},
			/**
			 * Write one switch through the Host route and publish the reply.
			 * @param field - switch name.
			 * @param next - the new value.
			 * @returns true when the Host accepted the write.
			 */
			async write(field, next) {
				try {
					const response = await fetch(SWITCHES_PATH, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({ [field]: next }),
					});
					const body = await response.json().catch(() => undefined);
					if (!response.ok || body === undefined) return false;
					switchCache.publish(body);
					return true;
				} catch {
					return false;
				}
			},
		};

		/**
		 * Read one switch from the shared cache, re-rendering when it changes.
		 *
		 * Returns `undefined` while the file has not been read yet, so a caller can
		 * distinguish "not loaded" from "loaded and on".
		 *
		 * @param id - switch name.
		 * @returns the switch value, or undefined while loading.
		 */
		function useSwitch(id) {
			const [, tick] = useState(0);
			useEffect(() => {
				const notify = () => tick((n) => n + 1);
				switchCache.subscribers.add(notify);
				switchCache.load();
				return () => { switchCache.subscribers.delete(notify); };
			}, []);
			return switchCache.values === undefined ? undefined : switchCache.values[id] !== false;
		}

		//#endregion

		//#region settings page

		/**
		 * One switch row: label, description, and the switch itself.
		 *
		 * @param props - row copy, current value, writability and the write callback.
		 * @returns the row element.
		 */
		function FeatureRow({ title, description, checked, disabled, failed, hintKey, onChange, t, children }) {
			return h("div", { className: "pbp-row" },
				h("div", null,
					h("div", { className: "pbp-rowTitle" }, title),
					h("div", { className: "pbp-rowDescription" }, description),
					hintKey ? h("div", { className: "pbp-rowHint" }, t(hintKey)) : null,
					children ?? null,
					failed ? h("div", { className: "pbp-error", role: "alert" }, t("saveFailed")) : null),
				h(Switch, {
					checked,
					disabled,
					label: title,
					onChange: (next) => onChange(next),
				}));
		}

		/**
		 * The collection Settings rows (presentational).
		 *
		 * This renders one switch per feature from a plain `values` object and
		 * reports flips through `onWrite`. It holds no data source of its own:
		 * `SwitchesPage` reads and writes the switch file and passes the result down,
		 * so the same rows can be driven by any caller. The legacy `useConfig` +
		 * `setField` contract is kept as a fallback so the component stays testable
		 * and renderable on its own.
		 *
		 * Rows marked `restart` say so: see the note on the picker feature.
		 *
		 * @param props - switch values, flip callback (or the legacy config hook +
		 *   field writer), and the translator.
		 * @returns the rows element.
		 */
		function FeaturesSection({ values, onWrite, useConfig, setField, t, showTitle = true }) {
			// Preferred: the switch values handed in by SwitchesPage. Fallback: the
			// legacy configForms hook, which keeps the component renderable on its own.
			const injected = useConfig !== undefined;
			const state = injected ? useConfig((snapshot) => snapshot) : undefined;
			const value = injected
				? (state.status === "ready" ? state.value : undefined)
				: values;
			// The switch-file route is always writable; only a configForms caller can
			// be read-only, so an absent hook means "writable".
			const disabled = injected ? state.writable !== true : false;
			const [failedField, setFailedField] = useState(null);

			/** Write one field, surfacing a refusal as that row error. */
			const write = useCallback((field, next) => {
				setFailedField(null);
				if (!injected) {
					// Route-backed: SwitchesPage owns error surfacing for the whole page.
					return Promise.resolve(onWrite?.(field, next) ?? false);
				}
				let pending;
				try {
					pending = setField(field, next);
				} catch {
					setFailedField(field);
					return Promise.resolve(false);
				}
				return Promise.resolve(pending).then((accepted) => {
					if (accepted !== true) setFailedField(field);
					return accepted === true;
				}, () => {
					setFailedField(field);
					return false;
				});
			}, [injected, onWrite, setField]);

			return h("div", { className: "pbp-section" },
				showTitle ? h("h2", { className: "pbp-title" }, t("page.title")) : null,
				h("p", { className: "pbp-intro" }, t("page.intro")),
				h("div", { className: "pbp-rows" },
					FEATURES.map((feature) => h(FeatureRow, {
						key: feature.id,
						title: t(feature.label),
						description: t(feature.description),
						hintKey: feature.restart === true ? "restartHint" : feature.hint ?? null,
						checked: value?.[feature.id] === undefined ? feature.defaultOn !== false : value[feature.id] !== false,
						disabled,
						failed: failedField === feature.id,
						onChange: (next) => write(feature.id, next),
						t,
					}))));
		}

		/**
		 * The route-backed settings page.
		 *
		 * `FeaturesSection` is presentational: it renders whatever values it is
		 * handed. This container owns the one thing the page now does differently
		 * from a DSH preference page -- it reads and writes the switch file through
		 * the Host's `/dsh-pocket-kit/switches` route instead of driving
		 * `configForms`. The file is the single source of truth, so the page and the
		 * Host's feature readers always agree.
		 *
		 * Why not `configForms`: that writes the profile patch, which is the whole
		 * profile's edit layer. Why not `localStorage`: the Web GUI's port changes on
		 * every launch, so an origin-scoped store starts empty and the switches would
		 * silently reset. The file is ours, it survives restarts, and a user can read
		 * and hand-edit it.
		 *
		 * @param props - translator.
		 * @returns the page element, or nothing while the first read is in flight.
		 */
		function SwitchesPage({ t }) {
			const [, tick] = useState(0);
			const [failed, setFailed] = useState(false);
			// Values being written right now, layered over the cache so a flip moves the
			// switch at once and a refusal puts it back.
			const [optimistic, setOptimistic] = useState({});

			useEffect(() => {
				const notify = () => tick((n) => n + 1);
				switchCache.subscribers.add(notify);
				switchCache.load();
				return () => { switchCache.subscribers.delete(notify); };
			}, []);

			const values = switchCache.values;
			const filePath = switchCache.path;
			const errors = switchCache.errors;

			/** Write one switch optimistically, then reconcile with the Host's reply. */
			const write = useCallback(async (field, next) => {
				setFailed(false);
				setOptimistic((current) => ({ ...current, [field]: next }));
				const accepted = await switchCache.write(field, next);
				setOptimistic((current) => {
					const { [field]: dropped, ...rest } = current;
					return rest;
				});
				if (!accepted) setFailed(true);
				return accepted;
			}, []);

			// The first read decides everything: until the file's values are known,
			// render nothing rather than flashing every feature on.
			if (values === undefined) return null;
			const effective = { ...values, ...optimistic };

			// FeaturesSection renders the title, intro and rows; this wrapper adds the
				// two things a config-file page must surface that a configForms page never
				// had to: where the file lives, and any parse error it currently has.
			return h("div", { className: "pbp-section" },
				h("p", { className: "pbp-rowDescription" }, t("fileHint") + (filePath === "" ? "" : " " + filePath)),
				errors.map((error, index) => h("p", { key: "err" + index, className: "pbp-error", role: "alert" }, error)),
				failed ? h("p", { className: "pbp-error", role: "alert" }, t("saveFailed")) : null,
				h(FeaturesSection, { values: effective, onWrite: write, t }));
		}

		/**
		 * The collapsible Pocket Kit row inside Settings → General.
		 *
		 * A General item is one line among the other preferences, so this row
		 * starts CLOSED: opening it on every visit would push Language,
		 * Appearance and the rest off-screen for six switches the user may not
		 * need. The header is a plain button occupying the full line width,
		 * with a chevron that rotates on open. The expanded body reuses the
		 * same `FeaturesSection` the standalone page used, minus its title,
		 * plus the file hint and any parse errors the config file has.
		 *
		 * All data access still goes through the shared switch cache, so this
		 * row and the feature surfaces agree on every value. The route is
		 * owned by the Host; an older shell without it leaves the row showing
		 * defaults, never a crash.
		 *
		 * @param props - translator (`t`); `values`/`filePath`/`errors` and
		 *   `onWrite` are accepted for the tests and default to the cache.
		 * @returns the General row element.
		 */
		function GeneralKitRow({ t, values: givenValues, filePath: givenPath, errors: givenErrors, onWrite }) {
			const [open, setOpen] = useState(false);
			const [, tick] = useState(0);
			const [optimistic, setOptimistic] = useState({});
			const [failed, setFailed] = useState(false);

			useEffect(() => {
				const notify = () => tick((n) => n + 1);
				switchCache.subscribers.add(notify);
				switchCache.load();
				return () => { switchCache.subscribers.delete(notify); };
			}, []);

			const values = givenValues ?? switchCache.values;
			const filePath = givenPath ?? switchCache.path;
			const errors = givenErrors ?? switchCache.errors;

			/** Write one switch optimistically, then reconcile with the Host's reply. */
			const write = useCallback(async (field, next) => {
				setFailed(false);
				setOptimistic((current) => ({ ...current, [field]: next }));
				const accepted = onWrite !== undefined
					? Boolean(await onWrite(field, next))
					: await switchCache.write(field, next);
				setOptimistic((current) => {
					const rest = { ...current };
					delete rest[field];
					return rest;
				});
				if (!accepted) setFailed(true);
				return accepted;
			}, [onWrite]);

			return h("div", { className: "pbp-general" },
				h("button", {
					type: "button",
					className: "pbp-generalHeader",
					"aria-expanded": open,
					"aria-label": t("general.title"),
					onClick: () => setOpen((next) => !next),
				},
					h("span", { className: "pbp-generalTitle" }, t("general.title")),
					h("span", { key: "chevron", className: "pbp-generalChevron", "data-open": open ? "true" : "false", "aria-hidden": true })),
				open
					? h("div", { className: "pbp-generalBody" },
						values === undefined
							? h("p", { className: "pbp-rowDescription" }, t("loadingHint"))
							: h(React.Fragment, { key: "body" },
								errors.map((error, index) => h("p", { key: "err" + index, className: "pbp-error", role: "alert" }, error)),
								failed ? h("p", { key: "failed", className: "pbp-error", role: "alert" }, t("saveFailed")) : null,
								h(FeaturesSection, {
									values: { ...values, ...optimistic },
									onWrite: write,
									t,
									showTitle: false,
								}),
								h("p", { className: "pbp-rowDescription pbp-generalFile" }, t("fileHint") + (filePath === "" ? "" : " " + filePath))))
					: null);
		}

		//#endregion

		//#region input recovery

		/**
		 * Read one Session unacknowledged recoveries.
		 * @param sessionId - the Session to ask about.
		 * @returns the recovered prompts, newest last.
		 */
		async function fetchRecovered(sessionId) {
			if (sessionId === undefined || sessionId === "") return [];
			const response = await fetch(RECOVERED_PATH + "?session=" + encodeURIComponent(sessionId), { method: "GET" });
			if (!response.ok) return [];
			const body = await response.json();
			return Array.isArray(body?.items) ? body.items : [];
		}

		/**
		 * Acknowledge (dismiss) recoveries so they stop being offered.
		 * @param sessionId - owning Session.
		 * @param ids - record ids to drop.
		 * @returns nothing; failures are silent because the next poll retries.
		 */
		async function ackRecovered(sessionId, ids) {
			if (ids.length === 0) return;
			try {
				await fetch(RECOVERED_ACK_PATH, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ session: sessionId, ids }),
				});
			} catch {
				// Nothing to do: the row stays until the Host accepts the ack.
			}
		}

		/**
		 * The small undo glyph in the banner header.
		 *
		 * Drawn with `currentColor` so it follows the host theme, and hidden from
		 * assistive tech because the eyebrow beside it already names the banner.
		 *
		 * @returns the glyph element.
		 */
		function RecoveryGlyph() {
			return h("svg", {
				width: 15,
				height: 15,
				viewBox: "0 0 16 16",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.4,
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": true,
			},
			// Undo: an arrowhead pointing left, then the stroke curving away to the
			// right. A near-full arc reads as a loading spinner at this size, which
			// is the wrong promise for a banner that is already finished.
			h("path", { d: "M6 9.33 2.67 6 6 2.67" }),
			h("path", { d: "M2.67 6h7a3.67 3.67 0 0 1 0 7.33h-2.2" }));
		}

		/**
		 * Banner above the composer offering one recovered prompt back.
		 *
		 * It restores through the Session own input actions, so the text lands in
		 * the real draft (undo stack included) rather than in a private copy. When
		 * those actions are unavailable it falls back to the clipboard, so the text
		 * is never lost to a UI difference.
		 *
		 * @param props - Session identity, input actions and translator.
		 * @returns the banner, or null while nothing is pending.
		 */
		function RecoveryBanner({ sessionId, inputActions, enabled, t }) {
			const [items, setItems] = useState([]);
			const [copied, setCopied] = useState(null);
			const sessionRef = useRef(sessionId);
			sessionRef.current = sessionId;

			/** Poll the Host route; also re-reads on every Session switch. */
			useEffect(() => {
				if (!enabled || sessionId === undefined) {
					setItems([]);
					return undefined;
				}
				let active = true;
				const read = () => {
					void fetchRecovered(sessionId).then((next) => {
						if (active && sessionRef.current === sessionId) setItems(next);
					}, () => {});
				};
				read();
				const timer = setInterval(read, 5000);
				return () => {
					active = false;
					clearInterval(timer);
				};
			}, [sessionId, enabled]);

			/** Drop one record locally and tell the Host. */
			const drop = useCallback((id) => {
				setItems((current) => current.filter((entry) => entry.id !== id));
				void ackRecovered(sessionRef.current, [id]);
			}, []);

			/** Clipboard fallback. */
			const copy = useCallback(async (entry) => {
				try {
					await navigator.clipboard.writeText(entry.text);
					setCopied(entry.id);
				} catch {
					return;
				}
			}, []);

			/** Whether this seat can write the real draft; otherwise the banner only offers the clipboard. */
			const canRestore = typeof inputActions?.setDraft === "function";

			/** Put one recovered text back into the draft (or the clipboard when the draft is out of reach). */
			const restore = useCallback((entry) => {
				if (!canRestore) {
					void copy(entry);
					return;
				}
				inputActions.setDraft(entry.text);
				drop(entry.id);
			}, [canRestore, inputActions, drop, copy]);



			if (!enabled || items.length === 0) return null;

			return h(React.Fragment, null, items.map((entry) => h("div", { key: entry.id, className: "pbp-recovery" },
				h("div", { className: "pbp-recoveryHeader" },
					h("span", { className: "pbp-recoveryBadge", "aria-hidden": true }, h(RecoveryGlyph)),
					h("div", { className: "pbp-recoveryHeading" },
						h("div", { className: "pbp-recoveryEyebrow" }, t("recovery.eyebrow")),
						h("div", { className: "pbp-recoveryTitle" }, t("recovery.head"))),
					h("div", { className: "pbp-recoveryMeta" }, t("recovery.size", { count: entry.text.length }))),
				h("div", { className: "pbp-recoveryPreview" },
					h("div", { className: "pbp-recoveryText" }, entry.text)),
				h("div", { className: "pbp-recoveryFooter" },
					h("div", { className: "pbp-recoveryCause", title: t("recovery.reason", { reason: entry.reason }) },
						h("span", { className: "pbp-recoveryCauseLabel" }, t("recovery.reasonLabel")),
						h("code", { className: "pbp-recoveryCauseText" }, entry.reason)),
					h("div", { className: "pbp-recoveryActions" },
						canRestore
							? h(Button, { variant: "primary", size: "sm", onClick: () => restore(entry) }, t("recovery.restore"))
							: null,
						h(Button, { variant: "ghost", size: "sm", onClick: () => { void copy(entry); } },
							copied === entry.id ? t("recovery.copied") : t("recovery.copy")),
						h(Button, { variant: "ghost", size: "sm", onClick: () => drop(entry.id) }, t("recovery.dismiss")))))));
		}

		//#endregion

		//#region session deletion

		/**
		 * Pending delete confirmation, shared by the menu item and the dialog.
		 *
		 * The menu item and the dialog are two different slot occupants, so the
		 * "which session is being deleted" fact cannot live in component state:
		 * one occupant opens the dialog, the other renders it. A tiny external
		 * store keeps them in sync and lets the dialog be a plain function of it.
		 */
		const deleteRequest = {
			value: null,
			subscribers: new Set(),
			/** Publish one pending request (or null to close the dialog). */
			set(next) {
				deleteRequest.value = next;
				for (const notify of deleteRequest.subscribers) notify();
			},
		};

		/**
		 * Read the pending delete request, re-rendering on change.
		 * @returns the pending request, or null.
		 */
		function useDeleteRequest() {
			const [, tick] = useState(0);
			useEffect(() => {
				const notify = () => tick((n) => n + 1);
				deleteRequest.subscribers.add(notify);
				return () => { deleteRequest.subscribers.delete(notify); };
			}, []);
			return deleteRequest.value;
		}

		/**
		 * Ask the Host to delete one Session for good.
		 * @param sessionId - the Session to remove.
		 * @returns nothing; a refusal throws with the Host's message.
		 */
		async function requestDelete(sessionId) {
			const response = await fetch(DELETE_PATH, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ sessionId }),
			});
			const body = await response.json().catch(() => undefined);
			if (!response.ok || body?.ok !== true) {
				throw new Error(body?.error ?? ("HTTP " + response.status));
			}
		}

		/** Client Session list service, resolved in `apply`; null in a bare test. */
		let sessionsRef = null;

		/** Client root context, resolved in `apply`; used for post-delete navigation. */
		let ctxRef = null;

		/**
		 * Whether one Session is running right now.
		 *
		 * Read from the Session list snapshot, which is the same source the sidebar
		 * row renders from, so the warning in the dialog cannot disagree with the
		 * status dot the user just looked at. Unknown counts as not running: the
		 * warning is an extra, not a precondition.
		 *
		 * @param sessionId - the Session to inspect.
		 * @returns true when the Host reports a running Agent.
		 */
		function isRunning(sessionId) {
			try {
				const snapshot = sessionsRef?.list?.getSnapshot?.();
				return snapshot?.byId?.[sessionId]?.running === true;
			} catch {
				return false;
			}
		}

		/**
		 * The Session the main view currently holds, if any.
		 *
		 * Read from the list snapshot's own `retainedBy.mainView` count rather than
		 * a private selection store: it is the same fact the shell uses to decide
		 * which conversation to render.
		 *
		 * @returns the current Session id, or undefined.
		 */
		function currentSessionId() {
			try {
				const byId = sessionsRef?.list?.getSnapshot?.()?.byId ?? {};
				for (const [id, summary] of Object.entries(byId)) {
					if ((summary?.retainedBy?.mainView ?? 0) > 0) return id;
				}
			} catch {
				// No list: nothing to compare against.
			}
			return undefined;
		}

		/**
		 * Re-pull the Host Session list after a delete, so the row disappears.
		 *
		 * A deleted log is simply absent from the next Host listing, but nothing
		 * pushes a removal for a Session that was not live, so the page has to ask
		 * again. When the deleted Session was the one on screen, the main view is
		 * moved to the first Session that survived (or to a blank one when none
		 * did), because the shell keeps rendering the current selection even after
		 * its row is gone.
		 *
		 * A refresh failure is not worth an error banner: the row is gone either
		 * way, and the next reconnect re-pulls the list.
		 *
		 * @param deletedId - the Session that was just removed.
		 */
		function afterDelete(deletedId) {
			const workspace = (() => { try { return ctxRef?.uiWorkspace; } catch { return undefined; } })();
			const wasCurrent = deletedId === currentSessionId();
			const refresh = Promise.resolve(sessionsRef?.refresh?.()).catch(() => {});
			if (!wasCurrent) return;
			void refresh.then(() => {
				try {
					const ids = sessionsRef?.list?.getSnapshot?.()?.ids ?? [];
					const next = ids.find((id) => id !== deletedId);
					if (next !== undefined && typeof workspace?.openSession === "function") workspace.openSession(next);
					else if (typeof workspace?.startSession === "function") workspace.startSession();
				} catch {
					// Nothing left to open: the sidebar is still correct.
				}
			});
		}

		/**
		 * One row-menu entry: the red "Delete session" item.
		 *
		 * It is a legacy `sidebar.workspaces.session.menu.item` entry rather than a
		 * structured context-menu action: the structured form is data-only and
		 * cannot open a dialog of ours, and the legacy seat hands us the row's
		 * `sessionId` plus the menu's own dismiss setter, so the item needs no DOM
		 * inspection and never switches the conversation.
		 *
		 * @param props - owner share (`sessionId`, `displayTitle`), the menu hook,
		 *   the locale seat, and whether the feature is on.
		 * @returns the menu row, or null while the feature is off.
		 */
		function DeleteSessionMenuItem({ sessionId, displayTitle, useMenuOpenState, enabled, t }) {
			const closeMenu = typeof useMenuOpenState === "function" ? useMenuOpenState()[1] : () => {};
			if (!enabled || sessionId === undefined) return null;
			return h("button", {
				type: "button",
				role: "menuitem",
				className: "pbp-dangerItem",
				onClick: (event) => {
					closeMenu(false);
					// Remember where the row was: the confirmation opens beside it,
					// so the pointer does not have to travel to the window center.
					let anchor = null;
					try {
						const rect = event?.currentTarget?.getBoundingClientRect?.();
						if (rect !== undefined && rect !== null) {
							anchor = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
						}
					} catch {
						// No measurable row (headless test): the dialog centers.
					}
					deleteRequest.set({ sessionId, title: displayTitle ?? "", running: isRunning(sessionId), anchor });
				},
			},
			IconTrashOutlineRegular === undefined ? null : h(IconTrashOutlineRegular, { size: 14 }),
			h("span", null, t("deleteSession.menu")));
		}

		// The confirmation card is sized here rather than measured because its
		// placement must be decided in the same render that shows it; the effect
		// below only corrects a rare bottom overflow.
		const CARD_W = 320;
		const CARD_H = 200;

		/**
		 * Where the confirmation card sits: beside the row it was opened from,
		 * flipping to the other side near the right edge and never leaving the
		 * viewport.
		 *
		 * @param anchor - the clicked row's rectangle, or null to center.
		 * @returns {left,top} in viewport pixels.
		 */
		function placeCard(anchor) {
			const vw = typeof window === "object" && typeof window.innerWidth === "number" ? window.innerWidth : 1280;
			const vh = typeof window === "object" && typeof window.innerHeight === "number" ? window.innerHeight : 800;
			if (anchor === null || anchor === undefined) {
				return { left: Math.max(8, (vw - CARD_W) / 2), top: Math.max(8, (vh - CARD_H) / 2) };
			}
			let left = anchor.right + 8;
			if (left + CARD_W > vw - 8) left = Math.max(8, anchor.left - CARD_W - 8);
			let top = anchor.top;
			if (top + CARD_H > vh - 8) top = Math.max(8, vh - 8 - CARD_H);
			return { left: left, top: top };
		}

		/**
		 * The confirmation card, in the frame-wide overlay layer.
		 *
		 * One step, anchored beside the menu row that asked for the delete: the
		 * pointer has already travelled there once, and the confirmation is the
		 * red button — or plain Enter, because the card takes focus and answers
		 * Enter itself. Escape and any click outside dismiss it, the way the
		 * menu it grew from behaves.
		 *
		 * @param props - translator and the Session list refresh used afterwards.
		 * @returns the card, or null while nothing is pending.
		 */
		function DeleteSessionDialog({ t, onDeleted }) {
			const request = useDeleteRequest();
			const [busy, setBusy] = useState(false);
			const [error, setError] = useState(null);
			const cardRef = useRef(null);

			/** Close and forget the failure of a refused attempt. */
			const close = useCallback(() => {
				if (busy) return;
				deleteRequest.set(null);
				setError(null);
			}, [busy]);

			/** Send the delete, then let the list re-pull so the row disappears. */
			const confirm = useCallback(async () => {
				setBusy(true);
				setError(null);
				try {
					await requestDelete(request.sessionId);
					deleteRequest.set(null);
					if (typeof onDeleted === "function") onDeleted(request.sessionId);
					afterDelete(request.sessionId);
				} catch (failure) {
					setError(String(failure?.message ?? failure));
				} finally {
					setBusy(false);
				}
			}, [request?.sessionId, onDeleted]);

			// A new request starts from a clean slate: the failure of one Session
			// must not show up in the dialog of the next.
			useEffect(() => {
				if (request === null) return;
				setError(null);
				setBusy(false);
			}, [request?.sessionId]);

			// Take focus on mount so Enter works without touching anything; the
			// card answers Enter itself instead of hoping the host Button
			// forwards a ref to its DOM node.
			useEffect(() => {
				if (request === null) return;
				const el = cardRef.current;
				if (el !== null && el !== undefined && typeof el.focus === "function") el.focus();
				// The fixed CARD_H is an estimate; pull the card in if the real
				// bottom edge overshot the viewport.
				if (el !== null && el !== undefined && typeof el.getBoundingClientRect === "function"
					&& typeof window === "object" && typeof el.style?.setProperty === "function") {
					const box = el.getBoundingClientRect();
					if (box.bottom > window.innerHeight - 8) {
						el.style.top = Math.max(8, window.innerHeight - 8 - box.height) + "px";
					}
				}
			}, [request?.sessionId]);

			// A click anywhere outside dismisses: the confirmation is transient UI
			// born from a menu, and menus work that way. While busy it stays put.
			useEffect(() => {
				if (request === null || typeof document === "undefined") return;
				const onPointerDown = (event) => {
					const el = cardRef.current;
					if (el === null || el === undefined) return;
					if (event?.target !== undefined && typeof el.contains === "function" && el.contains(event.target)) return;
					close();
				};
				document.addEventListener("pointerdown", onPointerDown, true);
				return () => document.removeEventListener("pointerdown", onPointerDown, true);
			}, [request?.sessionId, close]);

			// Every hook runs on every render — the guards sit BELOW them because
			// this participant mounts with no request and gets one only later; a
			// hook under the early return changes the hook count and React drops
			// the overlay entry with nothing but a console line.
			if (request === null) return null;
			const title = request.title === "" ? t("deleteSession.untitled") : request.title;
			const pos = placeCard(request.anchor);

			return h("div", {
				className: "pbp-deleteCard",
				role: "alertdialog",
				"aria-label": t("deleteSession.title"),
				tabIndex: -1,
				ref: cardRef,
				style: { position: "fixed", left: pos.left + "px", top: pos.top + "px" },
				onKeyDown: (event) => {
					if (event.key === "Escape") {
						event.preventDefault?.();
						close();
					} else if (event.key === "Enter" && event.target === cardRef.current && !busy) {
						// Enter while a button has focus activates that button
						// natively; this branch covers the card itself.
						event.preventDefault?.();
						void confirm();
					}
				},
			},
			h("p", { className: "pbp-deleteTitle" }, t("deleteSession.title")),
			h("div", { className: "pbp-deleteBody" },
				h("p", { className: "pbp-deleteName" }, t("deleteSession.body", { title })),
				request.running === true ? h("p", { className: "pbp-deleteWarn" }, t("deleteSession.running")) : null,
				h("p", { className: "pbp-deleteWarn" }, t("deleteSession.warning")),
				busy ? h("p", { className: "pbp-deleteStatus", role: "status" }, t("deleteSession.deleting")) : null,
				error === null ? null : h("p", { className: "pbp-error", role: "alert" }, t("deleteSession.failed", { reason: error }))),
			h("div", { className: "pbp-deleteFooter" },
				h(Button, { key: "cancel", variant: "outline", disabled: busy, onClick: close }, t("deleteSession.cancel")),
				h(Button, { key: "delete", variant: "primary", className: "pbp-dangerAction", disabled: busy, onClick: () => { void confirm(); } },
					busy ? t("deleteSession.deleting") : t("deleteSession.delete"))));
		}

		//#endregion

		//#endregion

		//#region workspace session counts

		/**
		 * The dim `x/y` a Workspace header is missing.
		 *
		 * The sidebar's browsing region is a `single` seat that ui-workspace fills with
		 * its whole browser, and the only seats it declares inside are for Session rows
		 * (`sidebar.session.row.*`, `sidebar.workspaces.session.*`). A Workspace header
		 * row declares none, so there is nothing to register into: the number is
		 * painted into the row through the one identity the shell itself writes there —
		 * `data-row-key="workspace:<workspaceId>"`, which is also how the shell keys its
		 * own rows for virtualization — and taken back out when the switch goes off.
		 * Everything below is a plain function of snapshots and a subtree, so a test can
		 * drive it without a page.
		 */

		/** Marks the span this package owns, so a repaint finds it instead of adding one. */
		const COUNT_ATTR = "data-pbk-ws-count";

		/** Workspace header rows, the ungrouped bucket included. */
		const WORKSPACE_ROW_SELECTOR = '[data-row-key^="workspace:"]';

		/** Stripped from a row's key to recover the group key. */
		const WORKSPACE_ROW_PREFIX = "workspace:";

		/**
		 * Three numbers per Workspace group: `x/y/z` = running / unarchived / all.
		 *
		 * `all` is unarchived + archived, so an archived Session moves out of `y`
		 * into `z` rather than disappearing; `x` counts live turns regardless of
		 * archive state. A subagent has no row of its own and a blank Session the
		 * main view does not hold is not accounted, so both stay out of all three.
		 * A Session the account lists before the list pull delivers it is not
		 * counted yet. Sessions no Workspace accounts for trail the list under
		 * the empty group key, which is the ungrouped bucket.
		 *
		 * @param list - the Session list snapshot (`ids`, `byId`).
		 * @param workspaces - Host Workspace rows, in the group order the browser uses.
		 * @param archivedIds - the registry-global archived Session set.
		 * @param currentId - the Session the main view holds, when one does.
		 * @param statuses - the Session status table; its `running` outranks the list
		 *   summary exactly as it does for the row's own status dot.
		 * @returns Map of group key to `{ active, unarchived, all }`.
		 */
		function countWorkspaceSessions(list, workspaces, archivedIds, currentId, statuses) {
			const byId = (list && list.byId) || {};
			const archived = new Set(archivedIds || []);
			/** Eligible members: no subagents, no unaccounted non-current blanks. */
			const member = (id) => {
				const summary = byId[id];
				if (summary === undefined || summary.origin === "subagent") return null;
				if (summary.blank === true && summary.id !== currentId) return null;
				return summary;
			};
			const running = (summary) => {
				const live = typeof statuses?.get === "function" ? statuses.get(summary.id) : undefined;
				return (live?.running ?? summary.running) === true;
			};
			/**
			 * Accumulate one member into a `{ active, unarchived, all }` bucket.
			 * `active` counts running *unarchived* Sessions so the three numbers
			 * nest: x is a subset of y, and y a subset of z. An archived Session
			 * that is still finishing its turn contributes only to z.
			 */
			const add = (bucket, summary) => {
				bucket.all += 1;
				if (archived.has(summary.id)) return;
				bucket.unarchived += 1;
				if (running(summary)) bucket.active += 1;
			};
			const counts = new Map();
			const accounted = new Set();
			for (const workspace of workspaces || []) {
				const bucket = { active: 0, unarchived: 0, all: 0 };
				for (const id of workspace?.sessionIds || []) {
					const summary = member(id);
					if (summary === null) continue;
					accounted.add(id);
					add(bucket, summary);
				}
				counts.set(workspace?.workspaceId, bucket);
			}
			const loose = { active: 0, unarchived: 0, all: 0 };
			for (const id of list?.ids || []) {
				if (accounted.has(id)) continue;
				const summary = member(id);
				if (summary === null) continue;
				add(loose, summary);
			}
			counts.set("", loose);
			return counts;
		}

		/**
		 * The span for one row, created through the row's own document.
		 * @param row - the Workspace header row.
		 * @returns the marked span, or null when no document can build one.
		 */
		function newCountSpan(row) {
			const doc = row?.ownerDocument ?? (typeof document === "undefined" ? null : document);
			if (typeof doc?.createElement !== "function") return null;
			const span = doc.createElement("span");
			span.setAttribute(COUNT_ATTR, "1");
			span.className = "pbp-ws-count";
			return span;
		}

		/**
		 * Place, refresh and withdraw one span per Workspace header.
		 *
		 * The row is a flex line whose title cell absorbs the width and whose action
		 * strip only renders on hover. So the number goes immediately before that
		 * strip: appended last, it would slide left the moment the pointer arrives. A
		 * repaint edits the span already there and a row with nothing to say loses it,
		 * which is what makes repeated passes idempotent — the observer this feeds is
		 * watching the very subtree it writes.
		 *
		 * @param root - the subtree to decorate.
		 * @param counts - the Map from {@link countWorkspaceSessions}.
		 * @param hint - builds the tooltip that says what `x/y` means.
		 * @returns how many rows carry a number.
		 */
		function paintWorkspaceCounts(root, counts, hint) {
			if (typeof root?.querySelectorAll !== "function") return 0;
			let painted = 0;
			for (const row of root.querySelectorAll(WORKSPACE_ROW_SELECTOR)) {
				const key = String(row.getAttribute?.("data-row-key") ?? "").slice(WORKSPACE_ROW_PREFIX.length);
				const entry = typeof counts?.get === "function" ? counts.get(key) : undefined;
				const own = typeof row.querySelector === "function" ? row.querySelector("[" + COUNT_ATTR + "]") : null;
				if (entry === undefined || entry.all === 0 || entry.all === undefined) {
					// A Workspace with no eligible Session at all reads as nothing,
					// and a folded-away or deleted row's span goes with it.
					if (own !== null && typeof own.remove === "function") own.remove();
					continue;
				}
				const text = entry.active + "/" + entry.unarchived + "/" + entry.all;
				const span = own ?? newCountSpan(row);
				if (span === null) continue;
				painted += 1;
				if (span.textContent !== text) span.textContent = text;
				if (typeof hint === "function") {
					const tip = hint(entry.active, entry.unarchived, entry.all);
					if (span.getAttribute?.("title") !== tip && typeof span.setAttribute === "function") {
						span.setAttribute("title", tip);
					}
				}
				// `children` is a live HTMLCollection in a browser — array-like but with
				// no indexOf — so read it through Array.from, which also covers a test's
				// plain array.
				const kids = Array.from(row.children || []);
				const hasClass = (node, name) => String(node?.className ?? '').split(/\s+/).includes(name);
				// Insert after the title cell, never before it. ui-workspace also adds
				// a hover-only .rowActions strip; when that exists the number belongs
				// just ahead of it. The ungrouped bucket has no strip at all, and
				// falling back to the row's last child would put the number *before*
				// the title, so the title cell is the structural anchor instead.
				let anchorIndex = kids.findIndex((child) => hasClass(child, 'rowActions'));
				if (anchorIndex < 0) {
					const titleIndex = kids.findIndex((child) => hasClass(child, 'projectText'));
					anchorIndex = titleIndex < 0 ? kids.length : titleIndex + 1;
				}
				const anchor = anchorIndex < kids.length ? kids[anchorIndex] : null;
				const wanted = anchor === null ? kids.length - 1 : anchorIndex;
				if (span.parentNode === row && kids.indexOf(span) === wanted) continue;
				if (span.parentNode === row && typeof span.remove === "function") span.remove();
				if (anchor === null) {
					if (typeof row.appendChild === "function") row.appendChild(span);
				} else if (typeof row.insertBefore === "function") {
					row.insertBefore(span, anchor);
				}
			}
			return painted;
		}

		/**
		 * Take every painted count out of a subtree.
		 * @param root - the subtree to clean.
		 * @returns how many spans were removed.
		 */
		function clearWorkspaceCounts(root) {
			if (typeof root?.querySelectorAll !== "function") return 0;
			let removed = 0;
			for (const span of root.querySelectorAll("[" + COUNT_ATTR + "]")) {
				if (typeof span.remove === "function") { span.remove(); removed += 1; }
			}
			return removed;
		}

		/**
		 * Whether a mutation record came from this package's own paint.
		 * @param record - a MutationRecord.
		 * @returns true when every node the record moved is one of ours.
		 */
		function isOwnMutation(record) {
			const moved = []
				.concat(Array.from(record?.addedNodes ?? []))
				.concat(Array.from(record?.removedNodes ?? []));
			if (moved.length === 0) return false;
			return moved.every((node) => typeof node?.getAttribute === "function" && node.getAttribute(COUNT_ATTR) !== null);
		}

		/**
		 * Keep the numbers in the rows for as long as the feature is installed.
		 *
		 * @param env - `{ root, read, hint, schedule, Observer }`: the subtree to paint, a
		 *   snapshot reader, the tooltip builder, and the two page primitives (both
		 *   optional so a page without them still paints once instead of throwing).
		 * @returns `{ refresh, stop }`; `stop` disconnects and cleans the rows.
		 */
		function startWorkspaceCounts(env) {
			const root = env?.root;
			const read = env?.read;
			if (typeof root?.querySelectorAll !== "function" || typeof read !== "function") {
				return { refresh() {}, stop() {} };
			}
			const Observer = env?.Observer;
			const schedule = env?.schedule ?? ((run) => (typeof setTimeout === "function" ? setTimeout(run, 16) : run()));
			let stopped = false;
			let queued = false;
			let observer = null;
			const repaint = () => {
				queued = false;
				if (stopped) return;
				paintWorkspaceCounts(root, read(), env?.hint);
			};
			const queue = () => {
				if (stopped || queued) return;
				queued = true;
				schedule(repaint);
			};
			if (typeof Observer === "function") {
				observer = new Observer((records) => {
					// Rows appear, fold and disappear as the user browses, so the
					// observer is the trigger; a record that only moved our own span is
					// this loop's output and must not re-enter it.
					if (Array.from(records ?? []).some((record) => !isOwnMutation(record))) queue();
				});
				observer.observe(root, { childList: true, subtree: true });
			}
			queue();
			return {
				refresh: queue,
				stop() {
					stopped = true;
					if (observer !== null && typeof observer.disconnect === "function") observer.disconnect();
					observer = null;
					clearWorkspaceCounts(root);
				},
			};
		}

		//#endregion

		//#region plugin

		// Only services this plugin cannot work without. The Session list and the
		// Workspace navigation are resolved through `ctx.get` / `ctx.inject`
		// instead of being listed here: listing a service that a given composition
		// never activates would block `apply` forever, and both are extras (the
		// running-state warning and the post-delete navigation), not prerequisites
		// for rendering the menu item.
		// The Workspace count reads the same services the sidebar rows read. Cordis
		// only exposes a service to a plugin that names it here, and sub-services
		// such as `uiSession.sessionStatus` have to be named separately from their
		// parent (ui-workspace declares all four of these for the same reason).
		const inject = [
			"uiSession", "uiSession.sessionStatus", "sessions", "workspaces",
			"configForms", "slots", "locale",
		];

		/**
		 * Install the dictionaries, the Settings page and the feature surfaces.
		 *
		 * @param ctx - the Client root context.
		 */
		function apply(ctx) {
			insertStyles();
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-pocket-kit: dictionaries");
			const t = ctx.locale.bind(NS);

			/**
			 * Live feature switch from the switch file.
			 *
			 * While the file has not been read the answer is the feature's own
			 * default, not a blanket "on": a default-on feature may render
			 * optimistically, but an opt-in one (`deleteSession`) must stay hidden
			 * until the file explicitly says otherwise — flashing a destructive row
			 * and then withdrawing it is worse than a moment of nothing.
			 */
			const featureOn = (id) => {
				const feature = FEATURES.find((entry) => entry.id === id);
				const defaultOn = feature?.defaultOn !== false;
				try {
					const values = switchCache.values;
					return values === undefined ? defaultOn : values[id] !== false;
				} catch {
					return defaultOn;
				}
			};
			// Populate the cache once so the dock and the mark read real values.
			switchCache.load();

			// The Session list service powers the "is it running?" warning and the
			// post-delete refresh. It is not a hard dependency: a composition without
			// it still deletes, it just cannot say whether the Session was running.
			ctxRef = ctx;
			// The Session list may not be active yet (bundle order is not a
			// dependency), so take it now and again whenever it activates.
			const adoptSessions = (service) => { sessionsRef = service ?? null; };
			try {
				// `ctx.get` is the supported read; a bare test context may only carry
				// the property.
				adoptSessions(typeof ctx.get === "function" ? ctx.get("sessions") : ctx.sessions);
				if (sessionsRef === null && typeof ctx.inject === "function") {
					ctx.inject(["sessions"], (sub) => { adoptSessions(sub.sessions); });
				}
			} catch {
				sessionsRef = null;
			}

			// --- workspace session counts ---
			// The Workspace rows declare no seat, so this feature paints into them
			// (see the workspace session counts region). It is installed while its
			// switch is on and removed from the rows when it goes off, live.
			let workspacesRef = null;
			// The status table is what a row's own dot reads, so it is what the running
			// count reads too. A composition without it falls back to the list summary.
			let statusRef = null;
			try {
				statusRef = ctx.uiSession?.sessionStatus ?? null;
			} catch {
				statusRef = null;
			}
			let countsHandle = null;
			const adoptWorkspaces = (service) => {
				workspacesRef = service ?? null;
				if (countsHandle !== null) countsHandle.refresh();
			};
			try {
				adoptWorkspaces(typeof ctx.get === "function" ? ctx.get("workspaces") : ctx.workspaces);
				if (workspacesRef === null && typeof ctx.inject === "function") {
					ctx.inject(["workspaces"], (sub) => { adoptWorkspaces(sub.workspaces); });
				}
			} catch {
				workspacesRef = null;
			}

			/** Read both snapshots and count. Missing service means no numbers, not an error. */
			const readCounts = () => {
				const sessions = sessionsRef?.list?.getSnapshot?.();
				const workspace = workspacesRef?.list?.getSnapshot?.();
				if (sessions === undefined || workspace === undefined) return new Map();
				return countWorkspaceSessions(
					sessions,
					workspace.items,
					workspace.archivedSessionIds,
					currentSessionId(),
					typeof statusRef?.getSnapshot === "function" ? statusRef.getSnapshot() : undefined,
				);
			};
			/** The tooltip that says what a bare `x/y` cannot. */
			const countHint = (active, unarchived, all) => {
				try {
					return t("feature.workspaceCounts.hint", { active, unarchived, all });
				} catch {
					return active + "/" + unarchived + "/" + all;
				}
			};
			const mountCounts = () => {
				if (countsHandle !== null) return;
				// A test context, or a composition with no page, simply has no rows.
				if (typeof document === "undefined" || typeof document.body?.querySelectorAll !== "function") return;
				countsHandle = startWorkspaceCounts({
					root: document.body,
					read: readCounts,
					hint: countHint,
					Observer: typeof window === "undefined" ? undefined : window.MutationObserver,
				});
			};
			const unmountCounts = () => {
				if (countsHandle === null) return;
				countsHandle.stop();
				countsHandle = null;
			};
			const syncCounts = () => {
				if (featureOn("workspaceCounts")) mountCounts();
				else unmountCounts();
			};
			ctx.effect(() => {
				syncCounts();
				// Browsing moves the rows, which the observer watches; a snapshot edit
				// moves a number without moving the DOM at all, so these subscriptions
				// carry it instead. Each is optional: a service that never activates
				// leaves the counts reading from whatever did.
				const detach = [];
				const follow = (source) => {
					if (typeof source?.subscribe !== "function") return;
					try {
						const off = source.subscribe(() => countsHandle?.refresh());
						if (typeof off === "function") detach.push(off);
					} catch {
						// An un-subscribable source is no worse than an absent one.
					}
				};
				follow(sessionsRef?.list);
				follow(workspacesRef?.list);
				follow(statusRef);
				switchCache.subscribers.add(syncCounts);
				switchCache.load();
				return () => {
					switchCache.subscribers.delete(syncCounts);
					for (const off of detach) {
						try { off(); } catch {}
					}
					unmountCounts();
				};
			}, "dsh-pocket-kit: workspace session counts");

			// One collapsible row in Settings → General, like dsh-retrace does,
			// instead of a standalone Settings section. The row lives only while
			// the Host serves this namespace; an older shell without this seat
			// simply shows no Pocket Kit preference, and the rest of the plugin
			// keeps working. It reads and writes the switch file through the
			// Host's /switches route, so no configForms hook is injected.
			try {
				ctx.slots.inject("settings.general.item", () => ctx.slots.register({
					name: "settings.general.item",
					id: NS,
					// Retrace is 30; this row reads as the next plugin-owned item.
					order: 35,
					locale: NS,
					inject: () => ({}),
				}, GeneralKitRow));
			} catch {
				// A shell without this seat has no General section to extend.
			}

			// Feature surfaces. Each one is a Session-scoped slot occupant that
			// renders nothing while its switch is off, so turning a feature off
			// needs no unmounting of the whole plugin.
			try {
				ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({
					name: "conversation.input.dock",
					id: NS + "/recovery",
					locale: NS,
				}, RecoveryDock));
			} catch {
				// A shell without this seat simply has no composer dock; the
				// Settings page still works, so this is not a load failure.
			}

			// The corner logo. `sidebar.brand.mark` is single-kind and the official
			// plugin fills it at priority 0; a single slot renders its lowest
			// priority, so -1 replaces the mark without touching the wordmark, the
			// New-Session behaviour, or the collapsed rail. A shell that predates
			// the slot keeps its own mark and loses nothing else.
			try {
				ctx.slots.inject("sidebar.brand.mark", () => ctx.slots.register({
					name: "sidebar.brand.mark",
					id: NS + "/logo",
					priority: -1,
					// The mark reads the switch through the shared switch cache, not
					// the config form, so it needs no injected config hook.
					inject: () => ({}),
				}, CustomBrandMark));
			} catch {
				// No such seat: the rest of the page still works.
			}

			// The delete-session feature: one red menu item on a Session row plus the
			// frame-wide confirmation dialog. Both are separate occupants, so they
			// share the pending request through `deleteRequest` rather than state.
			// Each renders nothing while the switch is off, so turning it off needs
			// no unmounting and no restart.
			function DeleteMenuItemSeat(props) {
				// Subscribe to the switch file: turning the feature on in Settings must
				// take effect on the next menu open, without a page reload.
				const [, tick] = useState(0);
				useEffect(() => {
					const notify = () => tick((n) => n + 1);
					switchCache.subscribers.add(notify);
					switchCache.load();
					return () => { switchCache.subscribers.delete(notify); };
				}, []);
				return h(DeleteSessionMenuItem, {
					sessionId: props?.sessionId,
					displayTitle: props?.displayTitle,
					useMenuOpenState: props?.useMenuOpenState,
					enabled: featureOn("deleteSession"),
					t: props?.t ?? t,
				});
			}

			try {
				ctx.slots.inject("sidebar.workspaces.session.menu.item", () => ctx.slots.register({
					name: "sidebar.workspaces.session.menu.item",
					id: NS + "/delete-session",
					// Between the built-in Fork (300) and Copy ID (450): destructive
					// actions read last, and the built-in Archive already sits in the
					// footer below every legacy entry.
					order: 400,
					locale: NS,
				}, DeleteMenuItemSeat));
			} catch {
				// A shell without this seat simply has no row menu entry.
			}

			try {
				ctx.slots.inject("shell.overlay", () => ctx.slots.register({
					name: "shell.overlay",
					id: NS + "/delete-session-confirm",
					locale: NS,
				}, function DeleteOverlaySeat(props) {
					// The framework hands a `t` seat to any entry declaring a
					// locale; the fallback keeps the dialog translatable even in
					// a composition that renders the seat without one.
					return h(DeleteSessionDialog, {
						t: typeof props?.t === "function" ? props.t : t,
						onDeleted: props?.onDeleted,
					});
				}));
			} catch {
				// Without the overlay layer the menu item opens nothing; leaving it out
				// is better than a delete path with no confirmation.
			}

			// The new-conversation hero mark (the fish left of "探索未至之境").
			// This single-kind slot has no shipped occupant; the shell renders a
			// native fish as its natural fallback, which disappears once we seat
			// an occupant, so CustomHeroMark draws that native fish itself while
			// the switch is off. The runtime assigns single-slot priorities, so
			// a plain registration is enough to own the corner.
			try {
				ctx.slots.inject("conversation.hero.brand.mark", () => ctx.slots.register({
					name: "conversation.hero.brand.mark",
					id: NS + "/hero-logo",
					inject: () => ({}),
				}, CustomHeroMark));
			} catch {
				// An older shell without this seat keeps its own hero fish.
			}

			function RecoveryDock(props) {
				const sessionId = props?.session?.sessionId;
				return h(RecoveryBanner, {
					sessionId,
					inputActions: props?.inputActions,
					enabled: featureOn("inputRecovery"),
					t: props?.t ?? t,
				});
			}
		}

		//#endregion

		exports.apply = apply;
		exports.inject = inject;
		exports.FEATURES = FEATURES;
		exports.fetchRecovered = fetchRecovered;
		exports.ackRecovered = ackRecovered;
		// Components exported for the tests, which drive them with plain element
		// objects instead of mounting React.
		exports.__test = {
			FeaturesSection, FeatureRow, GeneralKitRow, RecoveryBanner, KitNavIcon, CustomBrandMark, CustomHeroMark,
			SwitchesPage, insertStyles, DeleteSessionMenuItem, DeleteSessionDialog,
			useDeleteRequest, deleteRequest, isRunning,
			// The Workspace count decorator is DOM-driven, so a test drives it through a
			// stand-in subtree; the two literals it must agree with are exported too.
			countWorkspaceSessions, paintWorkspaceCounts, clearWorkspaceCounts, startWorkspaceCounts,
			isOwnMutation, COUNT_ATTR, CSS, dictionaries: { zh, en },
			// The browser check drives a switch flip through the same cache the page
			// writes, instead of reaching for a Host it does not have.
			switchCache,
		};
		// The switch cache is process-wide, so a test that changes what the route
		// returns must be able to start from "unread" again.
		exports.__test.resetSwitchCache = () => {
			switchCache.values = undefined;
			switchCache.path = "";
			switchCache.errors = [];
			switchCache.subscribers.clear();
			switchCache.loading = undefined;
		};
		exports.RECOVERED_PATH = RECOVERED_PATH;
		exports.RECOVERED_ACK_PATH = RECOVERED_ACK_PATH;
		exports.LOGO_ROUTE = LOGO_ROUTE;
		exports.SWITCHES_PATH = SWITCHES_PATH;
		exports.DELETE_PATH = DELETE_PATH;
		exports.requestDelete = requestDelete;
		return module.exports;
	},
});