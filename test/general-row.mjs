/**
 * The General settings row receives NO props from the slot owner: unlike a
 * configForms page, it must read and write the switch file through its own
 * cache. These tests drive the row exactly that way — no values/path props, a
 * stubbed fetch for the Host route — and verify the load, error and write paths.
 */

import { readFileSync } from 'node:fs';
let pass = 0; let fail = 0;
const check = (n, ok) => { if (ok) { pass += 1; console.log('  ok  ' + n); } else { fail += 1; console.log('  FAIL ' + n); } };

let hooks = [];
let index = 0;
let effects = [];
const React = {
  createElement: (type, props, ...children) => {
    const flat = children.flat();
    return { type, props: props ?? {}, children: flat };
  },
  Fragment: 'Fragment',
  useState(init) {
    const slot = index++;
    if (!(slot in hooks)) hooks[slot] = typeof init === 'function' ? init() : init;
    return [hooks[slot], (next) => { hooks[slot] = typeof next === 'function' ? next(hooks[slot]) : next; }];
  },
  useEffect(fn) { effects.push(fn); },
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useRef: (v) => ({ current: v }),
};
// Keep one hook frame for the row across renders (a click must persist). The
// child `FeaturesSection` is rendered by flatten with its own frame; it has no
// state of its own beyond a failedField flag, so a fresh frame is fine there.
const renderRow = (props, fresh) => {
  if (fresh) hooks = [];
  index = 0; effects = [];
  return [GeneralKitRow(props)];
};
const runEffects = () => { const list = effects; effects = []; for (const fn of list) fn(); };
const flush = async () => { runEffects(); for (let i = 0; i < 8; i++) await Promise.resolve(); };
const walk = (node, out = [], depth = 0) => {
  if (node === null || node === undefined || depth > 10) return out;
  if (Array.isArray(node)) { for (const n of node) walk(n, out, depth); return out; }
  if (typeof node !== 'object') { out.push(String(node)); return out; }
  if (typeof node.type === 'function' && node.type !== GeneralKitRow) {
    // A child component: render it with its own frame, preserving the parent's.
    const savedHooks = hooks; const savedIndex = index; const savedEffects = effects;
    hooks = []; index = 0; effects = [];
    walk(node.type(node.props), out, depth + 1);
    hooks = savedHooks; index = savedIndex; effects = savedEffects;
    return out;
  }
  out.push(node);
  walk(node.children, out, depth + 1);
  return out;
};
const find = (root, type) => walk(root).find((n) => typeof n === 'object' && n.type === type);
const switches = (root) => walk(root).filter((n) => typeof n === 'object' && n.type === 'Switch');
const text = (root) => walk(root).filter((n) => typeof n === 'string').join(' ');

let captured = null;
globalThis.window = { __ModuleLoader__: { load: (spec) => { captured = spec; } } };
new Function('window', readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'))(globalThis.window);
const mod = captured.factory((id) => id === 'react' ? React : { Switch: 'Switch', Button: 'Button' });
const { GeneralKitRow, resetSwitchCache } = mod.__test;
const t = (key) => key;

// --- loading with no props from the slot --------------------------------
{
  resetSwitchCache();
  globalThis.fetch = async () => ({ ok: true, json: async () => ({
    path: '/h/config.yaml', values: { customLogo: false }, errors: [],
  }) });
  const closed = renderRow({ t }, true);
  check('starts collapsed', find(closed, 'button').props['aria-expanded'] === false);
  check('collapsed row has no switches', switches(closed).length === 0);
  find(closed, 'button').props.onClick();
  const opened = renderRow({ t }, false);
  check('header expands on click', find(opened, 'button').props['aria-expanded'] === true);
  check('the loading hint shows while the cache is empty', text(opened).includes('loadingHint'));
  await flush();
  await flush();
  const loaded = renderRow({ t }, false);
  check('switches appear once the cache has data', switches(loaded).length === 6);
  const states = Object.fromEntries(switches(loaded).map((s) => [s.props.label, s.props.checked]));
  check('a switch off in the file reads off', states['feature.customLogo.label'] === false);
  check('the file path is shown', text(loaded).includes('/h/config.yaml'));
  find(loaded, 'button').props.onClick();
  check('collapses again', switches(renderRow({ t }, false)).length === 0);
}

// --- flipping a switch writes through the Host route --------------------
{
  resetSwitchCache();
  const posts = [];
  globalThis.fetch = async (url, init) => {
    if (init?.method === 'POST') {
      posts.push({ url, body: JSON.parse(init.body) });
      return { ok: true, json: async () => ({ path: '/h/config.yaml', values: { customLogo: false }, errors: [] }) };
    }
    return { ok: true, json: async () => ({ path: '/h/config.yaml', values: { customLogo: false }, errors: [] }) };
  };
  const closed = renderRow({ t }, true);
  find(closed, 'button').props.onClick();
  renderRow({ t }, false);
  await flush();
  await flush();
  const opened = renderRow({ t }, false);
  const logo = switches(opened).find((s) => s.props.label === 'feature.customLogo.label');
  logo.props.onChange(true);
  await flush();
  check('a flip POSTs to the switches route',
    posts.some((p) => p.url === '/dsh-pocket-kit/switches' && p.body.customLogo === true));
}

// --- a parse error from the file is shown -------------------------------
{
  resetSwitchCache();
  globalThis.fetch = async () => ({ ok: true, json: async () => ({
    path: '/h/config.yaml', values: {}, errors: ['/h/config.yaml: bad yaml'],
  }) });
  const closed = renderRow({ t }, true);
  find(closed, 'button').props.onClick();
  renderRow({ t }, false);
  await flush();
  await flush();
  const opened = renderRow({ t }, false);
  check('parse errors are visible in the row', text(opened).includes('/h/config.yaml: bad yaml'));
}

console.log('');
console.log(fail === 0 ? 'PASS ' + pass : 'FAILED ' + fail + ' of ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);
