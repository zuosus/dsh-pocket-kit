# Pocket Kit — a small-feature collection

`dsh-pocket-kit` (口袋工具箱) is a **collection of independent small features** for DeepSeek
Harness, not a single-purpose plugin. Each feature has its own switch on the
plugin's Settings page (`口袋工具箱` / `Pocket Kit`), and every switch is on
by default except `forceSystemModelPicker`, which is opt-in.

Two parts ship together:

| Part | Where | What it is |
|---|---|---|
| Directory-picker pin | `cordis.patch.yml` + `lib/features/pin-browse-picker.js` | Disables the stock auto row and mounts one interaction pair during Host boot: the in-app **browse** backend by default, or the stock auto selector when the switch is off. |
| Feature collection | `lib/index.js`, `lib/features/*`, `lib/client.js` | A normal Host + Client plugin row. The Host installs the enabled features; the Client contributes the Settings page and the feature surfaces. |

## Features

### `inputRecovery` — recover a swallowed prompt

A prompt is durably recorded twice on its way into a turn:

1. an `agent/inbox/spliced` on target `next-turn` inserts the message into the
   Agent inbox the moment the browser sends it, before any model work;
2. a later `agent/inbox/spliced` with `removedCount > 0` **claims** it for the
   turn that is about to run.

The bubble you see in the transcript is a *third* event — `user/message` — which
the AgentLoop logs only after turn processing starts. When a turn dies before
that point (a Host plugin throws during tool wiring, a provider explodes on the
first step, the process exits mid-turn), the log holds the claim and the failure
and **no** `user/message`. Chat then renders the turn-error row and nothing else:
your prompt is gone from the UI even though it is sitting in the session log,
intact.

With this feature on:

- the Host watches the live `session/event` feed, remembers which human messages
  the inbox inserted and which ones a turn claimed, and when a turn ends in
  `error` / `interrupted` / `aborted` without ever logging a claimed message, it
  records the text plus the failure reason;
- records persist under `$DSH_HOME/plugins/dsh-pocket-kit/recovered-input.json`
  (`~/.dsh` is only the fallback when `DSH_HOME` is unset), so a Host restart
  does not lose a pending one. A store left at the pre-`plugins/` address
  `$DSH_HOME/dsh-pocket-kit/` is moved there once, at startup;
- the page polls a same-origin route and shows the recovered text above the
  composer, with **Put it back** (restores the real draft through the Session's
  own input actions, undo stack included), **Copy** (clipboard fallback) and
  **Dismiss**.

The two routes are fenced with the composition's `connection.requestRejection`,
the same Host/Origin plus login-cookie check the open-in-app routes rely on:

```
GET  /dsh-pocket-kit/recovered-input?session=<id>
POST /dsh-pocket-kit/recovered-input/ack   { session, ids }
```
### Where plugin data lives

Every file this package owns goes in **its own directory under
`$DSH_HOME/plugins/`**, next to the other plugins' data
(`$DSH_HOME/plugins/dsh-generative-ui/`, `…/dsh-model-flatmap/`):

| Concern | Behaviour |
|---|---|
| Address | `<DSH_HOME>/plugins/dsh-pocket-kit/` — `lib/plugin-dir.js` resolves it |
| `$DSH_HOME` | wins over `~/.dsh`; a blank value counts as unset; `~` expands; a relative value is normalised to absolute |
| Store file | `recovered-input.json`, resolved per call (`resolveStorePath()`), not at import time |
| One-time move | `<DSH_HOME>/dsh-pocket-kit/` → `<DSH_HOME>/plugins/dsh-pocket-kit/`, at `apply()`, before anything is read |
| New address exists | nothing happens — a move never overwrites and never merges, not even into an empty directory |
| Old address absent | nothing happens (the normal state of a fresh install) |
| Move fails | swallowed and logged; the feature keeps reading the **old** address, so a pending recovery is never lost |
| Idempotent | a second run finds the move done and does no I/O |

The move is `rename` first (cheap, same filesystem) and falls back to a
recursive copy plus delete on `EXDEV` — `$DSH_HOME` can span mount points, and
then no inode can be shared. It runs synchronously because `apply()` is a
synchronous Host hook and the store must be in place before the first read.

### Where a switch lives

A feature switch is a boolean in the plugin's own config file,
`$DSH_HOME/plugins/dsh-pocket-kit/config.yaml` (`lib/config-file.js`). The
Settings page reads and writes it through the Host's
`/dsh-pocket-kit/switches` route, so the file is the single source of truth for
both halves.

**Why not the profile patch.** The switches used to be Host Config fields, so the
Settings page wrote them through `configForms` and they landed in the profile's
`cordis.patch.yml`. That file is the patch layer for the whole profile — the app,
other plugins and hand edits all touch it — so flipping one switch meant opening a
file where every other entry is also editable, and it was not ours to back up or
migrate.

**Why not localStorage.** The Web GUI's port changes on every launch, and
localStorage is origin-scoped (scheme + host + port), so a browser store starts
empty after a restart and the switches would silently reset.

