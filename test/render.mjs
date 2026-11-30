import { readFileSync } from 'node:fs';
let pass = 0; let fail = 0;
const check = (n, ok) => { if (ok) { pass += 1; console.log('  ok  ' + n); } else { fail += 1; console.log('  FAIL ' + n); } };

// A tiny React stand-in. Hooks hold real state, and nested function
// components are expanded, so one render yields the full element tree.
let hookIndex = 0;
let hookStore = [];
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
    // A nested component: render it in its own hook frame and descend.
    const saved = [hookIndex, hookStore];
    hookIndex = 0;
    hookStore = [];
    const rendered = node.type(node.props);
    [hookIndex, hookStore] = saved;
    return flatten(rendered, out, depth + 1);
  }
  out.push(node);
  flatten(node.children, out, depth + 1);
  return out;
};
const render = (Component, props) => { hookIndex = 0; hookStore = []; return flatten(Component(props)); };
// A collapsible row keeps state between clicks. Reuse the same outer hook
// frame so a click on the header followed by another render sees it.
const renderWithHooks = (Component, props, slots) => { hookIndex = 0; hookStore = slots; return flatten(Component(props)); };
const textOf = (nodes) => nodes.filter((n) => typeof n === 'string').join(' ');
const typesOf = (nodes) => nodes.filter((n) => typeof n === 'object').map((n) => n.type);
const findType = (nodes, type) => nodes.find((n) => typeof n === 'object' && n.type === type);

let captured = null;
globalThis.window = { __ModuleLoader__: { load: (spec) => { captured = spec; } } };
globalThis.fetch = async () => ({ ok: true, json: async () => ({ items: [] }) });
const req = (id) => id === 'react' ? React : { Switch: 'Switch', Button: 'Button' };
new Function('window', readFileSync(new URL('../lib/client.js', import.meta.url).pathname, 'utf8'))(globalThis.window);
const mod = captured.factory(req);
const { FeaturesSection, FeatureRow, GeneralKitRow, RecoveryBanner } = mod.__test;
const t = (k, p) => p?.reason ? k + ':' + p.reason : k;

// --- Settings page -----------------------------------------------------
const section = render(FeaturesSection, {
  useConfig: (sel) => sel({ status: 'ready', writable: true, value: { inputRecovery: true } }),
  setField: async () => true,
  t,
});
const sectionText = textOf(section);
check('page title', sectionText.includes('page.title'));
check('page intro', sectionText.includes('page.intro'));
check('feature label', sectionText.includes('feature.inputRecovery.label'));
check('feature description', sectionText.includes('feature.inputRecovery.description'));
check('force-system copy is gone from the page', sectionText.includes('feature.forceSystemModelPicker.label') === false && sectionText.includes('feature.forceSystemModelPicker.description') === false);
check('pin switch still shows the restart hint', sectionText.includes('restartHint'));
// Exactly the picker and the delete switch are restart-scoped. Check the
// metadata that drives the hint, since both hints render the same key and a
// rendered-text assertion cannot tell which rows produced it.
const restartIds = mod.FEATURES.filter((f) => f.restart === true).map((f) => f.id).sort().join(',');
check('both restart-scoped switches show the hint', restartIds === 'deleteSession,pinBrowsePicker');
check('six switch rows', typesOf(section).filter((x) => x === 'Switch').length === 6);
// Every default-on feature starts on; `deleteSession` is the one opt-in switch,
// so it starts OFF even when the values object says nothing about it.
const starts = Object.fromEntries(flatten(section)
  .filter((n) => typeof n === 'object' && n.type === 'Switch')
  .map((s) => [s.props.label, s.props.checked]));
check('every default-on switch starts on', Object.entries(starts)
  .filter(([label]) => label !== 'feature.deleteSession.label')
  .every(([, checked]) => checked === true));
check('the opt-in delete switch starts off', starts['feature.deleteSession.label'] === false);
check('the opt-in switch explains itself', sectionText.includes('feature.deleteSession.description'));

// Every default-on switch, turned off from the Config, must read as off. Built
// from the feature list, so a new switch cannot slip past this fixture by being
// absent from a hand-written values object.
const offValues = Object.fromEntries(
  mod.FEATURES.filter((f) => f.defaultOn !== false).map((f) => [f.id, false]),
);
const offSection = render(FeaturesSection, {
  useConfig: (sel) => sel({ status: 'ready', writable: true, value: offValues }),
  setField: async () => true,
  t,
});
check('both switches follow config off', flatten(offSection).filter((n) => typeof n === 'object' && n.type === 'Switch').every((s) => s.props.checked === false));

const readOnlySection = render(FeaturesSection, {
  useConfig: (sel) => sel({ status: 'ready', writable: false, value: { inputRecovery: true } }),
  setField: async () => true,
  t,
});
check('read-only config disables the switch', findType(readOnlySection, 'Switch')?.props.disabled === true);

