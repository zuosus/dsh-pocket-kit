/**
 * The stores one Session touches, and how to take it out of each.
 *
 * Permanent deletion is a cross-store operation: the Session store owns the
 * live object, the projection cache keeps a row per Session, and the Workspace
 * registry keeps membership, pin and archive sets. Each has a different
 * tolerance for failure, so each gets its own function here and the caller
 * decides what a refusal means.
 *
 * Every function reads its service through `ctx.get` rather than declaring a
 * hard dependency: a composition that never mounts one of them must still be
 * able to delete a Session, and a Host plugin that blocked on an absent
 * service would never install at all.
 *
 * @module dsh-pocket-kit/features/session-stores
 */

import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { idVariants, removeSessionDirs, scanSessionDirs } from "./session-files.js";

/** How many remove-then-recheck passes to run before reporting a refusal. */
const SWEEP_PASSES = 4;

/** Longest wait for a cancelled Agent to converge before its files are removed. */
const IDLE_TIMEOUT_MS = 5000;

/**
 * Stop one live Session's work and take it out of the Session store.
 *
 * Both halves are best-effort: the deletion proceeds even when a seat is
 * absent, because a Session with no live entry needs neither. Detaching goes
 * through the store's own teardown path when it is reachable, so
 * `session/disposed` still fires and every observer learns about it.
 *
 * @param ctx - Host context.
 * @param sessionId - the Session to quiesce.
 * @returns which steps actually ran.
 */
export async function quiesce(ctx, sessionId) {
	const result = { cancelled: false, flushed: false, detached: false };
	const agents = ctx.get?.("agents");
	const agent = typeof agents?.get === "function" ? agents.get(sessionId) : undefined;
	if (agent !== undefined && typeof agent.cancel === "function") {
		try {
			agent.cancel({ kind: "disposed" });
			result.cancelled = true;
		} catch {
			// Already settling: the flush below still drains what it wrote.
		}
		// Give the driver a bounded moment to converge, so its closing batch is
		// flushed before the files go. A stuck driver must not block the delete,
		// which is why this is a race with a timer and not an await.
		if (typeof agent.whenIdle === "function") {
			try {
				await Promise.race([
					agent.whenIdle(),
					new Promise((resolve) => setTimeout(resolve, IDLE_TIMEOUT_MS)),
				]);
			} catch {
				// Its teardown failed: the sweep below still removes what it left.
			}
		}
	}
	const sessions = ctx.get?.("sessions");
	if (sessions === undefined || typeof sessions.get !== "function") return result;
	const session = sessions.get(sessionId);
	if (session === undefined) return result;
	if (typeof sessions.flush === "function") {
		try {
			await sessions.flush(session);
			result.flushed = true;
		} catch {
			// A failed flush still leaves a Session we are about to remove.
		}
	}
	try {
		const entry = sessions.store?.get?.(sessionId);
		if (entry !== undefined && typeof sessions.detachEntered === "function") {
			sessions.detachEntered(entry);
			result.detached = true;
		}
	} catch {
		// The store refused: the log removal below is still correct.
	}
	return result;
}

/**
 * The session directories the persistence backend itself would name.
 *
 * `stat()` reports the artifact path for a stored Session, which is the one
 * answer that cannot disagree with the backend. It is best-effort: a missing
 * service or a throwing backend falls back to scanning the default root.
 *
 * @param ctx - Host context.
 * @param sessionId - the Session to locate.
 * @returns directory paths to remove first, before the scan.
 */
async function reportedDirs(ctx, sessionId) {
	const persistence = ctx.get?.("sessionPersistence");
	if (persistence === undefined || typeof persistence.stat !== "function") return [];
	const dirs = [];
	for (const variant of idVariants(sessionId)) {
		let snapshot;
		try {
			snapshot = await persistence.stat(variant);
		} catch {
			continue;
		}
		const path = snapshot?.location?.path;
		// The snapshot names the log *file*; the directory around it is what this
		// feature removes, so its lock and any future artifact go with it.
		if (typeof path === "string" && path !== "") dirs.push(dirname(path));
	}
	return dirs;
}

/**
 * Remove every on-disk directory for one Session, confirming the result.
 *
 * The loop exists because teardown can be asynchronous: a dispose that lands
 * between our `rm` and our check re-creates the directory. Repeating the
 * remove-then-rescan is cheaper than guessing how long teardown takes.
 *
 * @param ctx - Host context.
 * @param sessionId - the Session to remove.
 * @param root - the sessions root to scan.
 * @returns how many directories were removed across all passes.
 */
export async function removeFiles(ctx, sessionId, root) {
	const reported = await reportedDirs(ctx, sessionId);
	let removed = 0;
	for (const dir of reported) {
		try {
			rmSync(dir, { recursive: true, force: true });
			removed += 1;
		} catch {
			// Left in place: the confirmation pass below reports it.
		}
	}
	for (let pass = 0; pass < SWEEP_PASSES; pass += 1) {
		removed += removeSessionDirs(sessionId, root);
		if (scanSessionDirs(sessionId, root).length === 0) return removed;
		// Yield once, so an in-flight teardown gets to finish and its own
		// re-creation is what the next pass removes.
		await new Promise((resolve) => setImmediate(resolve));
	}
	const leftovers = scanSessionDirs(sessionId, root);
	throw new DeleteSessionError("session files could not be fully removed: " + leftovers.join(", "), 500);
}

/**
 * Drop one Session's projection-cache row.
 *
 * The cache is keyed by Session id and is only a cache, so a failure here is
 * reported but never blocks the deletion.
 *
 * @param ctx - Host context.
 * @param sessionId - the Session to forget.
 * @returns true when at least one row was deleted.
 */
export async function dropProjections(ctx, sessionId) {
	const domain = ctx.get?.("storageDomain")?.get?.("session_projcache");
	if (domain === undefined || typeof domain.table !== "function") return false;
	let removed = false;
	try {
		const table = domain.table("sessions");
		for (const variant of idVariants(sessionId)) {
			if (table.get(variant) === undefined) continue;
			await table.delete(variant);
			removed = true;
		}
	} catch {
		return false;
	}
	return removed;
}

/**
 * Drop one Session from every Workspace's accounting, plus the pin and
 * archive sets.
 *
 * This runs last: `sessionIds` membership is what places a row under its
 * project, so detaching before the files are gone is how a half-deleted
 * Session ends up in "Ungrouped".
 *
 * @param ctx - Host context.
 * @param sessionId - the Session to detach.
 * @returns true when any registry state changed.
 */
export async function dropWorkspace(ctx, sessionId) {
	const registry = ctx.get?.("workspaceRegistry");
	if (registry === undefined) return false;
	const variants = idVariants(sessionId);
	let changed = false;
	try {
		for (const workspace of registry.list()) {
			if (!workspace.sessionIds.some((id) => variants.includes(id))) continue;
			await workspace.detachSession(sessionId);
			changed = true;
		}
	} catch {
		// Keep going: the pin/archive sets are independent writes.
	}
	for (const [set, drop] of [
		[registry.pinnedSessionIds, registry.unpinSession],
		[registry.archivedSessionIds, registry.unarchiveSession],
	]) {
		if (!Array.isArray(set) || !variants.some((id) => set.includes(id))) continue;
		try {
			await drop.call(registry, sessionId);
			changed = true;
		} catch {
			// Removing an id never introduces an unknown one, so a refusal here
			// leaves a stale entry, not a broken registry.
		}
	}
	return changed;
}

