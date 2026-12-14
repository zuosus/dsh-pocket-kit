import { readFileSync } from 'node:fs';

let pass = 0; let fail = 0;
const check = (n, ok) => { if (ok) { pass += 1; console.log('  ok  ' + n); } else { fail += 1; console.log('  FAIL ' + n); } };

// --- a small DOM stand-in -------------------------------------------------
// The count is painted into rows this package does not own, so the decorator
// must be testable without a browser: enough Element behaviour to place, update
// and remove one span, and enough selector support to find the rows back.
/**
 * A live HTMLCollection stand-in: array-like and iterable, but with no
 * `indexOf`, which is the shape that bit the decorator once already.
 * @param nodes - the children to expose.
 * @returns the collection view.
 */
function collection(nodes) {
  const view = { length: nodes.length, item: (i) => nodes[i] ?? null };
  nodes.forEach((child, i) => { view[i] = child; });
  view[Symbol.iterator] = () => nodes[Symbol.iterator]();
  return view;
}

function el(tag, attrs = {}) {
  const node = {
    tagName: tag.toUpperCase(),
    attributes: { ...attrs },
    _kids: [],
    parentNode: null,
    style: {},
    textContent: '',
    // React's DOM prop is `className`; the decorator identifies the title cell
    // and the hover strip by it, so the stand-in must expose both names.
    className: attrs.class ?? attrs.className ?? '',
  };
  Object.defineProperty(node, 'children', { get: () => collection(node._kids) });
  // The decorator builds its span from the row's own document, exactly as a
  // browser would, so the stand-in has to answer that too.
  node.ownerDocument = { createElement: (name) => el(name) };
  node.getAttribute = (name) => (Object.hasOwn(node.attributes, name) ? node.attributes[name] : null);
  node.setAttribute = (name, value) => { node.attributes[name] = String(value); };
  node.removeAttribute = (name) => { delete node.attributes[name]; };
  node.appendChild = (child) => {
    child.parentNode = node;
    node._kids.push(child);
    return child;
  };
  node.insertBefore = (child, before) => {
    const at = before === null ? node._kids.length : node._kids.indexOf(before);
    if (at < 0) throw new Error('insertBefore: node is not a child');
    child.parentNode = node;
    node._kids.splice(at, 0, child);
    return child;
  };
  node.remove = () => {
    const parent = node.parentNode;
    if (parent === null) return;
    const at = parent._kids.indexOf(node);
    if (at >= 0) parent._kids.splice(at, 1);
    node.parentNode = null;
  };
  Object.defineProperty(node, 'lastElementChild', { get: () => node._kids.at(-1) ?? null });
  node.querySelectorAll = (selector) => {
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (matches(c, selector)) out.push(c); walk(c); } };
    walk(node);
    return out;
  };
  node.querySelector = (selector) => node.querySelectorAll(selector)[0] ?? null;
  return node;
}

/** Support only the two selector shapes the decorator uses. */
function matches(node, selector) {
  const m = /^\[([\w-]+)(\^=)?"?(.*?)"?\]$/.exec(selector);
  if (m === null) throw new Error('unsupported selector: ' + selector);
  const [, name, prefix, value] = m;
  const own = node.getAttribute(name);
  if (own === null) return false;
  return prefix === undefined ? true : own.startsWith(value);
}

/** A Workspace header row exactly as ui-workspace renders one. */
function workspaceRow(workspaceId) {
  const row = el('div', { 'data-row-key': 'workspace:' + workspaceId, role: 'treeitem' });
  row.appendChild(el('span', { class: 'slot folder' }));        // folder slot
  row.appendChild(el('span', { class: 'slot chevron' }));       // chevron slot
  row.appendChild(el('span', { class: 'projectText' }));        // title cell
  if (workspaceId !== '') row.appendChild(el('span', { class: 'rowActions' }));
  return row;
}

// --- load the bundle ------------------------------------------------------
const React = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  Fragment: 'Fragment',
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useRef: (v) => ({ current: v }),
};
let captured = null;
globalThis.window = { __ModuleLoader__: { load: (spec) => { captured = spec; } } };
globalThis.fetch = async () => ({ ok: true, json: async () => ({ values: {}, path: '', errors: [] }) });
const req = (id) => (id === 'react' ? React : { Switch: 'Switch', Button: 'Button' });
new Function('window', readFileSync(new URL('../lib/client.js', import.meta.url).pathname, 'utf8'))(globalThis.window);
const mod = captured.factory(req);
const { countWorkspaceSessions, paintWorkspaceCounts, clearWorkspaceCounts, COUNT_ATTR } = mod.__test;
check('the decorator is exported for tests', typeof countWorkspaceSessions === 'function'
  && typeof paintWorkspaceCounts === 'function' && typeof clearWorkspaceCounts === 'function');
if (typeof countWorkspaceSessions !== 'function') {
  // Nothing below can run without the decorator; report the red state once
  // instead of throwing on the first call and hiding every other assertion.
  console.log('\nFAILED ' + (fail + 1) + ' of ' + (pass + fail + 1) + ' (decorator missing)');
  process.exit(1);
}

