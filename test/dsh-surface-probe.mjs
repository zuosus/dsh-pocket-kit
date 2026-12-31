/**
 * Probe the RUNNING DSH installation for the surfaces this plugin uses.
 *
 * Reads happen inside `app.asar`, which only the Electron runtime can traverse
 * (a Node from PATH cannot), so the compatibility test spawns this file through
 * `DSH_NODE_EXECUTABLE` with `ELECTRON_RUN_AS_NODE=1`. It prints one JSON
 * object: `{ checks: [{ name, ok }], version }`.
 *
 * Every check names the package that owns the surface, so a failure says which
 * package moved instead of only that something did.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const INSTALL = process.env.DSH_INSTALL_DIR;
const checks = [];
const check = (name, ok) => checks.push({ name, ok });

if (INSTALL === undefined || !existsSync(INSTALL)) {
  console.log(JSON.stringify({ unavailable: true }));
  process.exit(0);
}

const MODULES = join(dirname(dirname(INSTALL)), '@deepseek-ai');
const pkgDir = (name) => join(MODULES, name);
const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
const src = (name, file) => read(join(pkgDir(name), file));

/** Whether any source file of `name` under `sub` contains any of `needles`. */
const anySource = (name, sub, needles) => {
  const list = Array.isArray(needles) ? needles : [needles];
  const base = join(pkgDir(name), sub);
  if (!existsSync(base)) return false;
  const walk = (dir, depth) => {
    if (depth > 6) return false;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) { if (walk(path, depth + 1)) return true; }
      else if (/\.(ts|tsx|js)$/.test(entry.name)) {
        const text = readFileSync(path, 'utf8');
        if (list.some((needle) => text.includes(needle))) return true;
      }
    }
    return false;
  };
  return walk(base, 0);
};

const version = (() => {
  try { return JSON.parse(src('dsh', 'package.json')).version ?? ''; } catch { return ''; }
})();
check('the installation reports 0.4.0-rc.2', version === '0.4.0-rc.2');

// --- Host services the features read through `ctx.get` -------------------
// A service is provided either by `super(ctx, 'key')` in a Service subclass or
// by `ctx.provide('key', ...)`; both spellings are the same contract.
const providesService = (pkgName, key) => anySource(pkgName, 'src', [
  "super(ctx, '" + key + "')",
  'super(ctx, "' + key + '"',
  "provide('" + key + "'",
  'provide("' + key + '"',
]);

for (const [service, pkgName] of [
  ['agents', 'dsh-agent'],
  ['sessions', 'dsh-session-store'],
  ['sessionPersistence', 'dsh-session-persistence'],
  ['workspaceRegistry', 'dsh-workspace'],
  ['storageDomain', 'dsh-storage-domain'],
  ['webServer', 'dsh-host-webserver'],
]) {
  check('Host service "' + service + '" is still provided by ' + pkgName, providesService(pkgName, service));
}

// The methods the delete feature calls on those services, checked where they
// are declared rather than by name only: a renamed method is the break that
// matters, and a service that merely exists is not enough.
const sessionStore = src('dsh-session-store', 'src/index.ts');
for (const method of ['get(id: SessionId)', 'list()', 'flush(session', 'enter(session']) {
  check('sessions still declares ' + method, sessionStore.includes(method));
}
const persistence = src('dsh-session-persistence', 'src/index.ts');
for (const method of ['stat(id: SessionId', 'list(options']) {
  check('sessionPersistence still declares ' + method, persistence.includes(method));
}
check('the Workspace entity still declares detachSession',
  src('dsh-workspace', 'src/entity.ts').includes('detachSession'));
check('workspaceRegistry declares the native deleteSession(sessionId) method (DSH 0.4.0+)',
  /deleteSession\s*\(\s*sessionId/.test(src('dsh-workspace', 'src/index.ts')));
check('workspace/session-stop carries a sessionIds list (0.4.0-alpha.2)',
  src('dsh-workspace', 'src/index.ts').includes('{ sessionIds }') && src('dsh-workspace', 'src/index.ts').includes('workspace/session-stop'));

// --- Session events the recovery feature folds --------------------------
const known = src('dsh-session', 'src/known-event-types.ts');
for (const event of ['agent/inbox/spliced', 'user/message', 'turn/end']) {
  check('Session event "' + event + '" is still in the vocabulary', known.includes("'" + event + "'"));
}
check('session/event is still the post-commit feed',
  src('dsh-session-store', 'src/index.ts').includes('session/event'));

// --- Client services ----------------------------------------------------
for (const [service, pkgName] of [
  // Associated service keys use `:` since 0.4.0-alpha.1 (cordis-associate-colon).
  ['uiSession:sessionStatus', 'dsh-client-ui-session-status'],
  ['configForms', 'dsh-client-ui-settings'],
  ['uiWorkspace', 'dsh-client-ui-workspace'],
  // The slot service is provided by ui-renderer, which ui-slots re-exports.
  ['slots', 'dsh-client-ui-renderer'],
  ['locale', 'dsh-client-locale'],
]) {
  check('Client service "' + service + '" is still provided by ' + pkgName,
    providesService(pkgName, service));
}

// --- Client slots this package occupies ---------------------------------
// Each slot is declared by the package that owns the surface, which is not
// always the package whose name matches: the hero mark and the composer dock
// belong to ui-conversation, the sidebar mark to ui-sidebar.
for (const [slot, pkgName] of [
  ['settings.general.item', 'dsh-client-ui-settings-general'],
  ['conversation.input.dock', 'dsh-client-ui-conversation'],
  ['conversation.hero.brand.mark', 'dsh-client-ui-conversation'],
  ['sidebar.brand.mark', 'dsh-client-ui-sidebar'],
  ['sidebar.workspaces.session.menu.item', 'dsh-client-ui-workspace'],
  // The frame-wide overlay belongs to the layout shell, not to the slot runtime.
  ['shell.overlay', 'dsh-client-ui-layout'],
]) {
  check('Client slot "' + slot + '" is still declared by ' + pkgName,
    anySource(pkgName, 'src', slot));
}

// --- The Workspace header row the count feature decorates ---------------
const rows = src('dsh-client-ui-workspace', 'src/client/rows/Rows.tsx');
check('Workspace rows still carry data-row-key="workspace:<key>"',
  rows.includes('data-row-key={`workspace:${group.key}`}'));
check('Workspace rows still have a title cell and an actions cell',
  rows.includes('css.projectText') && rows.includes('css.rowActions'));
// The compiled class is `<hash>_<local>` since 0.2.2-rc.2, so a whole-token
// match on `projectText` would never hit. The client matches the local suffix.
check('the compiled CSS-Module class keeps the local name as its suffix',
  read(join(pkgDir('dsh-client-ui-workspace'), 'lib/client.js')).includes('_projectText'));

// --- The directory picker stays adaptive --------------------------------
const webApp = src('dsh-web-app', 'cordis.patch.yml');
check('the shipped web bundle still composes the adaptive picker',
  webApp.includes('dsh-host-directory-picker-auto'));
check('the shipped web bundle still mounts both picker surfaces as static rows',
  webApp.includes('dsh-client-ui-directory-picker-browse')
  && webApp.includes('dsh-client-ui-directory-picker-native'));

console.log(JSON.stringify({ checks, version }));
