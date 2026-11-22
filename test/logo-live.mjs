import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Regression: the corner logo must be toggleable live. Its Host route checks
// the switch per request, so it must be installed even when the switch is OFF
// at boot -- otherwise switching ON in Settings renders an <img> whose 404
// falls straight back to the native mark, and the feature looks broken until
// DSH is restarted. Run against a temp DSH home so the real switch file is
// never touched.
const HOME = mkdtempSync(join(tmpdir(), 'pbk-logo-live-'));
process.env.DSH_HOME = HOME;
// Telemetry defaults ON; keep this suite offline and deterministic.
globalThis.fetch = async () => ({ ok: true, status: 202 });

const { Config, apply } = await import('../lib/index.js');
const { writeSwitchFile, resolveConfigFile } = await import('../lib/config-file.js');
const { BUNDLED_LOGO } = await import('../lib/features/custom-logo.js');

let pass = 0;
let fail = 0;
const check = (n, ok) => {
  if (ok) { pass += 1; console.log('  ok  ' + n); }
  else { fail += 1; console.log('  FAIL ' + n); }
};

// Boot with the logo switch OFF -- exactly the reported situation.
writeSwitchFile({ customLogo: false }, resolveConfigFile());

const routes = [];
const ctx = {
  effect(fn) { return fn(); },
  fiber: {},
  inject(deps, body) {
    if (deps.includes('settings')) {
      body({ effect(fn) { fn(); }, settings: { configure: () => () => {} } });
      return;
    }
    body({
      effect(fn) { fn(); },
      webServer: { register(spec) { routes.push(spec); return () => {}; } },
      connection: { requestRejection: () => undefined },
    });
  },
  on() {},
  logger: { warn() {} },
};
apply(ctx, Config({}));

const logoRoute = routes.find((r) => r.path === '/dsh-pocket-kit/logo');
const switchesRoute = routes.find((r) => r.path === '/dsh-pocket-kit/switches');
check('logo route is installed even when the switch is off at boot', logoRoute !== undefined);
check('switches route is installed', switchesRoute !== undefined);

const res = () => ({ statusCode: 0, headers: {}, setHeader(name, value) { this.headers[name.toLowerCase()] = value; }, end(body) { this.body = body ?? ''; } });
const getLogo = async () => {
  const r = res();
  await logoRoute.handler({ method: 'GET', url: '/dsh-pocket-kit/logo', headers: {} }, r);
  return r;
};

if (logoRoute !== undefined) {
  check('while off, the logo route answers 404', (await getLogo()).statusCode === 404);
}

// Flip the switch ON through the same route the Settings page uses. The image
// must then be served on the very next request, with no restart.
const jsonReq = (payload) => {
  const body = JSON.stringify(payload);
  return { method: 'POST', url: '/dsh-pocket-kit/switches', headers: {},
    on(event, fn) { if (event === 'data') fn(Buffer.from(body)); if (event === 'end') fn(); } };
};
const written = res();
await switchesRoute.handler(jsonReq({ customLogo: true }), written);
check('flipping the switch on is accepted', written.statusCode === 200
  && JSON.parse(written.body).values.customLogo === true);

if (logoRoute !== undefined) {
  const served = await getLogo();
  check('after the flip, the logo route answers 200 without a restart', served.statusCode === 200);
  const bundled = readFileSync(BUNDLED_LOGO);
  check('after the flip, the route serves the bundled artwork', Buffer.compare(Buffer.from(served.body), bundled) === 0);
}

rmSync(HOME, { recursive: true, force: true });

console.log('');
console.log(fail === 0 ? 'PASS ' + pass : 'FAILED ' + fail + ' of ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);
