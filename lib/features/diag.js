/**
 * TEMPORARY DIAGNOSTICS — delete before shipping (added 2026-11-23 to debug
 * the live "confirm dialog never opens" report; see DECISIONS entry DEC-007
 * for the outcome).
 *
 * `POST /dsh-pocket-kit/diag` appends one JSON line per client checkpoint to
 * `<plugin data dir>/diag.log`. The client posts from the exact places whose
 * live behavior is in question (slot-inject firing, register success/failure,
 * dialog mount, pending-request publish), so the first missing checkpoint
 * identifies the first state divergence.
 *
 * @module dsh-pocket-kit/features/diag
 */

import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { resolveConfigFile } from "../config-file.js";

/** Route that records one client diagnostic line. */
export const DIAG_ROUTE = "/dsh-pocket-kit/diag";

/** Install the diag route. Not gated by any switch: it is a debug aid. */
export function applyDiag(ctx) {
	ctx.inject(["webServer", "connection"], (child) => {
		child.effect(() => child.webServer.register({
			kind: "exact",
			path: DIAG_ROUTE,
			handler: async (req, res) => {
				const rejection = child.connection.requestRejection(req);
				if (rejection !== undefined) {
					res.statusCode = rejection;
					res.end();
					return;
				}
				if (req.method !== "POST") {
					res.statusCode = 405;
					res.end();
					return;
				}
				let body = "";
				let size = 0;
				await new Promise((resolve) => {
					req.on("data", (chunk) => { size += chunk.length; if (size < 8192) body += chunk; });
					req.on("end", resolve);
					req.on("error", resolve);
				});
				const line = (body === "" ? "{}" : body).replace(/\n/g, " ");
				try {
					const dir = dirname(resolveConfigFile());
					mkdirSync(dir, { recursive: true });
					appendFileSync(join(dir, "diag.log"), line + "\n");
				} catch (error) {
					ctx.logger?.warn?.("dsh-pocket-kit: diag write failed: " + String(error));
				}
				res.statusCode = 202;
				res.setHeader("content-type", "application/json");
				res.end("{}");
			},
		}), "dsh-pocket-kit: diag route");
	});
}