| Concern | Behaviour |
|---|---|
| Precedence | Config defaults < profile patch (`cordis.patch.yml`) < this file |
| Why the file wins | It is the user's most explicit, most recent statement — what the Settings page writes |
| Key the file omits | Falls back to the patch, so an existing install keeps its behaviour across the upgrade |
| Missing file | Normal and silent: the zero-config user sees nothing |
| Malformed file | Reported, not swallowed — "I changed it and nothing happened" is the hardest failure to self-diagnose |
| Non-boolean value | Reported and skipped, so one bad line cannot take the other switches down |
| Near-miss key | Named as a probable typo (`customlogo` → did you mean `customLogo`?) |
| Write | Atomic (temp file + rename), preserves comments and key order, mode `0600` |
| Read | Cached in the Host (`createSwitchStore`) and in the page (one shared cache), so a write is visible to every feature on its next check |

```yaml
# $DSH_HOME/plugins/dsh-pocket-kit/config.yaml
customLogo: false
inputRecovery: true
```

Delete a key to fall back to the default; a hand-edited value takes effect the
next time a feature reads it (immediately for the live switches, after a restart
for `pinBrowsePicker` and `forceSystemModelPicker`).

### `customLogo` — replace the sidebar's corner logo

The mark in the sidebar's top-left corner is not a bundled asset: the sidebar
shell declares `sidebar.brand.mark` as a **single-kind slot**, and
`@deepseek-ai/dsh-client-ui-brand-official` fills it with `<FishLogo/>` at the
default priority 0. A single slot renders its **lowest-priority** registration,
so this plugin registers at priority `-1` and wins the corner while the shell
keeps everything around it — the wordmark (`sidebar.brand.name`), the
New-Session behaviour, and the collapsed rail are untouched.

**DSH does not require SVG.** The slot owner receives a React node, not a file
path, so a raster PNG works exactly like an SVG: the mark is an `<img>` over a
Host-served URL. Converting the image to SVG would have thrown away quality for
no reason.

**The artwork ships with the package.** `lib/assets/whale-girl.png` is part of
the plugin, not a preference: the feature exists to put one fixed, reviewed
piece of artwork in the corner, so there is no path field and nothing to point
at the wrong file. Swapping the picture means replacing that file in the
package.

The bytes cannot come from the page — a browser cannot read a path inside an
installed package — so the Host serves them on one same-origin route, fenced
with `connection.requestRejection` like the open-in-app routes:

```
GET /dsh-pocket-kit/logo
```

| Concern | Behaviour |
|---|---|
| Image | `lib/assets/whale-girl.png`, 256×256 RGBA, shipped in `files` via `lib` |
| Format | Content type from the file extension (PNG, SVG, JPEG, WebP, GIF, AVIF) |
| Staleness | Read per request, with an ETag and `no-cache`, so replacing the asset changes the picture instead of being pinned by the browser |
| Switch off | Route answers 404 and the mark renders DSH's own `<FishLogo/>` |
| Unreadable file | Route answers 404 and the mark falls back to DSH's own icon, so the corner is never blank |
| Fencing | `requestRejection` refuses cross-origin/unauthenticated reads with 401/403 |

The switch lives in the plugin's own config file (see `lib/config-file.js`), so
turning it off restores the native mark immediately, with no restart.

### `pinBrowsePicker` — pinned directory picker

DSH's "Add workspace" button hands the flow to whichever directory-picker backend
occupies the workspace `directoryFlow` slot. The shipped composition mounts
`@deepseek-ai/dsh-host-directory-picker-auto`, which samples the host **once per
boot** and picks a backend:

| Condition | Backend |
|---|---|
| `trustedHosts` admits a non-loopback authority | `browse` |
| the webserver bind address is not loopback | `browse` |
| `SSH_CONNECTION` or `SSH_TTY` is present | `browse` |
| darwin or win32 | `native` |
| linux with a display and zenity/kdialog on `PATH` | `native` |
| anything else | `browse` |

Because the sample is taken at boot, any change to those inputs between loads — a
proxy rewriting the bind/authority facts, a Clash fake-ip, a different SSH launch —
flips the interaction, and "Add workspace" suddenly opens Finder instead of the
built-in file manager. The patch therefore disables the stock auto row, and this
feature mounts exactly one interaction during Host boot, the same way the auto
selector mounts its own pair:

| `pinBrowsePicker` | Mounted rows |
|---|---|
| on (default) | `@deepseek-ai/dsh-host-directory-picker-browse` + `@deepseek-ai/dsh-client-ui-directory-picker-browse` |
| off | `@deepseek-ai/dsh-host-directory-picker-auto`, which resolves and mounts its own pair — exactly the behaviour without this plugin |

