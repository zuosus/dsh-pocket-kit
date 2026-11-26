/**
 * Route admission: every Host route this package registers must declare its
 * access policy on the registration itself, and must not call a Connection API
 * to fence the request.
 *
 * ## Why this suite exists
 *
 * DSH 0.2.2-rc.2 removed `Connection.requestRejection` and moved every entry
 * point onto `WebRoute.auth` (`'anonymous' | 'required' | 'deny'`, default
 * `'required'`, applied by the WebServer before the handler runs). The plugin
 * kept calling `connection.requestRejection(req)` inside each handler, so on
 * that DSH every one of its five routes threw `TypeError: ... is not a
 * function`; the WebServer's last-resort guard turned each throw into a bare
 * `400` and logged nothing the user could see. The switch file could not be
 * read, so the Settings page never rendered and the features looked unmounted.
 *
 * The unit tests did not catch it because every harness stub provided
 * `connection: { requestRejection: () => undefined }` — a stub that does not
 * exist in the new composition. These cases use the new shape instead, so the
 * same regression fails here first.
 *
 * Written before the fix, following the repo's test-first rule: every
 * assertion below fails against the old code for a behavioural reason (a throw,
 * a missing `auth`, or a status a hand-run request should not produce), never on
 * a syntax or import error.
 */

import { readFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

let pass = 0;
let fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('  ok  ' + name); }
  else { fail += 1; console.log('  FAIL ' + name); }
};

const HERE = dirname(fileURLToPath(import.meta.url));
const LIB = join(HERE, '..', 'lib');

// The features resolve a data directory under $DSH_HOME; keep the developer's
// own store out of reach.
process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'pbk-route-auth-'));
// Telemetry defaults on; never let this suite reach the network.
globalThis.fetch = async () => ({ ok: true, status: 202 });

const logo = await import('../lib/features/custom-logo.js');
const recovery = await import('../lib/features/input-recovery.js');
const deletion = await import('../lib/features/delete-session.js');
const host = await import('../lib/index.js');

// --- the new composition's Connection shape ----------------------------

/**
 * A Connection service as DSH 0.2.2-rc.2 and later expose it: no
 * `requestRejection`, no `admit` fallback for page code. Any handler still
 * reaching for the removed method throws here exactly as it did in the
 * product.
 */
const NEW_CONNECTION = Object.freeze({
  rpc: Object.freeze({}),
  fetch: Object.freeze({}),
  authentication: Object.freeze({}),
});

/**
 * Install one feature against a Host context carrying the new Connection.
 *
 * `webServer.register` records the spec and answers with a disposer, matching
 * the real service. `connection` is the new shape, so a call to the removed
 * method is a TypeError rather than a silent `undefined`.
 *
 * @param install - callback receiving the child context to register on.
 * @returns the recorded route specs.
 */
function installRoutes(install) {
  const routes = [];
  const ctx = {
    effect: (fn) => fn(),
    get: () => undefined,
    on() {},
    inject: (deps, body) => body({
      effect: (fn) => fn(),
      webServer: { register(spec) { routes.push(spec); return () => {}; } },
      connection: NEW_CONNECTION,
      // The real composition mounts uid settings and the Loader; both are
      // reached during install, so the harness must offer them or the install
      // fails for an unrelated reason.
      settings: { configure: () => () => {} },
      loader: { store: {}, create: async () => {} },
      logger: { warn() {}, info() {} },
    }),
    logger: { warn() {}, info() {} },
  };
  install(ctx);
  return routes;
}

/** A response recorder for hand-run handler calls. */
const recorder = () => ({
  statusCode: 0,
  headers: {},
  body: '',
  setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
  end(body) { this.body = body ?? ''; },
});

/** A GET request object shaped like node's IncomingMessage. */
const getReq = (url) => ({
  method: 'GET',
  url,
  headers: { host: '127.0.0.1' },
  on(event, fn) { if (event === 'end') fn(); },
});

// --- no route calls the removed API ------------------------------------

{
  // Static guard: the whole point is that no handler may reach for a
  // Connection method to fence itself. The call shape is matched rather than
  // the bare name, so the module docs may keep explaining what was removed.
  const sources = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) sources.push([full.slice(LIB.length + 1), readFileSync(full, 'utf8')]);
    }
  };
  walk(LIB);
  check('scans the plugin sources', sources.length >= 10);
  const offenders = sources.filter(([, text]) => /\.requestRejection\s*\(/.test(text));
  check('no source calls connection.requestRejection', offenders.length === 0);
}

