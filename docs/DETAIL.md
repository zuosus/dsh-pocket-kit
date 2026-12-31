# Pocket Kit — a small-feature collection

`dsh-pocket-kit` (口袋工具箱) is a **collection of independent small features** for DeepSeek
Harness, not a single-purpose plugin. Each feature has its own switch in the
plugin's collapsible **Pocket Kit** row under **Settings → General**
(`settings.general.item`; 口袋工具箱 / Pocket Kit), and every switch is on by
default — except `deleteSession`, which is opt-in because it destroys data.

Two parts ship together:

| Part | Where | What it is |
|---|---|---|
| Feature collection | `lib/index.js`, `lib/features/*`, `lib/client.js` | A normal Host + Client plugin row. The Host installs the enabled features; the Client contributes the Settings row and the feature surfaces. |

The package used to ship a second part — a directory-picker pin that disabled the
stock `directory-picker` row and mounted a chosen interaction pair. It is gone;
see [`pinBrowsePicker` removal](#pinbrowsepicker-removed) below for why no
replacement is possible.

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

The two routes declare `auth: "required"` on their registration (see
`lib/features/route-auth.js`). The WebServer performs the same Host/Origin plus
login-cookie check the open-in-app routes rely on, **before** the handler runs:

```
GET  /dsh-pocket-kit/recovered-input?session=<id>
POST /dsh-pocket-kit/recovered-input/ack   { session, ids }
```
### `workspaceCounts` — a dim `x/y/z` on Workspace headers

Sidebar browsing is a `single` slot that ui-workspace fills with its own
`WorkspaceBrowser`; its only child seats belong to **Session** rows
(`sidebar.workspaces.session.row.action`, `sidebar.session.row.*`). The
Workspace/project header row declares **no** seat at all. Adding a new slot to
the shell is out of scope for a plugin, so the count is a DOM decoration on the
row ui-workspace already renders:

```html
<div class="projectRow" data-row-key="workspace:<workspaceId>" role="treeitem">
  <span class="slot folder">…</span>
  <span class="slot chevron">…</span>
  <span class="projectText"><span class="title">…</span></span>
  <span class="rowActions">…</span>   <!-- hover-only; absent for the ungrouped bucket -->
</div>
```

`data-row-key` is the row's own identity (and its virtualization key), so it is
a stable enough hook. The ungrouped bucket is the empty key:
`data-row-key="workspace:"`. The painted span goes **after `.projectText` and
before `.rowActions`**, never last: `.rowActions` is `display:none` until hover
and appending after it would slide the number the moment the pointer arrives.
The title cell is the fallback anchor when a row has no action strip.

The numbers are read from the same services the sidebar's rows read from:

- `ctx.workspaces.list.getSnapshot()` → `items` (each with its `workspaceId`
  and `sessionIds`) and `archivedSessionIds`;
- `ctx.sessions.list.getSnapshot()` → `ids`, `byId` (with `running`, `blank`,
  `origin`, `retainedBy`), which also yields the current Session;
- `ctx.uiSession.sessionStatus` → the status table a row's own dot uses; its
  `running` outranks the list summary's.

Cordis only exposes a service to a plugin that names it in `exports.inject`;
sub-services must be named separately from their parent. Since DSH
0.4.0-alpha.1 the associated service key uses `:` (`uiSession:sessionStatus`);
property access stays `ctx.uiSession.sessionStatus`. The client therefore
declares `uiSession`, `uiSession:sessionStatus`, `sessions` and `workspaces`
(the same four ui-workspace declares). Without `uiSession:sessionStatus` the
read is rejected and the count silently falls back to the list summary's
`running`, which can disagree with the row's own dot. Both test suites model
that gate, so removing an inject name later fails rather than degrading
quietly.

Counting produces three numbers:

- `x` (active) — running sessions;
- `y` (unarchived) — sessions not in the registry-global archived set;
- `z` (all) — unarchived + archived.

They nest, `x ⊆ y ⊆ z`. An archived Session leaves `y` and lives only in `z`;
if it was running it also leaves `x`. An empty Workspace (no eligible Session
at all) gets no number. The count mirrors ui-workspace's `groupByWorkspace` and
`sessionVisible` for membership: subagents have no row of their own and a blank
Session counts only when it is on screen. Sessions owned by a Workspace are
attributed to it; the rest land in the ungrouped bucket. The sidebar's
`groupBy` lives in the `dsh.workspace.view.v5` store, whose bundle is not
shipped as a resolvable package, so the code does not read it: in flat mode
there are no `workspace:` rows and therefore nothing is painted, which is the
wanted outcome without guessing the store's serialization format.

A `MutationObserver` repaints when rows mount, fold or move; list/status
subscriptions repaint when a session starts, stops, archives or changes
Workspace. All mutations this decorator makes carry `data-pbk-ws-count` and are
filtered out, so a repaint cannot re-trigger itself. Turning the switch off
removes every span immediately; turning it on repaints. This feature is
**Client-only** — no Host module, no route, no restart — and is the one
exception to the usual "one Host row + one Client row" rule in *Adding a
feature* below.

Verification: `test/workspace-count.mjs` drives the counting and painting
functions against a DOM stand-in whose `children` is a live-collection lookalike
(that detail caught a real browser bug: `HTMLCollection` has no `indexOf`).
`test/workspace-count.browser.mjs` runs the shipped bundle in Chromium against
a page reproducing ui-workspace's row markup, theme tokens and real CSS rules,
then checks hover placement, a row added after mount, status/archive updates,
and both switch directions with screenshots. The running app needs a pairing
token, so the browser check uses a fixture rather than the live GUI; this is
stated here instead of claiming in-app verification.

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
deleteSession: true   # opt-in: permanent deletion has no undo
```

Delete a key to fall back to the default; a hand-edited value takes effect the
next time a feature reads it (immediately for the live switches, after a restart
for the boot-scoped `deleteSession`).

### `customLogo` — replace the corner and hero logos

One switch controls two whale marks:

| Mark | Slot | Owner fallback when off |
|---|---|---|
| Sidebar top-left corner | `sidebar.brand.mark` (single) | DSH's square `<FishLogo/>` |
| New-conversation headline (left of "探索未至之境") | `conversation.hero.brand.mark` (single) | The native 34×~25 hero fish |

The sidebar shell declares `sidebar.brand.mark` as a **single-kind slot**, and
`@deepseek-ai/dsh-client-ui-brand-official` fills it with `<FishLogo/>` at the
default priority 0. A single slot renders its **lowest-priority** registration,
so this plugin registers at priority `-1` and wins the corner while the shell
keeps everything around it — the wordmark (`sidebar.brand.name`), the
New-Session behaviour, and the collapsed rail are untouched.

The new-conversation hero declares `conversation.hero.brand.mark` (also a
single-kind slot) with owner props `{ size, className }`. No shipped plugin
occupies it, so the shell draws a native fish as the slot's natural fallback —
but that fallback disappears the moment an occupant registers. `CustomHeroMark`
therefore draws the same native fish itself (using `FISH_LOGO_PATH` /
`FISH_LOGO_VIEWBOX` from primitives) whenever the switch is off or the image
cannot load. The square artwork is letterboxed into the native 34×~25 box with
`object-fit: contain`, and the owner's `className` is forwarded so the hover
sway and primary-ink color still apply. This is the small fish beside the
headline, **not** the separate `conversation.hero.frame` PixelWhale canvas.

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
installed package — so the Host serves them on one same-origin route that
declares `auth: "required"` (see `lib/features/route-auth.js`):

```
GET /dsh-pocket-kit/logo
```

| Concern | Behaviour |
|---|---|
| Image | `lib/assets/whale-girl.png`, 256×256 RGBA, shipped in `files` via `lib` |
| Format | Content type from the file extension (PNG, SVG, JPEG, WebP, GIF, AVIF) |
| Staleness | Read per request, with an ETag and `no-cache`, so replacing the asset changes the picture instead of being pinned by the browser |
| Switch off | Route answers 404; the sidebar renders DSH's `<FishLogo/>` and the hero renders the native hero fish |
| Unreadable file | Route answers 404 and each mark falls back to its own native fish, so neither spot is ever blank |
| Fencing | `auth: "required"` makes the WebServer refuse cross-origin (403) and unauthenticated (401) reads before the handler runs |

The route is installed unconditionally (the feature is registered `always` in
`lib/features/index.js`), because the handler already checks the switch on every
request: while off it harmlessly answers 404, and the moment the Settings page
writes `customLogo: true` the next image request serves the artwork. Gating the
install on the boot value would break the live toggle — with the switch off at
boot the route would never exist, so switching it on would only produce a 404
and the native mark would stay put until DSH restarted.

The switch lives in the plugin's own config file (see `lib/config-file.js`), so
turning it off restores the native mark immediately, and turning it back on
brings the artwork back immediately — neither needs a restart.

### `pinBrowsePicker` removed

This switch used to pin *Add workspace* to the in-app browse backend by
disabling the stock `directory-picker` row and mounting a backend + surface pair
itself. DSH 0.2.3-alpha.3 removed the mechanism it depended on, so the switch and
its module are gone.

**Why there is no replacement.** The adaptive row
(`@deepseek-ai/dsh-host-directory-picker-auto`) is now the only composition point
for the interaction:

- it samples the host facts on activation and mounts the resolved backend, then
  publishes the choice to each rendered page as
  `__DSH_DIRECTORY_PICKER_BACKEND__`;
- both browser surfaces (`dsh-client-ui-directory-picker-browse` and
  `-native`) are always-registered Component Factories of the web-app bundle, not
  Loader rows a plugin can insert, and they occupy no slot;
- there is no Config field, runtime override, or new picker request.

Mounting a concrete backend row beside the active adaptive row therefore fails
loud with a duplicate `directoryPicker` service. The only way to pin an
interaction would be to disable the adaptive row and compose a concrete backend
alone — which serves Host-only `ctx.directoryPicker` and leaves the page with no
picker surface at all. That is strictly worse than DSH's own choice, so the
feature was dropped rather than degraded.

The remaining behaviour is DSH's: `browse` for a trusted non-loopback authority,
a non-loopback bind, an SSH launch, or Linux without a servable display/chooser;
`native` for an attended loopback desktop launch. A proxy or fake-ip that changes
those facts between boots can still flip the interaction — that is now a DSH
behaviour, not something this package can pin.

### `deleteSession` — permanent deletion, behind a confirmation dialog

DSH before 0.4.0 could archive a Session but never delete one: persistence had
no deletion API and the Workspace registry's `delete` only removed a
registration. DSH 0.4.0 added the native
`workspaceRegistry.deleteSession(sessionId)` (it stops and releases the Session
and its subagent/side descendants, deletes stored history, drops Workspace
membership/pin/archive and announces `workspace/session-deleted`). This feature
keeps its own opt-in confirmation card and route, uses that native method when
present, and keeps the older store-by-store chain as a fallback for hosts
without it. It stays **off by default**: the subject cannot be undone.

| Part | Surface |
|---|---|
| Client entry | `sidebar.workspaces.session.menu.item`, id `dsh-pocket-kit/delete-session`, order 400 (between Fork 300 and Copy ID 450) |
| Client dialog | `shell.overlay`, id `dsh-pocket-kit/delete-session-confirm` |
| Host route | `POST /dsh-pocket-kit/session-delete` `{ sessionId }` |

**Changing this switch needs a DSH restart.** The Host half of the plugin is
installed at boot, so flipping the switch without a restart leaves the page
unable to reach a fully wired delete route. The Settings row carries a
`restart: true` hint so this is stated in the UI as well.

The Host half is split by responsibility: `session-files.js` reproduces the
backend's path encoding and removes directories, `session-stores.js` owns the
Session store / projection cache / Workspace registry hops, and
`delete-session.js` is the route plus the deletion policy. The Client half
cannot be split — `dsh.client` serves one artifact and `require()` inside the
factory resolves only module-table entries, never a relative path — so its
regions are the unit of navigation.

**Why the legacy slot, not a context-menu action.** The structured
`ctx.contextMenus` form is data-only (`{ id, label, danger, run }`); it can run
a callback but cannot open a dialog of ours, and its `run` would have to delete
immediately. The legacy `sidebar.workspaces.session.menu.item` seat hands the
entry the row's `sessionId`, `displayTitle` and the menu's own dismiss setter,
so the item needs no DOM inspection (a shipped sibling plugin patches the menu
by matching row titles in the DOM) and clicking it never switches the
conversation. The row is styled from the same token the shell uses for its own
destructive rows, `--dsw-alias-state-error-primary`.

**Why a single, anchored card.** The click on the red row has already named
the exact Session; the card restates that name, says in words that nothing
survives, and its red Delete button is itself the confirmation. It is not a
centered host `Modal` but a `position: fixed` card placed beside the row's
rectangle (captured from the click event and carried on the shared request),
painted with the shell's own popup tokens (`--dsw-menu-surface-fill`,
`--dsw-shadow-lv3`) so it reads as the menu's sibling. Near the right edge it
flips to the row's other side; the viewport is clamped by the placement
function and, because the fixed height estimate can undershoot long failure
text, corrected once after mount. The card takes focus on mount and answers
Enter itself — deliberately not via focusing the host Button, whose ref
forwarding is not a documented contract — while Escape and any pointerdown
outside dismiss it (neither works while a delete is in flight). An earlier
build asked for a ticked acknowledgement plus a second yes/no, retired as
ceremony the user did not want; the danger is carried by the opt-in switch,
the red styling and the card's wording.

**The deletion chain on DSH 0.4.0+**: when the registry exposes
`deleteSession(sessionId)`, the route calls it first; it performs steps 1–3,
5, and announces the deletion. The plugin then drops the projection-cache
row (step 4). A refusal from the native method is returned as an error (404
for unknown Sessions, 500 otherwise) and never falls back to the destructive
sweep.

**Fallback chain on hosts without native deletion**, in the order the Host
runs it:

| Step | Why this order |
|---|---|
| 1. Cancel a running Agent, wait for it to converge (bounded, 5 s) | A live turn's closing batch would otherwise land after the files are gone |
| 2. Flush the live Session, then detach it from the Session store | Flushing first means the dispose-time drain has nothing left to write; detaching through the store's own teardown still emits `session/disposed` |
| 3. Remove the session **directory**, for every id spelling, and confirm it is gone | Deleting the whole directory also drops `session.lock`, and removing only the log would let the backend's append path re-create a headerless file. The remove-then-recheck loop (4 passes) outlasts a teardown that re-creates one |
| 4. Drop the projection-cache row | It is only a cache; a failure here is reported, never fatal |
| 5. Drop the Workspace accounting: membership, pin, archive | Last on purpose — `sessionIds` membership is what places a row under its project, so detaching before the files are gone is exactly how a half-deleted Session falls out of its group into "Ungrouped" |

A Session counts as "not found" (404) only when *none* of the three stores had
anything to remove, so a retry of an already-deleted Session is honest rather
than silent.

**Finding the files.** There is no deletion API to call, so the paths are
reproduced from the backend's own encoding
(`dsh-session-persistence-jsonl/src/format.ts`): `encodeSegment` (injective
`~XXXX` escaping, `.`/`..` spelled out) and the project directory
`--<slug>--`. The project slug is lossy, so `session-files.js` never *builds*
one from a cwd: it scans the root's project directories for the encoded id.
When the persistence backend is mounted, its `stat(id).location.path` is used
first, because that answer cannot disagree with the backend.

Session ids are refused unless they match `^[A-Za-z0-9._-]+$` — an allowlist,
not a blocklist, because the id is about to name a directory that gets deleted
recursively. Both id spellings (`<uuid>` and `session-<uuid>`) are cleaned,
because the log directory is keyed by the exact id while the cache and the
registry may carry either.

**What the user sees afterwards.** A deleted log is simply absent from the next
Host listing, but nothing pushes a removal for a Session that was not live, so
the page calls `ctx.sessions.refresh()`. When the deleted Session was the one
on screen the main view moves to a surviving Session, or to a blank one when
none survived — the shell keeps rendering the current selection even after its
row is gone.

**Known residue**: on the fallback path only, the registry's in-memory header
index and the SQLite search index keep the id until a restart or their next
reconcile, and `session_projcache/sessions/<id>.json` is orphaned but
identity-checked on read. On DSH 0.4.0+ the native registry path removes the
history, registry references and the deletion set's live holders through
supported internals; only the disposable projection cache row is dropped by
this feature.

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

The usual shape is a Host half and a Client half. A purely page-side feature is
the exception: `workspaceCounts` has no `lib/features/` module and no Host
register row at all; it only needs its Client `FEATURES` row, its dictionaries
and its `Config`/`SWITCH_KEYS` entries. Good practice there is a parity test —
`test/switches.mjs` checks that every tracked switch has a Settings row and
vice versa — so a switch cannot exist without somewhere to turn it off.

1. Add `lib/features/<id>.js` exporting `apply(ctx, enabled)` (skip this for a
   Client-only feature).
2. Add one row to `FEATURES` in `lib/features/index.js` (Host, skip for a
   Client-only feature) and one row to `FEATURES` in `lib/client.js` (Settings
   copy).
3. Add the boolean to `Config` in `lib/index.js` and, unless the page reads it
   from somewhere else, to `SWITCH_KEYS` in `lib/config-file.js`:

   ```js
   export const Config = z.object({
     inputRecovery: z.boolean().default(true).volatile(),
     yourFeature: z.boolean().default(true).volatile(),
   })
   ```

   A feature that must not run unless the user asks for it also sets
   `defaultOn: false` on its `FEATURES` row (Host) and `defaultOn: false` on its
   Settings row (Client); `deleteSession` is the one example. Add `always: true`
   as well when the feature's route should answer 404 rather than not exist
   while the switch is off. Mark the Settings row `restart: true` when the Host
   half is installed at boot (as `deleteSession` is), so the page shows the
   restart hint instead of implying live activation.


The Settings page picks the new switch up from the Config schema, so nothing in
the page needs editing.

## Install

The package is already linked into the `desktop` profile as
`link:/Users/chi/Code/dsh-pocket-kit`. Host-side changes need a DSH
restart; Client-side changes are served from the same bundle on reload.