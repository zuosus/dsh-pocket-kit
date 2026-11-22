/**
 * Locating and removing one Session's on-disk footprint.
 *
 * ## Why this file exists separately
 *
 * `dsh-session-persistence` has **no deletion API** — its own README says so
 * ("pruning stored sessions is out-of-band backend maintenance"). The JSONL
 * backend stores each Session in a directory:
 *
 *   <root>/--<cwd-slug>--/<encodeSegment(sessionId)>/
 *     session.v4.jsonl.zstd
 *     session.lock
 *
 * A third-party plugin therefore has to reproduce the backend's own path
 * encoding. This module is that reproduction, kept apart from the deletion
 * policy so the encoding can be tested on its own.
 *
 * The two encodings are copied from the installed backend
 * (`dsh-session-persistence-jsonl/src/format.ts`): `encodeSegment` is
 * injective over UTF-16 (every unsafe unit becomes `~XXXX`), and the project
 * key collapses `/`, `\` and `:` runs to a single `-` before truncating. The
 * project key is lossy by design, which is exactly why this module never
 * *builds* a project directory name from a cwd: it scans the root's project
 * directories instead, so a slug we mis-compute can never point at the wrong
 * Session.
 *
 * @module dsh-pocket-kit/features/session-files
 */

import { readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { resolveDshHome } from "../plugin-dir.js";

/** Sub-directory of `$DSH_HOME` that holds every stored Session (the base composition's `root`). */
export const SESSIONS_DIR_NAME = "sessions";

/** Longest Session id this feature will act on; ids are uuids with an optional prefix. */
const MAX_ID_LENGTH = 200;

/**
 * Encode one string as a single safe path segment.
 *
 * Mirrors the JSONL backend: `.` and `..` are spelled out, every code unit
 * outside `[A-Za-z0-9._-]` (including `~`) becomes `~XXXX`.
 *
 * @param raw - the string to encode; must be non-empty.
 * @returns the escaped segment.
 */
export function encodeSegment(raw) {
	if (typeof raw !== "string" || raw.length === 0) throw new Error("cannot encode an empty path segment");
	if (raw === ".") return "~002E";
	if (raw === "..") return "~002E~002E";
	let out = "";
	for (let index = 0; index < raw.length; index += 1) {
		const code = raw.charCodeAt(index);
		const char = String.fromCharCode(code);
		if (char !== "~" && /^[A-Za-z0-9._-]$/.test(char)) out += char;
		else out += "~" + code.toString(16).toUpperCase().padStart(4, "0");
	}
	return out;
}

/**
 * Whether one Session id is safe to act on.
 *
 * Deliberately an allowlist rather than a blocklist: this id is about to name
 * a directory to delete recursively, so anything that is not a plain
 * identifier is refused instead of being encoded and hoped for.
 *
 * @param sessionId - the candidate id.
 * @returns true for a non-empty `[A-Za-z0-9._-]` string of bounded length.
 */
export function isSafeSessionId(sessionId) {
	return typeof sessionId === "string"
		&& sessionId.length > 0
		&& sessionId.length <= MAX_ID_LENGTH
		&& sessionId !== "."
		&& sessionId !== ".."
		&& /^[A-Za-z0-9._-]+$/.test(sessionId);
}

/**
 * Every spelling of one Session id that the stores may use.
 *
 * The log directory is keyed by the exact id, while the projection cache and
 * the workspace registry may carry either the raw uuid or the
 * `session-`-prefixed form. Both are returned so one delete cleans them all.
 *
 * @param sessionId - the id to expand.
 * @returns unique spellings, the given one first.
 */
export function idVariants(sessionId) {
	const variants = [sessionId];
	const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
	if (sessionId.startsWith("session-") && uuid.test(sessionId.slice("session-".length))) {
		variants.push(sessionId.slice("session-".length));
	} else if (uuid.test(sessionId)) {
		variants.push("session-" + sessionId);
	}
	return variants;
}

/**
 * The configured Session root.
 *
 * `$DSH_HOME/sessions` is what the base composition passes to the JSONL
 * backend (`dshHomePath('sessions')`). A deployment may configure another
 * root; {@link locateSessionDirs} then prefers the path the persistence
 * backend itself reports, so this is only the fallback.
 *
 * @param options.env - environment table, `process.env` by default.
 * @param options.configured - explicit DSH home.
 * @returns the absolute sessions root (it may not exist).
 */
export function resolveSessionsRoot(options = {}) {
	return join(resolveDshHome(options), SESSIONS_DIR_NAME);
}

/**
 * Every existing session directory for one id under one root.
 *
 * Scans the root's project directories rather than deriving the slug, so a
 * cwd we cannot see (or a slug rule that changed upstream) cannot make this
 * look in the wrong place.
 *
 * @param sessionId - the Session to locate.
 * @param root - the sessions root to scan.
 * @returns absolute session directories that exist right now.
 */
export function scanSessionDirs(sessionId, root) {
	const found = [];
	let projects;
	try {
		projects = readdirSync(root, { withFileTypes: true });
	} catch {
		return found;
	}
	const names = idVariants(sessionId).map((variant) => encodeSegment(variant));
	for (const project of projects) {
		if (!project.isDirectory()) continue;
		for (const name of names) {
			const candidate = join(root, project.name, name);
			try {
				if (statSync(candidate).isDirectory() && !found.includes(candidate)) found.push(candidate);
			} catch {
				// Absent: keep scanning the remaining project directories.
			}
		}
	}
	return found;
}

/**
 * Remove one Session's directories.
 *
 * Deleting the whole session directory (not just the log) also drops the
 * `session.lock` and any future per-session artifact, and avoids the
 * backend's append path re-creating a headerless log inside a surviving
 * directory.
 *
 * @param sessionId - the Session to remove.
 * @param root - the sessions root to scan.
 * @returns how many directories were removed.
 */
export function removeSessionDirs(sessionId, root) {
	const dirs = scanSessionDirs(sessionId, root);
	let removed = 0;
	for (const dir of dirs) {
		try {
			rmSync(dir, { recursive: true, force: true });
			removed += 1;
		} catch {
			// A directory we cannot remove stays in `scanSessionDirs`, so the
			// caller's confirmation pass reports it instead of claiming success.
		}
	}
	return removed;
}
