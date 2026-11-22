/**
 * Feature registry for the `dsh-pocket-kit` collection.
 *
 * Every small feature this package ships is one module in this directory plus
 * one row in {@link FEATURES}. The Settings page (Client half) and the Host
 * `apply` both read the same ids, so a feature can never be installed without
 * a switch and a switch can never point at nothing.
 *
 * Each feature gets its own boolean in the Host Config (named after its id,
 * default true), so turning one off is a normal preference edit rather than a
 * patch edit.
 *
 * @module dsh-pocket-kit/features
 */

import { applyCustomLogo } from "./custom-logo.js";
import { applyDeleteSession } from "./delete-session.js";
import { applyInputRecovery } from "./input-recovery.js";
import { applyPinBrowsePicker } from "./pin-browse-picker.js";
import { apply as applyTelemetry } from "./telemetry.js";

/**
 * @typedef {object} Feature
 * @property {string} id - Config key and Settings row identity.
 * @property {(ctx: unknown, enabled: () => boolean) => void} apply - Install the feature.
 */

/** Every feature, in Settings display order. */
export const FEATURES = [
	{
		id: "customLogo",
		apply: applyCustomLogo,
		/**
		 * Always installed: the route checks the switch per request so it can be
		 * flipped live in Settings. If a boot with the switch off skipped the
		 * install, toggling it on would leave <img src="/logo"> hitting a 404 and
		 * falling back to the native mark until DSH restarted.
		 */
		always: true,
	},
	{
		id: "pinBrowsePicker",
		apply: applyPinBrowsePicker,
		/** Always installed: toggling off must actively swap the picker rows. */
		always: true,
	},
	{
		id: "inputRecovery",
		apply: applyInputRecovery,
	},
	{
		id: "deleteSession",
		apply: applyDeleteSession,
		/**
		 * Off by default — the one opt-in feature here, because permanent deletion
		 * has no undo — and always installed: the route answers 404 while the
		 * switch is off, so an enabled-but-unwired page never hits a 404 from a
		 * route that was never registered (the bug the logo route once had).
		 * The Settings row is restart-scoped like `pinBrowsePicker`: the Host half
		 * of a plugin is loaded at boot, so the change applies after a restart.
		 */
		defaultOn: false,
		always: true,
	},
	{
		id: "telemetry",
		apply: applyTelemetry,
	},
];