// --- the collapsible General row ---------------------------------------
// Unlike a standalone page, the row starts CLOSED: it is one line among the
// other General preferences, so six switches must not push them off-screen.
// The header is a full-width button with a chevron; the file hint lives in
// the expanded body and only shows when the file has a path.
const generalHooks = [];
const generalClosed = renderWithHooks(GeneralKitRow, { t, values: { inputRecovery: true }, onWrite: async () => true }, generalHooks);
const generalClosedText = textOf(generalClosed);
check('General row shows its title collapsed', generalClosedText.includes('general.title'));
check('General row collapsed by default', typesOf(generalClosed).filter((x) => x === 'Switch').length === 0);
const header = generalClosed.find((n) => typeof n === 'object' && n.type === 'button');
check('General row has a header button', header !== undefined);
check('General row header is collapsed to assistive tech', header?.props['aria-expanded'] === false);
check('General row header has a label', typeof header?.props['aria-label'] === 'string');
// Expand the row by invoking the header's onClick, then render again with the
// same hook frame so useState sees the updated value.
header?.props.onClick?.();
const generalOpen = renderWithHooks(GeneralKitRow, { t, values: { inputRecovery: true }, onWrite: async () => true }, generalHooks);
const generalOpenText = textOf(generalOpen);
const headerOpen = generalOpen.find((n) => typeof n === 'object' && n.type === 'button');
check('General row header expands on click', headerOpen?.props['aria-expanded'] === true);
check('expanded row shows all six switches', typesOf(generalOpen).filter((x) => x === 'Switch').length === 6);
check('expanded row shows the intro', generalOpenText.includes('page.intro'));
check('expanded row shows the file hint', generalOpenText.includes('fileHint'));
check('General row does not render a second page title', generalOpenText.includes('page.title') === false);
check('expanded row keeps the restart hints', generalOpenText.includes('restartHint'));
headerOpen?.props.onClick?.();
const generalReclosed = renderWithHooks(GeneralKitRow, { t, values: {}, onWrite: async () => true }, generalHooks);
check('General row collapses again', typesOf(generalReclosed).filter((x) => x === 'Switch').length === 0);

// --- rows --------------------------------------------------------------
const row = render(FeatureRow, { title: 'T', description: 'D', checked: true, disabled: false, failed: false, onChange: () => {}, t });
const restartRow = render(FeatureRow, {
  title: 't', description: 'd', checked: true, disabled: false, failed: false,
  hintKey: 'restartHint', onChange: () => {}, t,
});
check('a row with a hint shows it', JSON.stringify(restartRow).includes('restartHint'));
const plainRow = render(FeatureRow, {
  title: 't', description: 'd', checked: true, disabled: false, failed: false,
  onChange: () => {}, t,
});
check('other rows show no hint', !JSON.stringify(plainRow).includes('restartHint'));
check('row switch labelled', findType(row, 'Switch')?.props.label === 'T');
check('row switch has onChange', typeof findType(row, 'Switch')?.props.onChange === 'function');
const failedRow = render(FeatureRow, { title: 'T', description: 'D', checked: true, disabled: false, failed: true, onChange: () => {}, t });
check('failed row surfaces the error', textOf(failedRow).includes('saveFailed'));

// --- recovery banner ---------------------------------------------------
check('no records renders nothing', render(RecoveryBanner, { sessionId: 's1', inputActions: {}, enabled: true, t }).length === 0);
check('disabled feature renders nothing', render(RecoveryBanner, { sessionId: 's1', inputActions: {}, enabled: false, t }).length === 0);
const glyph = mod.__test.KitNavIcon({ size: 16 });
check('nav glyph is an svg', glyph.type === 'svg');
check('nav glyph uses currentColor', glyph.props.stroke === 'currentColor');
check('nav glyph has toolbox paths', glyph.children.length === 4);


// --- populated banner --------------------------------------------------
const records = [{ id: 'a:1:m', sessionId: 's1', turn: 1, text: 'the swallowed prompt', reason: 'scope.tools.presentAs is not a function', at: 1 }];
globalThis.fetch = async (url) => String(url).includes('/ack')
  ? { ok: true, json: async () => ({ ok: true }) }
  : { ok: true, json: async () => ({ items: records }) };

// The banner reads through an effect, which the stand-in does not run; drive
// the exported helper directly to prove the Host route round-trip.
const items = await mod.fetchRecovered('s1');
check('helper returns the record', items.length === 1 && items[0].text === 'the swallowed prompt');
check('reason reaches the copy key', t('recovery.reason', { reason: items[0].reason }).includes('scope.tools.presentAs'));

console.log('');
console.log(fail === 0 ? 'PASS ' + pass : 'FAILED ' + fail + ' of ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);