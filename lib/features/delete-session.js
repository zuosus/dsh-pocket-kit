/**
 * Feature: delete-session.
 *
 * ## What this is for
 *
 * DSH can archive a Session but never delete one: `dsh-session-persistence`
 * states plainly that it has no deletion or retention API, and the Workspace
 * registry's own `delete` removes a registration while keeping every log. The
 * shipped UI even documents "No Session deletion". A Session you want gone
 * therefore stays on disk forever, and a *corrupt* one stays in the sidebar
 * forever, because archiving only hides it.
 *
 * This feature adds the missing capability behind an opt-in switch: one
 * same-origin route that removes a Session for good.
 *
 *   POST /dsh-pocket-kit/session-delete   { sessionId }
 *
 * It is **off by default** — the only switch in this package that is — because
 * it is the one action here that cannot be undone.
 *
 * ## The deletion chain
 *
 * DSH 0.4.0 added a native `workspaceRegistry.deleteSession(sessionId)`:
 * it stops the Session and every subagent/side descendant in its deletion
 * set, takes their write locks, removes the stored history, drops the
 * Workspace accounting (membership, pin, archive) and announces
 * `workspace/session-deleted`. When that method exists it is the path this
 * feature uses; a failure from it is surfaced, never retried through the
 * legacy sweep below. Only the projection-cache row, which the native
 * deletion does not touch and which is disposable, is dropped afterwards.
 *
 * Older hosts have no such method. For them the feature keeps its original
 * chain:
 *
 * 1. **Quiesce.** A live Session is cancelled and flushed, then detached from
 *    the Session store, so the persistence layer's dispose-time drain has
 *    nothing left to write. Skipping this is what produces the two classic
 *    failure modes: a drained batch re-creating the directory after the
 *    `rm`, or a half-deleted Session that falls out of its Workspace group
 *    into "Ungrouped".
 * 2. **Remove the log directories**, for every id spelling, and *confirm they
 *    are gone* — re-scanning a few times because a dispose in flight can
 *    re-create one. Files are removed **before** any accounting, so a refusal
 *    from the filesystem cannot detach a Session that still exists.
 * 3. **Drop the projection-cache row**, which is only a cache.
 * 4. **Drop the Workspace accounting** (membership, pin, archive) last, now
 *    that the Session really is gone.
 *
 * ## Why the route, not a tool
 *
 * The Client half needs exactly one privileged operation, and the page already
 * talks to this Host over same-origin routes. This one declares
 * `auth: "required"` (see ./route-auth.js), so the WebServer admits only a
 * request from the page this Host serves — the fence that replaced the removed
 * `connection.requestRejection`. A model-facing tool would put a destructive,
 * irreversible operation in the model's hands with no user in the loop; the
 * confirmation dialog is the whole point of this feature, so the only caller
 * is that dialog.
 *
 * @module dsh-pocket-kit/features/delete-session
 */

import { isSafeSessionId, resolveSessionsRoot } from "./session-files.js";
import { dropProjections, dropWorkspace, quiesce, removeFiles } from "./session-stores.js";
import { pageRoute } from "./route-auth.js";

/** Route that permanently deletes one Session. */
export const DELETE_ROUTE = "/dsh-pocket-kit/session-delete";

/** Request-body cap for the delete route. */
const MAX_BODY_BYTES = 4 * 1024;

/** A delete refusal with the HTTP status the route should answer. */
export class DeleteSessionError extends Error {
	/**
	 * @param message - user-facing explanation.
	 * @param status - HTTP status to answer with.
	 */
	constructor(message, status) {
		super(message);
		this.name = "DeleteSessionError";
		this.status = status;
	}
}

/**
 * Read a bounded request body as UTF-8 text.
 * @param req - the incoming request.
 * @returns the body, or an empty string when it exceeds the cap.
 */
