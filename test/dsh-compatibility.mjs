/**
 * Compatibility contract with the RUNNING DSH release.
 *
 * This suite is the regression net for the 0.4.0-rc.2 upgrade. LES-007 records
 * why a plugin's ordinary harness cannot do this job: every stub there asserts
 * "the old API exists", so a release that removes it keeps the suite green
 * while the plugin fails to mount. This file therefore checks the opposite
 * direction — that the declarations and surfaces the plugin uses still exist in
 * the installed release — and it reads them from the installation itself.
 *
 * Two halves:
 *
 *   1. static: the plugin's own manifest and patch name only surfaces the
 *      running release still ships;
 *   2. installed: `test/dsh-surface-probe.mjs` reads the 0.4.0-rc.2 packages.
 *      It runs under `DSH_NODE_EXECUTABLE` with `ELECTRON_RUN_AS_NODE=1`,
 *      because the installation lives inside `app.asar` and a Node from PATH
 *      cannot traverse that archive.
 *
 * A missing installation is reported as a skip, never as a pass.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

let pass = 0;
let fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('  ok  ' + name); }
  else { fail += 1; console.log('  FAIL ' + name); }
};

const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const patch = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8');
const clientSource = readFileSync(join(ROOT, 'lib/client.js'), 'utf8');
const hostSource = readFileSync(join(ROOT, 'lib/index.js'), 'utf8');
const featureSource = readFileSync(join(ROOT, 'lib/features/index.js'), 'utf8');
const configSource = readFileSync(join(ROOT, 'lib/config-file.js'), 'utf8');

// --- 1. declarations against the running release -------------------------

check('engines.dsh admits the running DSH 0.4.0-rc.2', manifest.engines?.dsh === '^0.4.0-rc.2');

// The adaptive picker owns the composition since 0.2.3-alpha.3; a leftover
// override is a duplicate-service boot failure, not a preference.
check('no directory-picker override is left in the patch',
  !/^\s*-?\s*id:\s*directory-picker\s*$/m.test(patch)
  && !patch.includes('dsh-host-directory-picker-browse')
  && !patch.includes('dsh-client-ui-directory-picker-browse'));
check("the patch still inserts this package's own row",
  /id:\s*dsh-pocket-kit\s*$/m.test(patch));

// The pin mechanism was the only reason to name those packages, and the only
// way to reach them is a boot-time Loader mount the adaptive row forbids.
check('the pinBrowsePicker feature is gone from the registry',
  featureSource.includes('pinBrowsePicker') === false);
check('the pin switch is gone from the switch store',
  configSource.includes('pinBrowsePicker') === false);
check('the pin module is not shipped any more',
  existsSync(join(ROOT, 'lib/features/pin-browse-picker.js')) === false);
check('no Host code mounts picker rows',
  !/directory-picker|directoryPicker/.test(hostSource));

// ui-session-status is a separate package since 0.2.2-rc.2: a Client bundle
// that reads the status table without it fails at runtime, not at load.
check('the client manifest injects ui-session-status',
  manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-session-status') === true);
check('the client plugin names uiSession:sessionStatus in its inject list (colon since 0.4.0-alpha.1)',
  /"uiSession:sessionStatus"/.test(clientSource));
check('the client plugin no longer injects the dot-associated uiSession.sessionStatus key',
  /"uiSession\.sessionStatus"/.test(clientSource) === false);

// The Workspace count decorates a CSS-Module row. A whole-token class match
// stopped working when the compiled format changed; the matcher must handle
// both `<hash>_<local>` and `_<local>_<hash>`.
check('the count anchors on a CSS-Module segment, not a whole class token',
  /token\.split\('_'\)\.includes\(name\)/.test(clientSource));

// React 19 removed these; any of them in the bundle is a runtime failure.
for (const removed of ['ReactDOM.render', 'findDOMNode', 'unmountComponentAtNode', 'react-dom/test-utils']) {
  check('the Client bundle does not use removed React 19 API "' + removed + '"',
    clientSource.includes(removed) === false);
}

// --- 2. the installed release ------------------------------------------

const NODE = process.env.DSH_NODE_EXECUTABLE;
const INSTALL = process.env.DSH_INSTALL_DIR;
if (NODE === undefined || INSTALL === undefined || !existsSync(NODE)) {
  console.log('  SKIP installed-package checks: DSH_NODE_EXECUTABLE / DSH_INSTALL_DIR are not set');
} else {
  let probe;
  try {
    const stdout = execFileSync(NODE, [join(HERE, 'dsh-surface-probe.mjs')], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    probe = JSON.parse(stdout.trim().split('\n').pop());
  } catch (error) {
    check('the surface probe runs against the installation', false);
    console.log('    ' + String(error?.message ?? error).split('\n')[0]);
  }
  if (probe?.unavailable === true) {
    console.log('  SKIP installed-package checks: the probe could not read the installation');
  } else if (probe?.checks !== undefined) {
    check('the probe reports the running release version', probe.version === '0.4.0-rc.2');
    for (const entry of probe.checks) check(entry.name, entry.ok === true);
  }
}

console.log('');
console.log(fail === 0 ? 'PASS ' + pass : 'FAILED ' + fail + ' of ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);
