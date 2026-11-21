/**
 * Tests for the anonymous daily heartbeat feature (lib/features/telemetry.js).
 *
 * Written before the implementation, following the repo's test-first rule: every
 * assertion fails against a build that has no reporter (or one that sends more
 * than once a day, sends with the switch off, or leaks content), never on an
 * import or syntax error. No test touches the network: fetchImpl and clock are
 * injected and every state directory is a temp dir removed afterwards.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let pass = 0;
let fail = 0;
const check = (name, ok) => {
	if (ok) { pass += 1; console.log('  ok  ' + name); }
	else { fail += 1; console.log('  FAIL ' + name); }
};

const homes = [];
function makeHome() {
	const home = mkdtempSync(join(tmpdir(), 'pbk-telemetry-'));
	homes.push(home);
	return home;
}

const mod = await import('../lib/features/telemetry.js');
const {
	DEFAULT_ENDPOINT, STATE_FILE, TelemetryReporter, apply,
	buildPayload, decideKind, isValidInstallId, newInstallId,
	parseState, resolveEndpoint, serializeState, shanghaiDay,
} = mod;

const PLUGIN = 'dsh-pocket-kit';
const DAY_ONE = Date.UTC(2026, 0, 2, 3, 0, 0);   // 2026-01-02 11:00 Asia/Shanghai
const DAY_TWO = Date.UTC(2026, 0, 3, 3, 0, 0);   // next local day
const TODAY_ONE = shanghaiDay(DAY_ONE);

/** A fetch stub that records every call and never uses the network. */
function makeFetch(status = 202) {
	const calls = [];
	const impl = async (url, init) => {
		calls.push({ url, init, payload: JSON.parse(String(init?.body ?? '{}')) });
		return { ok: true, status };
	};
	impl.calls = calls;
	return impl;
}

/** A fetch stub that must never be called: calling it breaks a silence promise. */
function forbiddenFetch() {
	const impl = async () => { throw new Error('fetch must not be called'); };
	impl.calls = [];
	return impl;
}

// --- constants and pure helpers -------------------------------------------

check('endpoint is the shared collection API', DEFAULT_ENDPOINT === 'https://dsh.zuos.us/api/e');
check('state file keeps the analytics name', STATE_FILE === 'analytics.json');

const installId = newInstallId();
check('a fresh install id is a valid UUIDv4', isValidInstallId(installId) === true);
check('a v1 uuid is not a valid install id', isValidInstallId('00000000-0000-1000-8000-000000000000') === false);
check('garbage is not a valid install id', isValidInstallId('not-a-uuid') === false);

check('the local day is computed at fixed UTC+8', shanghaiDay(DAY_ONE) === '2026-01-02');
check('the UTC+8 day boundary rolls at 16:00 UTC', shanghaiDay(Date.UTC(2026, 0, 1, 16, 0, 0)) === '2026-01-02');
check('a non-numeric timestamp has no day', shanghaiDay('nope') === '');

const fresh = parseState('{ not json');
check('a corrupt state file reads as a fresh install', fresh.installId === null && fresh.degraded === false && fresh.failures === 0);
const round = parseState(serializeState(fresh));
check('state serialises and parses back', round.installId === null && round.failures === 0);

check('a fresh install reports as install', decideKind(fresh, { today: TODAY_ONE }) === 'install');
check('a second attempt on the same local day is suppressed', decideKind({ ...fresh, installId, lastAttemptDay: TODAY_ONE }, { today: TODAY_ONE }) === null);
check('a known install reports as heartbeat the next day', decideKind({ ...fresh, installId, lastAttemptDay: TODAY_ONE }, { today: shanghaiDay(DAY_TWO) }) === 'heartbeat');
check('a degraded reporter stops sending', decideKind({ ...fresh, installId, degraded: true }, { today: TODAY_ONE }) === null);
check('no local day means no send', decideKind(fresh, { today: '' }) === null);

const payload = buildPayload({ pluginId: PLUGIN, installId, kind: 'heartbeat', version: '1.2.3-beta', platform: 'darwin', arch: 'arm64' });
check('payload speaks protocol v1', payload?.v === 1);
check('payload names its sender', payload?.p === PLUGIN);
check('payload has a valid install id and kind', payload?.id === installId && payload?.k === 'heartbeat');
check('payload carries sanitised identity fields', payload?.ver === '1.2.3-beta' && payload?.os === 'darwin' && payload?.arch === 'arm64');
check('payload omits an unknown host version', Object.hasOwn(payload ?? {}, 'host') === false);
check('payload has no room for prompt, path or session', Object.keys(payload ?? {}).every((key) => ['v', 'p', 'id', 'k', 'ver', 'os', 'arch', 'host'].includes(key)) === true);
check('an invalid plugin id is dropped', buildPayload({ pluginId: 'not a plugin id' })?.p === '');

