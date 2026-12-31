/**
 * The opt-in `deleteSession` feature: one Host route that permanently removes
 * a Session — its on-disk log directory, its projection-cache row and its
 * Workspace accounting — with no undo.
 *
 * Written before the implementation, following the repo's test-first rule:
 * every assertion here fails against a build without the feature (no route, no
 * files removed), never on a syntax error.
 *
 * Every case runs against a temp `$DSH_HOME`; the developer's real sessions are
 * never read and never written.
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let pass = 0;
let fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('  ok  ' + name); }
  else { fail += 1; console.log('  FAIL ' + name); }
};

const HOME = mkdtempSync(join(tmpdir(), 'pbk-delete-'));
process.env.DSH_HOME = HOME;

const mod = await import('../lib/features/delete-session.js');
const files = await import('../lib/features/session-files.js');

const {
  applyDeleteSession, deleteSessionCore, DELETE_ROUTE, DeleteSessionError,
} = mod;
const { encodeSegment, idVariants, scanSessionDirs } = files;

// --- path helpers mirror the storage backend ----------------------------

check('the route is namespaced', DELETE_ROUTE === '/dsh-pocket-kit/session-delete');
check('encodeSegment keeps safe characters', encodeSegment('session-1a2b') === 'session-1a2b');
check('encodeSegment escapes a separator', encodeSegment('a/b') === 'a~002Fb');
check('encodeSegment escapes a tilde', encodeSegment('a~b') === 'a~007Eb');
check('encodeSegment refuses the empty segment', (() => {
  try { encodeSegment(''); return false; } catch { return true; }
})());
check('idVariants adds the session- spelling', idVariants('11111111-2222-3333-4444-555555555555').includes('session-11111111-2222-3333-4444-555555555555'));
check('idVariants strips the session- spelling', idVariants('session-11111111-2222-3333-4444-555555555555').includes('11111111-2222-3333-4444-555555555555'));
check('idVariants keeps an exotic id alone', JSON.stringify(idVariants('custom-id')) === '["custom-id"]');

// --- a fake on-disk layout ----------------------------------------------

const ROOT = join(HOME, 'sessions');
const PROJECT = join(ROOT, '--tmp-proj--');

/** Create one stored session directory with a log and a lock file. */
function seedSession(id) {
  const dir = join(PROJECT, encodeSegment(id));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'session.v4.jsonl.zstd'), 'log', 'utf8');
  writeFileSync(join(dir, 'session.lock'), '', 'utf8');
  return dir;
}

const SID = 'session-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const dir1 = seedSession(SID);
check('the seeded session directory exists', existsSync(dir1));
check('scanSessionDirs finds it by encoded id', scanSessionDirs(SID, ROOT).includes(dir1));

// --- Host harness -------------------------------------------------------

function harness(options = {}) {
  const routes = [];
  const calls = { flushed: [], cancelled: [], detached: [], workspace: [], cache: [], nativeDelete: [] };
  const projectionRows = new Map(options.projectionRows ?? [[SID, { rows: {} }]]);
  const workspaces = options.workspaces ?? [{
    id: 'ws-1',
    sessionIds: [SID],
    detachSession: async (id) => { calls.workspace.push(['detach', id]); },
  }];
  const registry = {
    list: () => workspaces,
    pinnedSessionIds: options.pinned ?? [SID],
    archivedSessionIds: options.archived ?? [SID],
    unpinSession: async (id) => { calls.workspace.push(['unpin', id]); },
    unarchiveSession: async (id) => { calls.workspace.push(['unarchive', id]); },
    ...(options.nativeDelete === undefined ? {} : {
      deleteSession: async (id) => {
        calls.nativeDelete.push(id);
        if (options.nativeDelete instanceof Error) throw options.nativeDelete;
        return options.nativeDelete;
      },
    }),
  };
  const table = {
    get: (key) => projectionRows.get(key),
    delete: async (key) => { calls.cache.push(key); projectionRows.delete(key); },
  };
  const services = {
    storageDomain: { get: (name) => (name === 'session_projcache' ? { table: () => table } : undefined) },
    workspaceRegistry: registry,
    ...(options.live === undefined ? {} : {
      sessions: {
        get: (id) => (id === options.liveId ? options.live : undefined),
        flush: async () => { calls.flushed.push(options.liveId); },
        store: options.store ?? { get: () => undefined },
        detachEntered: (entry) => { calls.detached.push(entry); },
      },
      agents: {
        get: (id) => (id === options.liveId ? { cancel: (cause) => calls.cancelled.push(cause) } : undefined),
      },
    }),
    sessionPersistence: options.persistence,
  };
  const ctx = {
    effect: (fn) => fn(),
    get: (name) => services[name],
    inject: (deps, body) => body({
      effect: (fn) => fn(),
      webServer: { register(spec) { routes.push(spec); return () => {}; } },
    }),
    logger: { warn() {} },
  };
  return { ctx, routes, calls, projectionRows };
}

