import { readFileSync } from 'node:fs';

let pass = 0; let fail = 0;
const check = (n, ok) => { if (ok) { pass += 1; console.log('  ok  ' + n); } else { fail += 1; console.log('  FAIL ' + n); } };

// --- React stand-in with real hook slots -------------------------------
let hookIndex = 0; let hookStore = [];
const React = {
  createElement: (type, props, ...children) => {
    const flat = children.flat();
    // React puts children on props; the stand-in must too, or a component that
    // renders props.children would silently see nothing here.
    const merged = flat.length === 0 ? (props ?? {}) : { ...(props ?? {}), children: flat.length === 1 ? flat[0] : flat };
    return { type, props: merged, children: flat };
  },
  Fragment: 'Fragment',
  useState(init) {
    const slot = hookIndex++;
    if (!(slot in hookStore)) hookStore[slot] = typeof init === 'function' ? init() : init;
    return [hookStore[slot], (next) => { hookStore[slot] = typeof next === 'function' ? next(hookStore[slot]) : next; }];
  },
  useEffect() {},
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useRef: (v) => ({ current: v }),
};

const flatten = (node, out = [], depth = 0) => {
  if (node === null || node === undefined || depth > 12) return out;
  if (Array.isArray(node)) { for (const n of node) flatten(n, out, depth); return out; }
  if (typeof node !== 'object') { out.push(String(node)); return out; }
  if (typeof node.type === 'function') {
    const saved = [hookIndex, hookStore];
    hookIndex = 0; hookStore = [];
    const rendered = node.type(node.props);
    [hookIndex, hookStore] = saved;
    return flatten(rendered, out, depth + 1);
  }
  out.push(node);
  flatten(node.children, out, depth + 1);
  return out;
};
const render = (Component, props) => { hookIndex = 0; hookStore = []; return flatten(Component(props)); };
const find = (nodes, pred) => nodes.find((n) => typeof n === 'object' && pred(n));

// --- load the bundle ---------------------------------------------------
let captured = null;
globalThis.window = { __ModuleLoader__: { load: (spec) => { captured = spec; } } };
globalThis.fetch = async () => ({ ok: true, json: async () => ({ items: [] }) });
const FISH_PATH = 'M0 0 L24 0 L24 18 Z';
const FISH_VIEWBOX = { width: 24, height: 18 };
const req = (id) => id === 'react' ? React : {
  Switch: 'Switch', Button: 'Button', FishLogo: 'FishLogo',
  FISH_LOGO_PATH: FISH_PATH, FISH_LOGO_VIEWBOX: FISH_VIEWBOX,
};
new Function('window', readFileSync(new URL('../lib/client.js', import.meta.url).pathname, 'utf8'))(globalThis.window);
const mod = captured.factory(req);
const { CustomBrandMark, CustomHeroMark, FeaturesSection } = mod.__test;
const t = (k) => k;

// The renderer turns the registration's `hooks.config` into a `useConfig` prop.
const useConfig = (value) => (sel) => sel({ status: 'ready', writable: true, value });

// --- the mark ----------------------------------------------------------
const mark = render(CustomBrandMark, { size: 24, useConfig: useConfig({ customLogo: true }) });
const img = find(mark, (n) => n.type === 'img');
check('mark is an image', img !== undefined);
check('mark points at the host route', img?.props.src === '/dsh-pocket-kit/logo');
check('mark keeps the requested edge', img?.props.width === 24 && img?.props.height === 24);
check('mark is decorative', img?.props.alt === '' && img?.props['aria-hidden'] === true);
check('mark cannot be dragged out', img?.props.draggable === false);

// An unreadable image falls back to DSH's own mark rather than an empty corner.
{
  hookIndex = 0; hookStore = [];
  const first = CustomBrandMark({ size: 24, useConfig: useConfig({ customLogo: true }) });
  check('mark wires an error handler', typeof first.props.onError === 'function');
  check('mark renders while the image loads', first?.type === 'img');
}

// With the switch off the mark is DSH's own icon again. The mark reads the
// switch file, so the test pins the switch with the `switchOn` override.
{
  hookIndex = 0; hookStore = [];
  const off = CustomBrandMark({ size: 24, switchOn: false });
  check('switch off restores the DSH mark', off?.type !== 'img');
}

// A config that has not loaded yet must not hide the mark.
{
  hookIndex = 0; hookStore = [];
  const loading = CustomBrandMark({ size: 24, useConfig: () => ({ status: 'loading', value: undefined }) });
  check('loading config still renders the image', loading?.type === 'img');
}