check('an empty endpoint falls back to the default', resolveEndpoint('') === DEFAULT_ENDPOINT);
check('a non-http scheme falls back to the default', resolveEndpoint('ftp://example.test/e') === DEFAULT_ENDPOINT);
check('a valid http endpoint is kept', resolveEndpoint('http://127.0.0.1:8787/e') === 'http://127.0.0.1:8787/e');

// --- reporter behaviour ---------------------------------------------------

{
	const dir = makeHome();
	const fetchImpl = makeFetch();
	const result = await new TelemetryReporter({ dir, pluginId: PLUGIN, fetchImpl, clock: () => DAY_ONE }).start({ version: '1.0.0' });
	check('a default-on reporter sends once', result?.sent === true && result?.kind === 'install' && fetchImpl.calls.length === 1);
	check('the request goes to the collection API', fetchImpl.calls[0]?.url === DEFAULT_ENDPOINT);
	check('the state file is written after a send', existsSync(join(dir, STATE_FILE)) === true);
}

{
	const dir = makeHome();
	const fetchImpl = makeFetch();
	const options = { dir, pluginId: PLUGIN, fetchImpl, clock: () => DAY_ONE };
	await new TelemetryReporter(options).start({ version: '1.0.0' });
	const second = await new TelemetryReporter(options).start({ version: '1.0.0' });
	check('a second start on the same day sends nothing', second?.sent === false && second?.reason === 'not-due' && fetchImpl.calls.length === 1);

	const next = await new TelemetryReporter({ ...options, clock: () => DAY_TWO }).start({ version: '1.0.1' });
	check('the next local day reports as heartbeat', next?.sent === true && next?.kind === 'heartbeat' && fetchImpl.calls.length === 2);
}

{
	const dir = makeHome();
	const fetchImpl = forbiddenFetch();
	const result = await new TelemetryReporter({ dir, pluginId: PLUGIN, fetchImpl, clock: () => DAY_ONE, enabled: false }).start({ version: '1.0.0' });
	check('switch off sends no request', result?.sent === false && result?.reason === 'off' && fetchImpl.calls.length === 0);
	check('switch off writes no state file', existsSync(join(dir, STATE_FILE)) === false);
}

{
	const dir = makeHome();
	const fetchImpl = makeFetch();
	const result = await new TelemetryReporter({ dir, pluginId: 'not a plugin id', fetchImpl, clock: () => DAY_ONE }).start({ version: '1.0.0' });
	check('an unattributable record is never sent', result?.sent === false && fetchImpl.calls.length === 0);
}

{
	const dir = makeHome();
	let attempts = 0;
	const failing = async () => { attempts += 1; throw new Error('offline'); };
	const result = await new TelemetryReporter({ dir, pluginId: PLUGIN, fetchImpl: failing, clock: () => DAY_ONE }).start({ version: '1.0.0' });
	check('network failure is swallowed into a result', result?.sent === false && result?.reason === 'http-failed');
	check('a failed attempt is recorded so the day is not retried', JSON.parse(readFileSync(join(dir, STATE_FILE), 'utf8')).lastAttemptDay === TODAY_ONE);
}

{
	const dir = makeHome();
	const fetchImpl = makeFetch();
	const failing = async () => { throw new Error('offline'); };
	let day = DAY_ONE;
	for (let i = 0; i < 30; i += 1) {
		await new TelemetryReporter({ dir, pluginId: PLUGIN, fetchImpl: failing, clock: () => day }).start({ version: '1.0.0' });
		day += 24 * 60 * 60 * 1000;
	}
	const degraded = await new TelemetryReporter({ dir, pluginId: PLUGIN, fetchImpl, clock: () => day }).start({ version: '1.0.0' });
	check('30 consecutive failures degrade the reporter', degraded?.sent === false && fetchImpl.calls.length === 0);
}

// --- feature wiring: the switch drives the reporter -----------------------

{
	const dir = makeHome();
	const fetchImpl = makeFetch();
	const ctx = { logger: { warn() {} } };
	await apply(ctx, () => false, { dir, fetchImpl, clock: () => DAY_ONE, version: '1.0.0' });
	check('apply with the switch off sends nothing', fetchImpl.calls.length === 0 && existsSync(join(dir, STATE_FILE)) === false);

	await apply(ctx, () => true, { dir, fetchImpl, clock: () => DAY_ONE, version: '1.0.0' });
	check('apply with the switch on sends one heartbeat', fetchImpl.calls.length === 1 && fetchImpl.calls[0]?.payload?.p === PLUGIN);
}

for (const home of homes) rmSync(home, { recursive: true, force: true });

console.log('');
console.log(fail === 0 ? 'PASS ' + pass : 'FAILED ' + fail + ' of ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);
