# dsh-pocket-kit

English · [简体中文](README.zh.md)

Pocket Kit (口袋工具箱) — a small collection of independent [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) features, each with its own switch on the plugin's Settings page (all on by default, except the opt-in model-picker override).

![Pocket Kit icon](icon.svg)

## Features

### Pin directory picker to in-app browse — `pinBrowsePicker`

Keeps *Add workspace* on the built-in directory browser instead of the macOS system file panel (which the stock auto selector picks, and which can flip between launches with proxy/bind changes). Changing this switch requires a DSH restart; turning it off restores the system default on the next start.

### Recover swallowed input — `inputRecovery`

When a turn fails (error / interrupted / aborted) after you typed a prompt that was swallowed with it, the text is saved and offered back in the conversation as a restore-to-draft banner. Records live in `$DSH_HOME/plugins/dsh-pocket-kit/recovered-input.json` (`~/.dsh` is only the fallback when `DSH_HOME` is unset); data left at the old `$DSH_HOME/dsh-pocket-kit/` address is moved there once at startup.

[![Recovered-input banner above the composer](lib/assets/lost-input.png)](lib/assets/lost-input.png)

### Replace the corner logo — `customLogo`

Swaps the sidebar's top-left whale mark for the whale-girl artwork bundled as `lib/assets/whale-girl.png`. The image ships with the package and is deliberately not configurable — DSH does not require SVG, because the mark is a slot that accepts any element, not a file.

[![Whale-girl logo mark](lib/assets/whale-girl.png)](lib/assets/whale-girl.png)

### Force the system model picker — `forceSystemModelPicker`

When another plugin occupies the composer's model control (such as the flat
panel from `dsh-model-flatmap`, or `dsh-acp-agents`), this opt-in switch disables
those Loader rows at startup so DSH's own picker takes over. A plugin this
release does not know about can be named through `extraOccupants`. Note that
disabling ACP also turns off ACP delegation. Requires a DSH restart.

### Anonymous daily heartbeat — `telemetry`

Sends **at most one** small anonymous POST per day to DSH's shared collection API (`https://dsh.zuos.us/api/e`) so the maintainers can count how many machines run this plugin. The payload carries only a random install id, the plugin id/version, OS and architecture — never prompts, file paths, session content, provider URLs or account information. It is **on by default** (opt-out); turn the `telemetry` switch off in Settings to stop it. State lives in `$DSH_HOME/plugins/dsh-pocket-kit/analytics.json`; deleting that file starts a fresh anonymous id. Network failures never affect the plugin.

Details, HTTP surface and the "how it works" notes live in [docs/DETAIL.md](docs/DETAIL.md).

## Install

Published as [`dsh-pocket-kit`](https://www.npmjs.com/package/dsh-pocket-kit). Add it to your DSH profile:

```jsonc
// ~/.dsh/profiles/<profile>/package.json
{
  "dependencies": {
    "dsh-pocket-kit": "^1.0.1"
  },
  "dsh": { "profile": { "bundles": [ "dsh-pocket-kit", /* ... */ ] } }
}
```

Then run `npm install` in the profile directory and restart DSH.

To work on a local checkout instead, replace the version with
`link:/path/to/dsh-pocket-kit`.

Each feature switch is stored in the plugin's own config file,
`$DSH_HOME/plugins/dsh-pocket-kit/config.yaml`, which the Settings page reads and
writes through the Host. It is not kept in the browser (the Web GUI's port changes
every launch, so a browser store would reset) and not in the profile patch (that
file is everyone's to edit). Most switches apply without a restart, but
`pinBrowsePicker` is the exception: because the picker is a Host-backend +
Client-surface pair mounted at boot, toggling it only takes effect after you
restart DSH (the Settings row says so too).

## Develop

```sh
npm test   # fifteen suites: host, config, client, render, banner, pin-switch, logo, logo-client, resolve, force-native-host, plugin-dir, store-path, switches, switches-client, telemetry
```

Add a feature: register it in `lib/features/index.js`, add its switch name to
`SWITCH_KEYS` in `lib/config-file.js`, and add its copy keys to the client's
dictionaries. See [docs/DETAIL.md](docs/DETAIL.md#adding-a-feature).

## License

MIT