const jsonReq = (payload) => {
  const body = JSON.stringify(payload);
  return {
    method: 'POST', url: DELETE_ROUTE, headers: {},
    on(event, fn) {
      if (event === 'data') fn(Buffer.from(body));
      if (event === 'end') fn();
    },
  };
};
const res = () => ({ statusCode: 0, headers: {}, body: '', setHeader(n, v) { this.headers[n.toLowerCase()] = v; }, end(b) { this.body = b ?? ''; } });
const call = async (route, req, resObj = res()) => { await route.handler(req, resObj); return resObj; };

// --- registration -------------------------------------------------------

{
  const { ctx, routes } = harness();
  applyDeleteSession(ctx, () => false);
  check('registers exactly one route', routes.length === 1);
  check('route is exact and at the delete path', routes[0]?.kind === 'exact' && routes[0]?.path === DELETE_ROUTE);
}

// --- the switch gates the route ----------------------------------------

{
  const { ctx, routes } = harness();
  applyDeleteSession(ctx, () => false);
  const answer = await call(routes[0], jsonReq({ sessionId: SID }));
  check('switch off answers 404', answer.statusCode === 404);
  check('switch off deletes nothing', existsSync(dir1));
}

// --- method and body guards --------------------------------------------

{
  const { ctx, routes } = harness();
  applyDeleteSession(ctx, () => true);
  const get = await call(routes[0], { method: 'GET', url: DELETE_ROUTE, headers: {} });
  check('a non-POST answers 405', get.statusCode === 405);
  check('405 advertises POST', get.headers.allow === 'POST');
  const bad = await call(routes[0], {
    method: 'POST', headers: {},
    on(event, fn) { if (event === 'data') fn(Buffer.from('{nope')); if (event === 'end') fn(); },
  });
  check('a malformed body answers 400', bad.statusCode === 400);
  const missing = await call(routes[0], jsonReq({}));
  check('a missing session id answers 400', missing.statusCode === 400);
  check('a traversal-shaped id answers 400', (await call(routes[0], jsonReq({ sessionId: '../../etc/passwd' }))).statusCode === 400);
  check('the guards left the session alone', existsSync(dir1));
}

// --- fencing ------------------------------------------------------------

{
  // Admission is the WebServer's decision since DSH 0.2.2-rc.2: it refuses a
  // cross-origin or credential-less request before this handler runs, so the
  // route states the policy on the registration and the handler never fences
  // itself. A handler-side fence would throw on that DSH.
  const { ctx, routes } = harness();
  applyDeleteSession(ctx, () => true);
  check('the route declares required access', routes[0]?.auth === 'required');
  check('the route registers no auth callback of its own', typeof routes[0]?.auth === 'string');
}

// --- the happy path: files, cache, workspace ---------------------------

{
  const { ctx, routes, calls, projectionRows } = harness();
  applyDeleteSession(ctx, () => true);
  const answer = await call(routes[0], jsonReq({ sessionId: SID }));
  const body = JSON.parse(answer.body);
  check('delete answers 200', answer.statusCode === 200);
  check('delete reports ok', body.ok === true);
  check('the log directory is gone', existsSync(dir1) === false);
  check('the project directory survives', existsSync(PROJECT));
  check('the projection row is dropped', projectionRows.has(SID) === false && calls.cache.includes(SID));
  check('the workspace accounting is detached', calls.workspace.some(([op, id]) => op === 'detach' && id === SID));
  check('the pin is dropped', calls.workspace.some(([op]) => op === 'unpin'));
  check('the archive entry is dropped', calls.workspace.some(([op]) => op === 'unarchive'));
  check('the answer names what was removed', body.files >= 1 && body.projections === true && body.workspace === true);
}

// --- both id spellings are cleaned -------------------------------------

{
  const raw = '11111111-2222-3333-4444-555555555555';
  const prefixed = 'session-' + raw;
  seedSession(raw);
  const { ctx, routes, calls } = harness({
    projectionRows: [[raw, { rows: {} }], [prefixed, { rows: {} }]],
    workspaces: [{ id: 'ws-1', sessionIds: [raw], detachSession: async (id) => { calls.workspace.push(['detach', id]); } }],
  });
  applyDeleteSession(ctx, () => true);
  const answer = await call(routes[0], jsonReq({ sessionId: prefixed }));
  check('a prefixed id deletes the raw-spelled directory too', answer.statusCode === 200
    && existsSync(join(PROJECT, encodeSegment(raw))) === false);
  check('both cache spellings are dropped', calls.cache.includes(raw) && calls.cache.includes(prefixed));
}

// --- a live session is quiesced before its files go ---------------------