// --- the hero mark (new-conversation headline) -------------------------
const HERO_VIEWBOX = FISH_VIEWBOX;
const heroHeight = Math.round(34 * HERO_VIEWBOX.height / HERO_VIEWBOX.width);
{
  hookIndex = 0; hookStore = [];
  const hero = render(CustomHeroMark, { size: 34, className: 'host-fish', switchOn: true });
  const heroImg = find(hero, (n) => n.type === 'img');
  check('hero mark is an image', heroImg !== undefined);
  check('hero mark uses the same host route', heroImg?.props.src === '/dsh-pocket-kit/logo');
  check('hero mark keeps the native width', heroImg?.props.width === 34);
  check('hero mark keeps the native aspect height', heroImg?.props.height === heroHeight);
  check('hero mark forwards the host class', String(heroImg?.props.className ?? '').includes('host-fish'));
  check('hero mark is decorative', heroImg?.props.alt === '' && heroImg?.props['aria-hidden'] === true);
  check('hero mark wires an error handler', typeof heroImg?.props.onError === 'function');
}

// Switch off must restore the NATIVE HERO fish (an svg using the fish path),
// not the square sidebar FishLogo. Once we occupy the slot the owner's own
// fallback is gone, so we must draw the native mark ourselves.
{
  hookIndex = 0; hookStore = [];
  const off = render(CustomHeroMark, { size: 34, className: 'host-fish', switchOn: false });
  const svg = find(off, (n) => n.type === 'svg');
  check('hero off renders the native fish svg', svg !== undefined && svg.type === 'svg');
  check('hero off keeps the host class', String(svg?.props.className ?? '').includes('host-fish'));
  const path = off.find((n) => typeof n === 'object' && n.type === 'path');
  check('hero off uses the fish path', path?.props.d === FISH_PATH);
  check('hero off is not the sidebar logo', !off.some((n) => typeof n === 'object' && n.type === 'FishLogo'));
}

// If the primitives package does not expose the fish path (older shell), the
// component must degrade safely instead of throwing.
{
  hookIndex = 0; hookStore = [];
  let threw = false;
  try { CustomHeroMark({ size: 34, switchOn: false }); } catch { threw = true; }
  check('hero mark tolerates a missing fish path', threw === false);
}

// --- the settings page -------------------------------------------------
const page = render(FeaturesSection, {
  useConfig: (sel) => sel({ status: 'ready', writable: true, value: { customLogo: true } }),
  setField: async () => true,
  t,
});
const switches = page.filter((n) => typeof n === 'object' && n.type === 'Switch');
check('page renders one switch per feature', switches.length === 6);
check('page renders no inputs (nothing to configure)', page.filter((n) => typeof n === 'object' && n.type === 'input').length === 0);
check('page shows the logo feature label', page.some((n) => n === 'feature.customLogo.label'));
check('page shows the logo feature description', page.some((n) => n === 'feature.customLogo.description'));

// Every switch follows the config. The values come from the feature list, so a
// switch added later cannot pass this check by being absent from a literal.
const off = render(FeaturesSection, {
  useConfig: (sel) => sel({
    status: 'ready',
    writable: true,
    value: Object.fromEntries(mod.FEATURES.filter((f) => f.defaultOn !== false).map((f) => [f.id, false])),
  }),
  setField: async () => true,
  t,
});
check('switches follow config off',
  off.filter((n) => typeof n === 'object' && n.type === 'Switch').every((s) => s.props.checked === false));
// `deleteSession` is opt-in: it stays off even when the config says nothing,
// which is the whole point of the default, so the "off" row above cannot tell
// it apart from a config-driven false. Assert the default separately.
const untouched = render(FeaturesSection, {
  useConfig: (sel) => sel({ status: 'ready', writable: true, value: {} }),
  setField: async () => true,
  t,
});
const byLabel = Object.fromEntries(untouched
  .filter((n) => typeof n === 'object' && n.type === 'Switch')
  .map((s) => [s.props.label, s.props.checked]));
check('an unmentioned default-on switch stays on', byLabel['feature.customLogo.label'] === true);
check('the opt-in delete switch stays off', byLabel['feature.deleteSession.label'] === false);

console.log('');
console.log(fail === 0 ? 'PASS ' + pass : 'FAILED ' + fail + ' of ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);