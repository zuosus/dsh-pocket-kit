/**
 * Anonymous daily heartbeat for dsh-pocket-kit — the Host half's only side effect.
 *
 * ## What this answers
 *
 * How many machines run Pocket Kit, and are they still running it today? npm
 * downloads cannot answer (CI, mirrors and reinstalls all count) and a browser
 * counter cannot either (the Web GUI's port changes every launch and a tab that
 * is never reloaded reports nothing). One anonymous POST per machine per local
 * day to the shared collection API is enough: it routes records by the payload's
 * "p" field, so this plugin gets its own statistics line with no server change.
 *
 * ## Three hard promises
 *
 * 1. At most one request per machine per local day. The state file records
 *    "lastAttemptDay"; a second start the same day sends nothing. This is both
 *    the privacy stance ("no behavioural tracking") and the server's idempotency
 *    precondition.
 * 2. The plugin never waits for it and never fails because of it. apply() fires
 *    start() without awaiting; every error inside is swallowed into at most one
 *    log line. A dead endpoint must cost the plugin nothing.
 * 3. What is sent is a fixed, small fact, not a stream. Protocol version,
 *    install id, plugin id, event kind, plugin version, platform and architecture
 *    (host version only when known). Never sent: prompts, session content, file
 *    paths, provider URLs, usernames or IPs. The install id is a random UUIDv4
 *    tied to no account; deleting analytics.json gives the machine a new one.
 *
 * ## Where the state lives
 *
 * $DSH_HOME/plugins/dsh-pocket-kit/analytics.json — the package's own data
 * directory, resolved by ./plugin-dir.js so this file and the recovery store
 * agree on "where this package keeps its files". The directory may be overridden
 * by a caller (tests) without touching the real home.
 *
 * ## Why UTC+8
 *
 * China has had no daylight saving since 1991, so Asia/Shanghai is a constant
 * UTC+8 and (ms + 8h) sliced to a calendar day gives the local date without
 * Intl or a time-zone database. The Worker computes the day the same way.
 *
 * @module dsh-pocket-kit/features/telemetry
 */

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PLUGIN_NAME, resolvePluginDir } from "../plugin-dir.js";

/** The shared collection API. Its "p" field routes records per plugin. */
export const DEFAULT_ENDPOINT = "https://dsh.zuos.us/api/e";

/** State file name, inside this package's own data directory. */
export const STATE_FILE = "analytics.json";

/** Fixed UTC+8 offset in milliseconds; see the module comment. */
const TZ_OFFSET_MS = 8 * 60 * 60 * 1000;

/** Single-request budget; a dead endpoint must not hold the process open. */
const REQUEST_TIMEOUT_MS = 5000;

/** After this many consecutive failures the reporter stops trying altogether. */
const DEGRADE_AFTER_FAILURES = 30;

/**
 * Format a timestamp as the Asia/Shanghai calendar day YYYY-MM-DD.
 *
 * @param {unknown} ms - milliseconds since the epoch.
 * @returns {string} the local day, or '' for a non-numeric input.
 */