// --- counting -------------------------------------------------------------
const list = {
  ids: ['s1', 's2', 's3', 's4', 's5', 'blank'],
  byId: {
    s1: { id: 's1', running: true },
    s2: { id: 's2', running: false },
    s3: { id: 's3', running: false, origin: 'subagent' },
    s4: { id: 's4', running: false },
    s5: { id: 's5', running: false },
    blank: { id: 'blank', running: false, blank: true },
  },
};
const workspaces = [
  { workspaceId: 'w1', sessionIds: ['s1', 's2', 's3', 's4', 'blank', 'ghost'] },
  { workspaceId: 'w2', sessionIds: ['s4'] },
];
const archived = ['s4'];

const counts = countWorkspaceSessions(list, workspaces, archived, 'blank', undefined);
// w1 accounts s1 (running), s2, s3 (subagent), s4 (archived), blank (the
// current blank), and 'ghost' (not yet in the list). So:
//   running  = s1                              -> 1
//   unarchived (visible) = s1, s2, blank       -> 3
//   all (archived + unarchived) = plus s4      -> 4
check('subagents and Sessions the list has not delivered yet stay out of all three',
  counts.get('w1').unarchived === 3 && counts.get('w1').all === 4);
check('running sessions are the first number', counts.get('w1').active === 1);
check('an archived Session counts only toward the third number',
  counts.get('w1').all === counts.get('w1').unarchived + 1);
check('a Workspace whose only Session is archived reads 0/0/1',
  counts.get('w2').active === 0 && counts.get('w2').unarchived === 0 && counts.get('w2').all === 1);
check('a loose Session lands in the ungrouped bucket',
  counts.get('').active === 0 && counts.get('').unarchived === 1 && counts.get('').all === 1);
check('a Workspace with no sessions of its own is still listed', counts.has('w2'));

// The sidebar shows a blank row only for the Session on screen, so the count
// must follow: the same data with no current Session loses that member.
const noCurrent = countWorkspaceSessions(list, workspaces, archived, undefined, undefined);
check('a blank that is not the current Session is not counted in any slot',
  noCurrent.get('w1').unarchived === 2 && noCurrent.get('w1').all === 3);

// The status table is the source the row dots render from; it outranks the
// list summary, so a Session the Host says stopped is not counted as running.
const statuses = new Map([['s1', { running: false }], ['s2', { running: true }]]);
check('the status table outranks the list summary',
  countWorkspaceSessions(list, workspaces, archived, 'blank', statuses).get('w1').active === 1);

// --- painting -------------------------------------------------------------
const root = el('div');
const row1 = workspaceRow('w1');
const row2 = workspaceRow('w2');
const rowLoose = workspaceRow('');
root.appendChild(row1); root.appendChild(row2); root.appendChild(rowLoose);

const hint = (active, unarchived, all) => active + ' running, ' + unarchived + ' unarchived, ' + all + ' total';
const painted = paintWorkspaceCounts(root, counts, hint);
const span1 = row1.querySelector('[' + COUNT_ATTR + ']');
check('a count is painted on every row with an eligible Session', painted === 3 && span1 !== null);
check('the text is the dim x/y/z the row is missing', span1.textContent === '1/3/4');
check('the span is marked so a repaint finds it back', span1.getAttribute(COUNT_ATTR) === '1');
check('the span explains itself on hover', span1.getAttribute('title') === '1 running, 3 unarchived, 4 total');
check('the count sits before the hover-only action strip, not after it',
  Array.from(row1.children).indexOf(span1) === 3 && row1.children.length === 5);
check('an archived-only Workspace still shows 0/0/1', row2.querySelector('[' + COUNT_ATTR + ']')?.textContent === '0/0/1');
check('the ungrouped bucket is counted too', rowLoose.querySelector('[' + COUNT_ATTR + ']')?.textContent === '0/1/1');
check('without an action strip the count still trails the title',
  Array.from(rowLoose.children).indexOf(rowLoose.querySelector('[' + COUNT_ATTR + ']')) === 3
  && Array.from(rowLoose.children)[2].className === 'projectText');

// ui-workspace is a CSS-Module consumer, so the classes the shell actually
// renders are not the bare local names. DSH 0.2.2-rc.2 changed the compiled
// format from `_<local>_<hash>` to `<hash>_<local>`; a whole-token match found
// neither, and the count silently fell through to the end of the row — behind
// the hover-only strip, i.e. the exact slide-on-hover the anchor exists to
// prevent. Paint into both real formats and into the old one.
for (const [label, projectTextClass, rowActionsClass] of [
  ['<hash>_<local>', 'JoiKIa_projectText', 'JoiKIa_rowActions'],
  ['_<local>_<hash>', '_projectText_ab12cd', '_rowActions_ab12cd'],
]) {
  const root2 = el('div');
  const hashed = el('div', { 'data-row-key': 'workspace:w1', role: 'treeitem' });
  hashed.appendChild(el('span', { class: 'slot folder' }));
  hashed.appendChild(el('span', { class: 'slot chevron' }));
  hashed.appendChild(el('span', { class: projectTextClass }));
  hashed.appendChild(el('span', { class: rowActionsClass }));
  root2.appendChild(hashed);
  paintWorkspaceCounts(root2, counts, hint);
  const span = hashed.querySelector('[' + COUNT_ATTR + ']');
  check('a CSS-Module row in the ' + label + ' format keeps the count ahead of the actions strip',
    span !== null && Array.from(hashed.children).indexOf(span) === 3);
}