function readBody(req) {
	return new Promise((resolve) => {
		let size = 0;
		const chunks = [];
		req.on("data", (chunk) => {
			size += chunk.length;
			if (size > MAX_BODY_BYTES) {
				resolve("");
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
		req.on("error", () => resolve(""));
	});
}

/**
 * Delete one Session end to end.
 *
 * Prefers DSH 0.4.0's native Workspace-registry deletion when the running
 * Host provides it (see the module comment). The older store-by-store chain
 * stays as the fallback for hosts without that method.
 *
 * @param ctx - Host context.
 * @param sessionId - the Session to delete.
 * @param options.root - sessions root override (tests).
 * @returns what was removed.
 * @throws {DeleteSessionError} for an unsafe id, an unknown Session, or a
 *   deletion that failed before the files were gone.
 */
export async function deleteSessionCore(ctx, sessionId, options = {}) {
	if (!isSafeSessionId(sessionId)) {
		throw new DeleteSessionError("invalid session id", 400);
	}
	const registry = ctx.get?.("workspaceRegistry");
	if (typeof registry?.deleteSession === "function") {
		let sessionIds;
		try {
			sessionIds = await registry.deleteSession(sessionId);
		} catch (error) {
			const message = String(error?.message ?? error);
			const missing = /unknown session|not found|no such session/i.test(message);
			throw new DeleteSessionError(message, missing ? 404 : 500);
		}
		const projections = await dropProjections(ctx, sessionId);
		const ids = Array.isArray(sessionIds) ? sessionIds : [sessionId];
		return {
			cancelled: false,
			flushed: false,
			detached: false,
			native: true,
			sessionIds: ids,
			files: ids.length,
			projections,
			workspace: true,
		};
	}
	const root = options.root ?? resolveSessionsRoot(options);
	const before = await quiesce(ctx, sessionId);
	const files = await removeFiles(ctx, sessionId, root);
	const projections = await dropProjections(ctx, sessionId);
	const workspace = await dropWorkspace(ctx, sessionId);
	if (files === 0 && !projections && !workspace) {
		throw new DeleteSessionError("session not found: " + sessionId, 404);
	}
	return { ...before, files, projections, workspace };
}

/**
 * Install the delete route.
 *
 * Always installed (see FEATURES' `always` flag): the handler checks the
 * switch on every request, and while it is off the route answers 404 exactly
 * like an absent one. The Settings row is nevertheless restart-scoped — the
 * Host half of a plugin is loaded at boot, so a change is only guaranteed to
 * be fully wired after DSH restarts, and the page says so.
 *
 * @param ctx - the Host plugin context.
 * @param enabled - live switch reader.
 * @param options.root - sessions root override (tests).
 */
export function applyDeleteSession(ctx, enabled, options = {}) {
	ctx.inject(["webServer"], (child) => {
		child.effect(() => child.webServer.register(pageRoute(DELETE_ROUTE, async (req, res) => {
			res.setHeader("content-type", "application/json; charset=utf-8");
			res.setHeader("cache-control", "no-store");
			if (!enabled()) {
				res.statusCode = 404;
				res.end();
				return;
			}
			if (req.method !== "POST") {
				res.statusCode = 405;
				res.setHeader("allow", "POST");
				res.end();
				return;
			}
			let parsed;
			try {
				parsed = JSON.parse(await readBody(req));
			} catch {
				res.statusCode = 400;
				res.end();
				return;
			}
			const sessionId = typeof parsed?.sessionId === "string" ? parsed.sessionId.trim() : "";
			if (sessionId === "") {
				res.statusCode = 400;
				res.end(JSON.stringify({ error: "sessionId required" }));
				return;
			}
			try {
				const removed = await deleteSessionCore(ctx, sessionId, options);
				res.statusCode = 200;
				res.end(JSON.stringify({ ok: true, sessionId, ...removed }));
			} catch (error) {
				const status = error instanceof DeleteSessionError ? error.status : 500;
				if (status === 500) ctx.logger?.warn?.("dsh-pocket-kit: session delete failed: " + String(error));
				res.statusCode = status;
				res.end(JSON.stringify({ error: String(error?.message ?? error) }));
			}
		})), "dsh-pocket-kit: session-delete route");
	});
}