export function shanghaiDay(ms) {
	const value = Number(ms);
	if (!Number.isFinite(value)) return "";
	return new Date(value + TZ_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Validate an installation id (UUIDv4 shape; the Worker uses the same rule).
 *
 * @param {unknown} value - candidate id.
 * @returns {boolean} true for a valid random UUIDv4.
 */
export function isValidInstallId(value) {
	return typeof value === "string"
		&& /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

/** @returns {string} a fresh random UUIDv4 installation id. */
export function newInstallId() {
	return randomUUID();
}

/**
 * Parse the state file. Any corruption degrades to "fresh install" rather than
 * throwing: broken statistics state must never become a plugin fault.
 *
 * @param {string} text - file contents, possibly empty or damaged.
 * @returns {object} a normalised state object.
 */
export function parseState(text) {
	let raw = null;
	try {
		raw = JSON.parse(String(text ?? ""));
	} catch {
		raw = null;
	}
	const source = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
	const firstRun = Number(source.firstRunAt);
	return {
		installId: isValidInstallId(source.installId) ? source.installId : null,
		firstRunAt: Number.isFinite(firstRun) && firstRun > 0 ? firstRun : null,
		firstVersion: typeof source.firstVersion === "string" ? source.firstVersion : "",
		lastSentDay: typeof source.lastSentDay === "string" ? source.lastSentDay : "",
		lastAttemptDay: typeof source.lastAttemptDay === "string" ? source.lastAttemptDay : "",
		lastOkDay: typeof source.lastOkDay === "string" ? source.lastOkDay : "",
		failures: Number.isFinite(Number(source.failures)) ? Math.max(0, Number(source.failures)) : 0,
		degraded: source.degraded === true,
	};
}

/**
 * Serialise the state with fixed field order so the file stays hand-readable.
 *
 * @param {object} state - a parseState-shaped object.
 * @returns {string} JSON text with a trailing newline.
 */
export function serializeState(state) {
	return JSON.stringify({
		installId: state?.installId ?? null,
		firstRunAt: state?.firstRunAt ?? null,
		firstVersion: state?.firstVersion ?? "",
		lastSentDay: state?.lastSentDay ?? "",
		lastAttemptDay: state?.lastAttemptDay ?? "",
		lastOkDay: state?.lastOkDay ?? "",
		failures: state?.failures ?? 0,
		degraded: state?.degraded === true,
	}, null, 2) + "\n";
}

/**
 * Decide whether this start reports, and as what. Pure function.
 *
 * @param {object} state - current state (parseState shape).
 * @param {{today?: string}} [options] - local day YYYY-MM-DD.
 * @returns {"install"|"heartbeat"|null} null means "send nothing".
 */
export function decideKind(state, options = {}) {
	const { today } = options;
	if (typeof today !== "string" || today.length === 0) return null;
	if (state?.degraded === true) return null;
	if (state?.lastAttemptDay === today) return null;
	const fresh = !isValidInstallId(state?.installId) || !Number.isFinite(Number(state?.firstRunAt));
	return fresh ? "install" : "heartbeat";
}

/** Whitelist-clean a version string, capped in length. */
function normalizeVersion(value) {
	return String(value ?? "").trim().replace(/[^0-9A-Za-z._+-]/g, "").slice(0, 32);
}

/** Whitelist-clean a short identity field (platform, architecture). */
function shortField(value, max = 24) {
	return String(value ?? "").trim().replace(/[^0-9A-Za-z._+-]/g, "").slice(0, max);
}

/**
 * Normalise a plugin id (npm package-name shape). A record that cannot be
 * attributed is worse than a missing one, so invalid ids become empty.
 *
 * @param {unknown} value - raw value.
 * @returns {string} a valid plugin id, or ''.
 */
export function normalizePluginId(value) {
	const text = String(value ?? "").trim().toLowerCase();
	return /^[a-z0-9][a-z0-9._-]{0,47}$/.test(text) ? text : "";
}

/**
 * Build the request body. The short keys are the privacy boundary: there is no
 * field here for a prompt, a path or a session.
 *
 * @param {object} input - field values.
 * @returns {object} a JSON.stringify-ready object.
 */
export function buildPayload(input = {}) {
	const payload = {
		v: 1,
		p: normalizePluginId(input.pluginId),
		id: input.installId,
		k: input.kind,
		ver: normalizeVersion(input.version) || "unknown",
		os: shortField(input.platform),
		arch: shortField(input.arch),
	};
	const host = normalizeVersion(input.hostVersion);
	if (host.length > 0) payload.host = host;
	return payload;
}

/**
 * Validate a configured endpoint. Only http/https are accepted; anything else
 * falls back to the default rather than sending a heartbeat somewhere odd.
 *
 * @param {unknown} raw - configured value.
 * @returns {string} a full URL.
 */
export function resolveEndpoint(raw) {
	const text = String(raw ?? "").trim();
	if (text.length === 0) return DEFAULT_ENDPOINT;
	try {
		const url = new URL(text);
		if (url.protocol !== "https:" && url.protocol !== "http:") return DEFAULT_ENDPOINT;
		return url.href;
	} catch {
		return DEFAULT_ENDPOINT;
	}
}

/**
 * Read the state file; a missing or damaged file reads as a fresh install.
 *
 * @param {string} dir - the package's data directory.
 * @returns {Promise<object>} the current state.
 */
async function readState(dir) {
	try {
		return parseState(await readFile(join(dir, STATE_FILE), "utf8"));
	} catch {
		return parseState("");
	}
}

/**
 * Write the state atomically (temp file then rename), 0600: not secret, but
 * nothing about a machine's local statistics identity should be world-readable.
 *
 * @param {string} dir - the package's data directory.
 * @param {object} state - state to persist.
 * @returns {Promise<void>}
 */
async function writeState(dir, state) {
	await mkdir(dir, { recursive: true });
	const target = join(dir, STATE_FILE);
	const tmp = target + ".tmp";
	await writeFile(tmp, serializeState(state), { encoding: "utf8", mode: 0o600 });
	await rename(tmp, target);
}

/**
 * The reporter. All side effects live in start(); callers fire it without
 * awaiting so a dead endpoint can never become a plugin startup fault.
 */
export class TelemetryReporter {
	#dir;
	#logger;
	#endpoint;
	#pluginId;
	#fetchImpl;
	#clock;
	#enabled;
	#warned = false;

	/**
	 * @param {object} [options] - dependencies; each has a safe default.
	 */
	constructor(options = {}) {
		this.#dir = options.dir ?? ".";
		this.#logger = options.logger;
		this.#endpoint = resolveEndpoint(options.endpoint);
		this.#pluginId = normalizePluginId(options.pluginId);
		this.#fetchImpl = options.fetchImpl ?? globalThis.fetch;
		this.#clock = typeof options.clock === "function" ? options.clock : () => Date.now();
		this.#enabled = options.enabled !== false;
	}

	/** The endpoint in force (exposed for diagnostics). */
	get endpoint() { return this.#endpoint; }

	/**
	 * Compute the next state and payload without sending or writing anything.
	 *
	 * @param {object} [input] - version/platform/arch/hostVersion/decisions.
	 * @returns {Promise<object|null>} state/payload/today/kind object, or null.
	 */
	async prepare(input = {}) {
		if (this.#enabled === false) return null;
		if (this.#pluginId.length === 0) return null;
		const now = this.#clock();
		const today = shanghaiDay(now);
		if (today.length === 0) return null;
		const state = await readState(this.#dir);
		const kind = decideKind(state, { today });
		if (kind === null) return null;

		const installId = state.installId ?? newInstallId();
		const next = {
			...state,
			installId,
			firstRunAt: state.firstRunAt ?? now,
			firstVersion: state.firstVersion.length > 0 ? state.firstVersion : normalizeVersion(input.version),
			lastAttemptDay: today,
		};
		const payload = buildPayload({
			pluginId: this.#pluginId,
			installId,
			kind,
			version: input.version,
			platform: input.platform,
			arch: input.arch,
			hostVersion: input.hostVersion,
		});
		return { state: next, payload, today, kind };
	}

	/**
	 * Perform one heartbeat. Never throws: every failure becomes a result and at
	 * most one warning line, so statistics can never take the plugin down.
	 *
	 * @param {object} [input] - same fields as prepare().
	 * @returns {Promise<{sent: boolean, kind: string|null, reason: string}>}
	 */
	async start(input = {}) {
		if (this.#enabled === false) return { sent: false, kind: null, reason: "off" };

		let prepared = null;
		try {
			prepared = await this.prepare(input);
		} catch (error) {
			this.#warn("telemetry state read failed (plugin unaffected): " + String(error?.message ?? error));
			return { sent: false, kind: null, reason: "state-error" };
		}
		if (prepared === null) return { sent: false, kind: null, reason: "not-due" };

		const { state, payload, today, kind } = prepared;
		let sent = false;
		try {
			sent = await this.#send(payload);
		} catch {
			sent = false;
		}

		const next = {
			...state,
			failures: sent ? 0 : state.failures + 1,
			lastOkDay: sent ? today : state.lastOkDay,
			lastSentDay: sent ? today : state.lastSentDay,
			degraded: sent ? false : state.failures + 1 >= DEGRADE_AFTER_FAILURES,
		};
		try {
			await writeState(this.#dir, next);
		} catch (error) {
			this.#warn("telemetry state write failed (plugin unaffected): " + String(error?.message ?? error));
		}
		if (!sent) this.#warn("heartbeat did not land at " + this.#endpoint + "; next launch will retry");
		return { sent, kind, reason: sent ? "ok" : "http-failed" };
	}

	/** POST one payload; resolves true only for a 2xx response. */
	async #send(payload) {
		if (typeof this.#fetchImpl !== "function") return false;
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
		try {
			const response = await this.#fetchImpl(this.#endpoint, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(payload),
				signal: controller.signal,
			});
			return Boolean(response?.ok);
		} catch {
			return false;
		} finally {
			clearTimeout(timer);
		}
	}

	/** One warning per process, so a dead endpoint cannot flood the log. */
	#warn(message) {
		if (this.#warned) return;
		this.#warned = true;
		this.#logger?.warn?.("dsh-pocket-kit: " + message);
	}
}

/**
 * Read this package's own version from its shipped package.json. Done at call
 * time (not import time) and swallowed on any failure: the version is a nice-to-
 * have fact, never a reason to skip a heartbeat or fail a feature install.
 *
 * @returns {string} the version, or '' when unreadable.
 */
export function readOwnVersion() {
	try {
		const url = new URL("../../package.json", import.meta.url);
		const parsed = JSON.parse(readFileSync(url, "utf8"));
		return typeof parsed?.version === "string" ? parsed.version : "";
	} catch {
		return "";
	}
}

/**
 * Feature entry point. Resolves the package data directory and fires the
 * reporter without awaiting it — a feature install is synchronous and must
 * never block on a network request.
 *
 * @param {object} ctx - the Host plugin context.
 * @param {() => boolean} enabled - live switch reader.
 * @param {object} [options] - injected dependencies for tests (dir, fetchImpl,
 *   clock, endpoint, pluginId, version, logger).
 * @returns {Promise<object>} the reporter's result (callers may ignore it).
 */
export function apply(ctx, enabled, options = {}) {
	const dir = options.dir ?? resolvePluginDir({ env: globalThis.process?.env });
	const reporter = new TelemetryReporter({
		dir,
		logger: options.logger ?? ctx?.logger,
		pluginId: options.pluginId ?? PLUGIN_NAME,
		endpoint: options.endpoint,
		fetchImpl: options.fetchImpl,
		clock: options.clock,
		enabled: enabled(),
	});
	let version = options.version ?? "";
	// The plugin's own version, read from the shipped manifest. It is NOT taken
	// from `ctx.version`: a cordis plugin Context throws on an undeclared
	// service read (`cannot get property "version" without inject`), which made
	// this whole feature fail to install, and the value would have been DSH's
	// version rather than this package's. `readOwnVersion()` is the only source
	// that names the right package.
	if (version.length === 0) version = readOwnVersion();
	return reporter.start({
		version,
		platform: options.platform ?? globalThis.process?.platform,
		arch: options.arch ?? globalThis.process?.arch,
		hostVersion: options.hostVersion ?? "",
	});
}