/**
 * Route admission for this package's page-facing Host routes.
 *
 * ## Why the fence moved
 *
 * These routes exist only for the Web GUI page this Host serves: the Settings
 * page reads and writes the switch file, the sidebar and new-conversation marks
 * fetch the bundled artwork, the composer dock polls for a recovered prompt, and
 * the session row's menu asks for a permanent delete. All of them used to fence
 * themselves by calling the Connection service's `requestRejection` from inside
 * the handler, copied from the open-in-app routes.
 *
 * DSH 0.2.2-rc.2 deleted `Connection.requestRejection` and moved the decision to
 * the registration itself: `WebRoute.auth` takes `'anonymous'`/`'required'`/
 * `'deny'`, or a selector, and defaults to `'required'`. The WebServer admits the
 * request before the handler runs, so by the time our code is called the
 * Host/Origin and credential checks have already passed. Keeping the old call
 * made every handler throw `TypeError: ... is not a function`; the server's
 * last-resort guard answered each throw with an empty `400` and logged nothing a
 * user could see. The observable symptom was a plugin that appeared not to mount:
 * the switch file could not be read, so the Settings page rendered nothing at all.
 *
 * ## What this module is for
 *
 * One place that states the policy, so a route added later cannot quietly omit
 * it — an omitted policy is now `'required'` too, but only the explicit form
 * keeps the fence visible in review, and it is the form the upgrade guide asks
 * for. {@link pageRoute} also fixes `kind: "exact"`: every route here owns one
 * literal path, and a prefix registration would claim unrelated siblings.
 *
 * @module dsh-pocket-kit/features/route-auth
 */

/**
 * The access policy every page-facing route here declares.
 *
 * `'required'` keeps the old behaviour exactly: only a request the Host has
 * already admitted — same origin, and the session cookie or equivalent
 * credential of the page it serves — reaches the handler. A cross-origin or
 * credential-less request is refused by the WebServer with 401/403/503 and never
 * enters this package's code.
 */
export const PAGE_ROUTE_AUTH = "required";

/**
 * Build one exact-path route registration that requires an admitted peer.
 *
 * @param path - absolute pathname, no trailing slash.
 * @param handler - owns the full response lifecycle.
 * @returns a `WebRoute` for `ctx.webServer.register`.
 */
export function pageRoute(path, handler) {
	return { kind: "exact", path, auth: PAGE_ROUTE_AUTH, handler };
}