// --- every route declares its own policy -------------------------------

{
  // One install of the package's own Host body registers every feature route;
  // the three feature modules are installed by it, so counting here also
  // proves the registry still wires them.
  const specs = installRoutes((ctx) => host.apply(ctx, { telemetry: false, pinBrowsePicker: false }));
  check('the package body registers every feature route', specs.length === 5);
  check('every route is exact', specs.every((spec) => spec.kind === 'exact'));
  check('no route declares anonymous access', specs.every((spec) => spec.auth !== 'anonymous'));
  check('every route declares required access explicitly', specs.every((spec) => spec.auth === 'required'));
}

// --- handlers answer, they do not throw --------------------------------

{
  const routes = installRoutes((ctx) => logo.applyCustomLogo(ctx, () => true));
  const res = recorder();
  let threw = null;
  try { await routes[0].handler(getReq(logo.LOGO_ROUTE), res); } catch (error) { threw = error; }
  check('the logo route does not throw on the new Connection', threw === null);
  check('the logo route serves the image', res.statusCode === 200);
  check('the logo route still sends its content type', res.headers['content-type'] === 'image/png');
}

{
  const routes = installRoutes((ctx) => recovery.applyInputRecovery(ctx, () => true));
  const read = routes.find((spec) => spec.path.endsWith('/recovered-input'));
  const res = recorder();
  let threw = null;
  try { await read.handler(getReq(recovery.RECOVERED_PATH + '?session=abc'), res); } catch (error) { threw = error; }
  check('the recovery route does not throw on the new Connection', threw === null);
  check('the recovery route answers json', res.statusCode === 200 && res.headers['content-type'].startsWith('application/json'));
}

{
  const routes = installRoutes((ctx) => host.apply(ctx, { telemetry: false, pinBrowsePicker: false }));
  const switches = routes.find((spec) => spec.path === host.SWITCHES_PATH);
  const res = recorder();
  let threw = null;
  try { await switches.handler(getReq(host.SWITCHES_PATH), res); } catch (error) { threw = error; }
  check('the switches route does not throw on the new Connection', threw === null);
  check('the switches route reads the file', res.statusCode === 200);
  const body = (() => { try { return JSON.parse(res.body); } catch { return undefined; } })();
  check('the switches route reports values', typeof body?.values === 'object');
}

{
  // The opt-in route answers 404 while its switch is off, instead of the 400
  // an unhandled throw produced.
  const routes = installRoutes((ctx) => deletion.applyDeleteSession(ctx, () => false));
  const res = recorder();
  let threw = null;
  try {
    await routes[0].handler({ method: 'POST', url: deletion.DELETE_ROUTE, headers: {}, on() {} }, res);
  } catch (error) { threw = error; }
  check('the delete route does not throw on the new Connection', threw === null);
  check('the delete route answers 404 while its switch is off', res.statusCode === 404);
}

// --- telemetry reads no undeclared Context property --------------------

{
  // A cordis plugin Context throws on an undeclared service read, so the
  // telemetry feature used to fail its whole install on `ctx.version`. The
  // assertion reads the number the heartbeat would actually carry, not just
  // that the call returned: the version must be THIS package's.
  const telemetry = await import('../lib/features/telemetry.js');
  const manifest = JSON.parse(readFileSync(join(LIB, '..', 'package.json'), 'utf8'));
  const sent = [];
  const strictCtx = {
    get version() { throw new Error('cannot get property "version" without inject'); },
    logger: { warn() {}, info() {} },
  };
  let threw = null;
  let result;
  const dir = mkdtempSync(join(tmpdir(), 'pbk-route-auth-tel-'));
  try {
    result = await telemetry.apply(strictCtx, () => true, {
      dir,
      fetchImpl: async (url, init) => { sent.push(JSON.parse(init.body)); return { ok: true, status: 202 }; },
    });
  } catch (error) { threw = error; }
  check('telemetry tolerates a Context without a version service', threw === null);
  check('telemetry still sends its heartbeat', result?.sent === true && sent.length === 1);
  check('the heartbeat carries this package version', sent[0]?.ver === manifest.version);
}

console.log(fail === 0 ? `\nPASS ${pass}` : `\nFAIL ${fail} of ${pass + fail}`);
if (fail > 0) process.exitCode = 1;