// A repaint on a MutationObserver-driven change must not stack spans.
const later = countWorkspaceSessions(
  { ...list, byId: { ...list.byId, s2: { id: 's2', running: true } } },
  workspaces, archived, 'blank', undefined,
);
const repainted = paintWorkspaceCounts(root, later, hint);
check('a repaint updates the number in place',
  row1.querySelector('[' + COUNT_ATTR + ']')?.textContent === '2/3/4'
  && row1.querySelectorAll('[' + COUNT_ATTR + ']').length === 1 && repainted === 3);

// Archiving a running session moves it from the first/second slot to the third
// without changing `all`.
const archivedNow = countWorkspaceSessions(
  list, workspaces, [...archived, 's1'], 'blank', undefined,
);
check('archiving a running session moves it out of running and unarchived but keeps all',
  archivedNow.get('w1').active === 0 && archivedNow.get('w1').unarchived === 2
  && archivedNow.get('w1').all === 4);

// Rows come and go (collapse, filter, workspace deleted); a stale span must not
// outlive the count it described. Withdraw w2 by giving it no eligible sessions
// in a fresh snapshot, exactly what countWorkspaceSessions returns for it.
const shrunk = countWorkspaceSessions(
  list,
  [{ workspaceId: 'w1', sessionIds: ['s1', 's2', 's4'] }, { workspaceId: 'w2', sessionIds: [] }],
  archived, 'blank', undefined,
);
check('a span whose Workspace has nothing to show is withdrawn',
  paintWorkspaceCounts(root, shrunk, hint) === 2
  && row2.querySelector('[' + COUNT_ATTR + ']') === null);
check('clearing removes every span', clearWorkspaceCounts(root) === 2
  && root.querySelectorAll('[' + COUNT_ATTR + ']').length === 0);
check('painting an empty tree is a no-op', paintWorkspaceCounts(el('div'), counts, hint) === 0
  && clearWorkspaceCounts(el('div')) === 0);

// --- switch and copy ------------------------------------------------------
const ids = mod.FEATURES.map((f) => f.id).join(',');
check('the switch is on the Settings page in order', ids === 'customLogo,workspaceCounts,inputRecovery,deleteSession,telemetry');
const feature = mod.FEATURES.find((f) => f.id === 'workspaceCounts');
check('its copy keys are namespaced like the others',
  feature?.label === 'feature.workspaceCounts.label' && feature?.description === 'feature.workspaceCounts.description');
check('it is live, not restart-scoped', feature?.restart !== true);
check('it defaults on', feature?.defaultOn !== false);

const dicts = mod.__test.dictionaries;
check('both dictionaries carry its copy', dicts !== undefined
  && ['zh', 'en'].every((lang) => Object.hasOwn(dicts[lang], 'feature.workspaceCounts.label')
    && Object.hasOwn(dicts[lang], 'feature.workspaceCounts.description')
    && Object.hasOwn(dicts[lang], 'feature.workspaceCounts.hint')));
check('the hint interpolates all three numbers',
  ['{active}', '{unarchived}', '{all}'].every((k) => dicts?.zh?.['feature.workspaceCounts.hint']?.includes(k) === true)
  && ['{active}', '{unarchived}', '{all}'].every((k) => dicts?.en?.['feature.workspaceCounts.hint']?.includes(k) === true));

// The stylesheet must carry the dim styling, since a bare <span> would render
// in the row's primary ink and shout instead of recede.
const css = mod.__test.CSS;
check('the count is styled to recede', typeof css === 'string' && css.includes('.pbp-ws-count')
  && css.includes('var(--dsw-alias-label-tertiary)') && css.includes('tabular-nums'));

// --- without a page -------------------------------------------------------
// The bundle also loads in a composition with no DOM (the node tests above);
// installing must then do nothing rather than throw the whole plugin out.
const registrations = [];
const ctx = {
  effect(fn) { return fn(); },
  slots: {
    inject(seat, body) { registrations.push(seat); return body(); },
    register(spec, Component) { registrations.push({ ...spec, Component }); return () => {}; },
  },
  locale: { register() { return () => {}; }, bind() { return (key) => key; } },
  configForms: {
    get() { return { getSnapshot: () => ({ value: {} }), set: async () => true }; },
    whileServed(namespaces, body) { return body(); },
  },
};
let threw = null;
try { mod.apply(ctx); } catch (error) { threw = error; }
check('apply() survives a composition with no document', threw === null);

console.log('');
console.log(fail === 0 ? 'PASS ' + pass : 'FAILED ' + fail + ' of ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);
