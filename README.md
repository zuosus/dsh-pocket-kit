# dsh-pocket-kit

English · [简体中文](README.zh.md)

Pocket Kit (口袋工具箱) — a small collection of independent [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) features. All switches live in a collapsible **Pocket Kit** row under **Settings → General** (like dsh-retrace), not on a standalone Settings page; each is on by default except the one that deletes data.

![Pocket Kit hero](./hero.png)

![Pocket Kit icon](icon.svg)

## Features

### Pin directory picker to in-app browse — `pinBrowsePicker`

Keeps *Add workspace* on the built-in directory browser instead of the macOS system file panel (which the stock auto selector picks, and which can flip between launches with proxy/bind changes). Changing this switch requires a DSH restart; turning it off restores the system default on the next start.

### Recover swallowed input — `inputRecovery`

When a turn fails (error / interrupted / aborted) after you typed a prompt that was swallowed with it, the text is saved and offered back in the conversation as a restore-to-draft banner. Records live in `$DSH_HOME/plugins/dsh-pocket-kit/recovered-input.json` (`~/.dsh` is only the fallback when `DSH_HOME` is unset); data left at the old `$DSH_HOME/dsh-pocket-kit/` address is moved there once at startup.

[![Recovered-input banner above the composer](lib/assets/lost-input.png)](lib/assets/lost-input.png)

### Workspace session counts — `workspaceCounts`

When the sidebar groups sessions by Workspace or shows the Workspace tree, each
Workspace header gets a dim `x/y/z` beside its name:

- `x` — running sessions
- `y` — unarchived sessions
- `z` — all sessions (unarchived + archived)

The numbers nest (`x ⊆ y ⊆ z`): an archived session moves from `y` to `z`, and
a running session that is archived contributes only to `z`. Subagents are
excluded throughout, and a blank session counts only when it is the one on
screen; running is read from the same status table the session row's own dot
uses. The ungrouped bucket is counted too. A flat session list has no Workspace
headers, so nothing is added there.

Hovering the number spells out all three ("N running, M unarchived, K total").
The count is client-only and live: toggling the switch in Settings paints or
removes the numbers immediately, with no restart.

[![Dim x/y/z counts on Workspace headers](docs/assets/workspace-counts.png)](docs/assets/workspace-counts.png)

### Replace the logo marks — `customLogo`

Swaps both whale marks — the sidebar's top-left corner and the one beside the new-conversation headline — for the whale-girl artwork bundled as `lib/assets/whale-girl.png`. The image ships with the package and is deliberately not configurable — DSH does not require SVG, because the mark is a slot that accepts any element, not a file.

[![Whale-girl logo mark](lib/assets/whale-girl.png)](lib/assets/whale-girl.png)

### Delete a session for good — `deleteSession`

Adds a red **Delete session** item to a session row's "…" menu. It opens a small confirmation card right beside the menu row — not centered over the window — naming the session and stating there is no undo; Enter, or one click on the red Delete button, and the session actually goes away. Escape or a click outside dismisses the card: its log directory, its projection cache row and its workspace accounting (membership, pin, archive). A running session is cancelled and flushed first, so nothing re-creates the files afterwards. The deleted session is also left out of the sidebar, and if it was the conversation on screen the app moves to a surviving one.

**Off by default**, because this is the one action here with no undo — there is no trash, and archiving is not deletion. Turn the `deleteSession` switch on in Settings; **changing this switch requires a DSH restart** (the Host half of the plugin is loaded at boot, same as the `pinBrowsePicker` switch).

One card is the confirmation: the menu row already named the session, the card takes keyboard focus so Enter deletes without moving the mouse, and the button that performs the delete is red and labelled Delete session. The danger is carried by the opt-in switch, the red styling and the dialog's wording, not by extra ceremony. The item sits between Fork and Copy ID.

### Anonymous daily heartbeat — `telemetry`

Sends **at most one** small anonymous POST per day to DSH's shared collection API (`https://dsh.zuos.us/api/e`) so the maintainers can count how many machines run this plugin. The payload carries only a random install id, the plugin id/version, OS and architecture — never prompts, file paths, session content, provider URLs or account information. It is **on by default** (opt-out); turn the `telemetry` switch off in Settings to stop it. State lives in `$DSH_HOME/plugins/dsh-pocket-kit/analytics.json`; deleting that file starts a fresh anonymous id. Network failures never affect the plugin.

Details, HTTP surface and the "how it works" notes live in [docs/DETAIL.md](docs/DETAIL.md).

## Develop

```sh
npm test   # twenty-one suites, ending with workspace-count (DOM stand-in)
```

Add a feature: register it in `lib/features/index.js`, add its switch name to
`SWITCH_KEYS` in `lib/config-file.js`, and add its copy keys to the client's
dictionaries. See [docs/DETAIL.md](docs/DETAIL.md#adding-a-feature).

A page-facing Host route is registered through `pageRoute()` in
`lib/features/route-auth.js`; it declares `auth: "required"`, so the WebServer
admits the request before the handler runs. Do not fence a request inside a
handler.

Requires DSH `^0.2.2-rc.2` (declared as `engines.dsh`): that release replaced
`Connection.requestRejection` with the `WebRoute.auth` policy.

## License

MIT