**Changing the switch needs a DSH restart.** A picker interaction is a pair: a
Host backend that registers `ctx.directoryPicker`, and a Client surface that
fills ui-workspace's directory-flow slot. A page only receives the client
bundles that were Loader rows when its boot graph was composed, so a surface
added after the page loaded can never appear in that page — and swapping only
the Host half would leave the open page driving a capability the Host no longer
serves. The switch saves immediately (it lands in the plugin's config file, as
`pinBrowsePicker: false`) and the Settings row states that a restart applies it.
The module deliberately keeps no runtime swap: half-applying would break the
picker for the rest of the session.

### `forceSystemModelPicker` — force the system model picker

The composer's model control is the `conversation.input.model` seat. DSH ships
its own picker there, but a third-party plugin can shadow it by registering the
same seat — `dsh-model-flatmap` does so at a negative priority, and
`dsh-acp-agents` occupies it at the default priority.

**Why this is a Host-side row disable, not a preference write.** The first
attempt had the Client write the shared `dshmf:mode` localStorage key that a
replacement reads. That cannot work in the Web GUI:

| Failure | Why |
|---|---|
| Port changes every launch | `localStorage` is origin-scoped (scheme + host + **port**), so the key never survives a restart — the next page starts from an empty store |
| Activation order | A replacement such as `dsh-model-flatmap` activates **before** this package (bundle order) and reads that key during activation, so a write from here always arrives too late |
| Re-mounting | The replacement reconciles on every slot change and re-registers while its mode is not `native` |

A Loader row has none of those problems: it is decided on the Host at boot, with
no origin, no storage and no ordering race.

**What it does.** While the switch is on, the Host disables the Loader rows of
plugins known to occupy the model seat. Disabling a row removes it from the
composition, so the shipped `ModelSelect` underneath is elected — the system
control this feature promises.

| Concern | Behaviour |
|---|---|
| Default | Off: installing the plugin changes nothing about the picker |
| On | Disables the occupying rows during Host boot |
| When it applies | Next DSH start; the Settings row says so |
| Known occupants | `dsh-model-flatmap` (row `dsh-model-flatmap`), `dsh-acp-agents` (row `acp-agents`) |
| Unknown occupants | `extraOccupants` in Config takes package names, so a plugin newer than this release can still be named |
| Identity check | A row is only removed when its package name matches; the row id alone is not trusted, so an unrelated plugin can never be disabled by a colliding id |
| Missing row / loader | Skipped, never an error: this feature must not be able to fail a profile boot |
| Host half | Disables rows; there is no Client-side state |

**Disabling ACP also disables ACP delegation.** `dsh-acp-agents` provides the
`acp_delegate` tool and the ACP providers in addition to its model control. A
Loader row is all-or-nothing, so the Settings copy states this trade-off rather
than hiding it.

### `telemetry` — anonymous daily usage heartbeat

How many machines run Pocket Kit? npm downloads cannot answer (CI, mirrors and
reinstalls all count) and a browser counter cannot either (the Web GUI's port
changes every launch and a tab that is never reloaded reports nothing). One
anonymous POST per machine per local day to DSH's shared collection API is
enough — it routes records by the payload's `p` field, so this plugin gets its
own statistics line with no server change.

| Concern | Behaviour |
|---|---|
| Default | **On** (opt-out): turn the `telemetry` switch off in Settings to stop it |
| Endpoint | `https://dsh.zuos.us/api/e` (fixed; no configuration surface) |
| Cadence | At most one attempt per machine per local day (`Asia/Shanghai`, fixed UTC+8) |
| Event kinds | `install` on first run, `heartbeat` on later days |
| Install id | Random UUIDv4 in `analytics.json`; tied to no account; deleting the file starts fresh |
| Payload fields | `v, p, id, k, ver, os, arch`, plus `host` only when known — no prompts, paths, sessions, provider URLs or account data |
| Failure | Swallowed; the day is recorded so it is not retried; 30 consecutive failures degrade the reporter |
| Timeout | 5 s per request; the plugin never blocks on the network |
| State | `$DSH_HOME/plugins/dsh-pocket-kit/analytics.json`, mode `0600`, atomic write |
| Switch off | Sends nothing, writes no state |

The reporter is a plain module (`lib/features/telemetry.js`) with all
dependencies injected (fetch, clock, directory, enabled), so the tests run
entirely offline against temp directories and stubbed clocks.

## Adding a feature

1. Add `lib/features/<id>.js` exporting `apply(ctx, enabled)`.
2. Add one row to `FEATURES` in `lib/features/index.js` (Host) and one row to
   `FEATURES` in `lib/client.js` (Settings copy).
3. Add the boolean to `Config` in `lib/index.js`:

   ```js
   export const Config = z.object({
     inputRecovery: z.boolean().default(true).volatile(),
     yourFeature: z.boolean().default(true).volatile(),
   })
   ```


The Settings page picks the new switch up from the Config schema, so nothing in
the page needs editing.

## Install

The package is already linked into the `desktop` profile as
`link:/Users/chi/.dsh/workspace/dsh-pocket-kit`. Host-side changes need a DSH
restart; Client-side changes are served from the same bundle on reload.