{
  const liveDir = seedSession('session-live-1');
  const live = { id: 'session-live-1', append() {} };
  const entry = { id: 'session-live-1' };
  const { ctx, routes, calls } = harness({
    live,
    liveId: 'session-live-1',
    store: { get: (id) => (id === 'session-live-1' ? entry : undefined) },
  });
  applyDeleteSession(ctx, () => true);
  const answer = await call(routes[0], jsonReq({ sessionId: 'session-live-1' }));
  check('a live session is deleted', answer.statusCode === 200 && existsSync(liveDir) === false);
  check('the live session is flushed first', calls.flushed.includes('session-live-1'));
  check('the running agent is cancelled first', calls.cancelled.length === 1);
  check('the live session is detached from the store', calls.detached.includes(entry));
}

// --- a writer that re-creates the directory is outlasted ----------------

{
  const racing = seedSession('session-racing');
  let recreations = 0;
  const live = { id: 'session-racing' };
  const { ctx, routes } = harness({ live, liveId: 'session-racing', store: { get: () => undefined } });
  // Simulate the persistence layer's dispose-time drain re-creating the dir.
  const original = ctx.get;
  ctx.get = (name) => {
    if (name === 'sessions' && recreations < 2) {
      recreations += 1;
      mkdirSync(racing, { recursive: true });
      writeFileSync(join(racing, 'session.v4.jsonl.zstd'), 'late', 'utf8');
    }
    return original(name);
  };
  applyDeleteSession(ctx, () => true);
  const answer = await call(routes[0], jsonReq({ sessionId: 'session-racing' }));
  check('the retry loop outlasts a re-creating writer', answer.statusCode === 200 && existsSync(racing) === false);
}

// --- an unknown session is reported, not silently accepted --------------

{
  const { ctx, routes } = harness({
    projectionRows: [],
    workspaces: [],
    pinned: [],
    archived: [],
  });
  applyDeleteSession(ctx, () => true);
  const answer = await call(routes[0], jsonReq({ sessionId: 'session-never-existed' }));
  check('an unknown session answers 404', answer.statusCode === 404);
  check('the 404 carries an error message', JSON.parse(answer.body).error.includes('not found'));
}

// --- a native registry deletion is preferred on DSH 0.4.0+ -------------

{
  const { ctx, routes, calls, projectionRows } = harness({ nativeDelete: [SID] });
  applyDeleteSession(ctx, () => true);
  const answer = await call(routes[0], jsonReq({ sessionId: SID }));
  const body = JSON.parse(answer.body);
  check('native deletion answers 200', answer.statusCode === 200 && body.ok === true);
  check('native deletion is called with the session id', calls.nativeDelete.includes(SID));
  check('native deletion reports its ids', body.native === true && body.sessionIds?.[0] === SID);
  check('native path still drops projection rows', projectionRows.has(SID) === false && calls.cache.includes(SID));
  check('native path does not fall back to manual workspace detach', calls.workspace.length === 0);
}

// --- a native deletion failure is surfaced, not retried destructively ----

{
  const failedId = 'session-native-fails';
  const failedDir = seedSession(failedId);
  const { ctx, routes, calls } = harness({
    nativeDelete: new Error('write lock held'),
    projectionRows: [[failedId, { rows: {} }]],
  });
  applyDeleteSession(ctx, () => true);
  const answer = await call(routes[0], jsonReq({ sessionId: failedId }));
  check('a native failure answers 500', answer.statusCode === 500);
  check('a native failure keeps the files', existsSync(failedDir));
  check('a native failure does not attempt manual workspace cleanup', calls.workspace.length === 0);
}

// --- the core refuses an unsafe id before touching the disk ------------

{
  const { ctx } = harness();
  let threw;
  try { await deleteSessionCore(ctx, '../escape'); } catch (error) { threw = error; }
  check('the core rejects a traversal id', threw instanceof DeleteSessionError && threw.status === 400);
}

// --- the persistence location wins over scanning -----------------------

{
  const elsewhere = mkdtempSync(join(tmpdir(), 'pbk-elsewhere-'));
  const dir = join(elsewhere, 'project', encodeSegment(SID));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'session.v4.jsonl.zstd'), 'log', 'utf8');
  const { ctx, routes } = harness({
    persistence: { stat: async () => ({ location: { kind: 'jsonl', path: join(dir, 'session.v4.jsonl.zstd') } }) },
  });
  applyDeleteSession(ctx, () => true);
  const answer = await call(routes[0], jsonReq({ sessionId: SID }));
  check('the reported location is deleted', answer.statusCode === 200 && existsSync(dir) === false);
  rmSync(elsewhere, { recursive: true, force: true });
}

// Only the temp home this suite created is removed.
check('the sessions root is untouched outside the deleted session', readdirSync(ROOT).length === 1);
rmSync(HOME, { recursive: true, force: true });

console.log('');
console.log(fail === 0 ? 'PASS ' + pass : 'FAILED ' + fail + ' of ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);
