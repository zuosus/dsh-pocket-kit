/**
 * The client half of the opt-in `deleteSession` feature: one red menu row on a
 * Session, a two-step confirmation dialog in the frame-wide overlay, and the
 * Host POST that does the actual deletion.
 *
 * Written before the implementation, following the repo's test-first rule: the
 * assertions below fail while no menu entry and no dialog exist, never on a
 * syntax error. `fetch` is stubbed, so nothing touches a real Host.
 */

import { readFileSync } from 'node:fs';

let pass = 0;
let fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('  ok  ' + name); }
  else { fail += 1; console.log('  FAIL ' + name); }
};

// --- React stand-in -----------------------------------------------------

let hookIndex = 0;
let hookStore = [];
const React = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
  Fragment: 'Fragment',
  useState(init) {
    const slot = hookIndex++;
    if (!(slot in hookStore)) hookStore[slot] = typeof init === 'function' ? init() : init;
    return [hookStore[slot], (next) => { hookStore[slot] = typeof next === 'function' ? next(hookStore[slot]) : next; }];
  },
  // Every hook kind consumes a slot, the way React's ledger does: a component
  // that gains or loses a hook between renders MUST diverge from the recorded
  // count. Stubs that skip counting would let a conditional-hook crash pass.
  useEffect() { hookIndex += 1; },
  useCallback: (fn) => { hookIndex += 1; return fn; },
  useMemo: (fn) => { hookIndex += 1; return fn(); },
  useRef: (value) => { if (hookIndex >= hookStore.length) hookStore[hookIndex] = { current: value }; return hookStore[hookIndex++]; },
};

const primitives = {
  Switch: 'Switch',
  Button: 'Button',
  Modal: 'Modal',
  IconTrashOutlineRegular: 'IconTrashOutlineRegular',
  FishLogo: 'FishLogo',
  FISH_LOGO_PATH: 'M0 0',
  FISH_LOGO_VIEWBOX: { width: 24, height: 18 },
};

const flatten = (node, out = [], depth = 0) => {
  if (node === null || node === undefined || depth > 14) return out;
  if (Array.isArray(node)) { for (const child of node) flatten(child, out, depth); return out; }
  if (typeof node !== 'object') { out.push(String(node)); return out; }
  if (typeof node.type === 'function') {
    const saved = [hookIndex, hookStore];
    hookIndex = 0;
    hookStore = [];
    const rendered = node.type(node.props);
    [hookIndex, hookStore] = saved;
    return flatten(rendered, out, depth + 1);
  }
  out.push(node);
  flatten(node.children, out, depth + 1);
  // `footer` and friends arrive as array props, not children.
  for (const value of Object.values(node.props ?? {})) {
    if (Array.isArray(value)) flatten(value, out, depth + 1);
  }
  return out;
};
const render = (component, props) => { hookIndex = 0; hookStore = []; return flatten(component(props)); };
/**
 * Mount one component and keep its hook slots between renders, the way React
 * does: a state setter persists, and the next render reads the new value.
 */
const mount = (component, props) => {
  hookIndex = 0;
  hookStore = [];
  let count = null;
  const run = () => {
    const nodes = flatten(component(props));
    // React throws "rendered fewer/more hooks than the previous render" when
    // an early return hides a hook. Stand in for the reconciler so the same
    // mistake fails HERE instead of only in the live shell.
    if (count === null) count = hookIndex;
    else if (hookIndex !== count) throw new Error('hook count changed: ' + hookIndex + ' vs ' + count);
    return nodes;
  };
  return {
    get nodes() { hookIndex = 0; return run(); },
    render() { hookIndex = 0; return run(); },
  };
};
const buttonsOf = (nodes) => nodes.filter((node) => typeof node === 'object' && node.type === 'Button');
/** Let pending promises (the POST, then the state updates) settle. */
const flush = async (times = 8) => { for (let index = 0; index < times; index += 1) await Promise.resolve(); };
/** The visible label of one component node. */
const labelOf = (node) => textOf(flatten([node]));
const textOf = (nodes) => nodes.filter((node) => typeof node === 'string').join(' ');
const byType = (nodes, type) => nodes.find((node) => typeof node === 'object' && node.type === type);

// --- the bundle ---------------------------------------------------------

let captured = null;
globalThis.window = { __ModuleLoader__: { load: (spec) => { captured = spec; } }, innerWidth: 1200, innerHeight: 800 };
new Function('window', readFileSync(new URL('../lib/client.js', import.meta.url).pathname, 'utf8'))(globalThis.window);
const mod = captured.factory((id) => (id === 'react' ? React : primitives));
const { DeleteSessionMenuItem, DeleteSessionDialog, deleteRequest, resetSwitchCache } = {
  ...mod.__test,
  resetSwitchCache: mod.__test.resetSwitchCache,
};

const t = (key, params) => (params?.title !== undefined ? key + ':' + params.title
  : params?.reason !== undefined ? key + ':' + params.reason : key);

// --- the switch ---------------------------------------------------------

check('the delete route is namespaced', mod.DELETE_PATH === '/dsh-pocket-kit/session-delete');
const feature = mod.FEATURES.find((entry) => entry.id === 'deleteSession');
check('deleteSession is a feature', feature !== undefined);
check('deleteSession is opt-in (default off)', feature?.defaultOn === false);
check('deleteSession is restart-scoped like the picker', feature?.restart === true);

// --- hook-order regression (the live "no dialog" bug) -------------------

{
  // The live shell renders this participant ONCE with no request (it returns
  // null), then again when a click publishes one. If any hook sat below the
  // null-return, the second render changes the hook count and React drops the
  // participant with no visible trace. Reproduce that transition here.
  deleteRequest.set(null);
  let crashed = null;
  try {
    const m = mount(DeleteSessionDialog, { t });
    check('no request renders no dialog', m.nodes.length === 0);
    deleteRequest.set({ sessionId: 's1', title: 'X' });
    const nodes = m.render();
    check('a request renders the dialog', nodes.length > 0);
  } catch (error) {
    crashed = error;
  }
  check('the dialog keeps its hook order when a request arrives', crashed === null);
  deleteRequest.set(null);
}

// --- the menu row --// --- the menu row -------------------------------------------------------

{
  const nodes = render(DeleteSessionMenuItem, {
    sessionId: 's1', displayTitle: 'A talk', useMenuOpenState: () => [true, () => {}], enabled: true, t,
  });
  const row = nodes.find((node) => typeof node === 'object' && node.props?.role === 'menuitem');
  check('the menu row is a menuitem button', row?.type === 'button');
  check('the row is styled as dangerous', String(row?.props?.className).includes('pbp-dangerItem'));
  check('the row carries the trash glyph', flatten([row]).some((node) => typeof node === 'object' && node.type === 'IconTrashOutlineRegular'));
  check('the row is labelled', textOf(nodes).includes('deleteSession.menu'));
}

{
  const nodes = render(DeleteSessionMenuItem, { sessionId: 's1', displayTitle: 'A talk', enabled: false, t });
  check('the row disappears while the switch is off', nodes.length === 0);
}

{
  let closed = null;
  deleteRequest.set(null);
  const nodes = render(DeleteSessionMenuItem, {
    sessionId: 's7', displayTitle: 'Target', useMenuOpenState: () => [true, (next) => { closed = next; }], enabled: true, t,
  });
  const row = nodes.find((node) => typeof node === 'object' && node.props?.role === 'menuitem');
  row.props.onClick();
  check('clicking the row closes the menu', closed === false);
  check('clicking the row opens the dialog for that session', deleteRequest.value?.sessionId === 's7');
  check('the request carries the display title', deleteRequest.value?.title === 'Target');
}

{
  // The confirmation pops up next to the row, so the click must hand over the
  // row's viewport rectangle.
  deleteRequest.set(null);
  const rect = { left: 240, right: 420, top: 300, bottom: 324 };
  const nodes = render(DeleteSessionMenuItem, {
    sessionId: 's7b', displayTitle: 'Anchor', useMenuOpenState: () => [true, () => {}], enabled: true, t,
  });
  const row = nodes.find((node) => typeof node === 'object' && node.props?.role === 'menuitem');
  row.props.onClick({ currentTarget: { getBoundingClientRect: () => rect } });
  check('the request records the clicked row rectangle',
    deleteRequest.value?.anchor?.left === 240 && deleteRequest.value?.anchor?.bottom === 324);
  deleteRequest.set(null);
}

// --- the confirmation dialog -------------------------------------------

{
  deleteRequest.set({ sessionId: 's9', title: 'Dangerous', running: true, anchor: { left: 240, right: 420, top: 300, bottom: 324 } });
  const nodes = render(DeleteSessionDialog, { t });
  const card = flatten(nodes).find((node) => typeof node === 'object' && String(node.props?.className ?? '').includes('pbp-deleteCard'));
  check('the confirmation is an in-place card, not a centered Modal', card !== undefined && byType(nodes, 'Modal') === undefined);
  check('the card is fixed-positioned near the row', card?.props?.style?.position === 'fixed' && String(card?.props?.style?.left).startsWith('428'));
  check('the card is an alert dialog', card?.props?.role === 'alertdialog');
  check('the dialog asks before it destroys', textOf(nodes).includes('deleteSession.title'));
  check('the dialog names the session', textOf(nodes).includes('deleteSession.body:Dangerous'));
  check('a running session is called out', textOf(nodes).includes('deleteSession.running'));
  check('the warning states no undo', textOf(nodes).includes('deleteSession.warning'));

  const buttons = flatten(nodes).filter((node) => typeof node === 'object' && node.type === 'Button');
  check('the dialog offers cancel', buttons.some((button) => labelOf(button).includes('deleteSession.cancel')));
  const del = buttons.find((button) => labelOf(button).includes('deleteSession.delete'));
  check('the delete button is offered immediately', del !== undefined);
  check('the delete button is dangerous', String(del?.props?.className).includes('pbp-dangerAction'));
  check('the delete button needs no prior step', del?.props?.disabled === false);

  // Right edge: the card flips to the left of the row instead of overflowing.
  deleteRequest.set({ sessionId: 's9r', title: 'Edge', anchor: { left: 1050, right: 1190, top: 100, bottom: 124 } });
  const flipped = render(DeleteSessionDialog, { t })
    .find((node) => typeof node === 'object' && String(node.props?.className ?? '').includes('pbp-deleteCard'));
  check('a row at the right edge flips the card to its left', Number(String(flipped?.props?.style?.left).replace('px', '')) < 1050);

  // Keyboard: the card takes focus itself and Enter confirms through the card
  // handler, so the flow does not depend on the host Button forwarding a ref.
  const posts = [];
  globalThis.fetch = async (url, init) => { posts.push(init?.body ?? ''); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  deleteRequest.set({ sessionId: 's9k', title: 'Keys', anchor: { left: 240, right: 420, top: 300, bottom: 324 } });
  const keyNodes = render(DeleteSessionDialog, { t });
  const keyCard = keyNodes.find((node) => typeof node === 'object' && String(node.props?.className ?? '').includes('pbp-deleteCard'));
  check('the card can take focus', keyCard?.props?.tabIndex === -1 && keyCard?.props?.ref !== undefined);
  check('the card handles the keyboard', typeof keyCard?.props?.onKeyDown === 'function');
  keyCard.props.ref.current = keyCard; // stand in for React attaching the ref
  keyCard.props.onKeyDown({ key: 'Enter', target: keyCard, preventDefault: () => {} });
  await flush();
  check('Enter on the card confirms', posts.some((body) => body.includes('s9k')));
  deleteRequest.set({ sessionId: 's9e', title: 'Esc', anchor: { left: 240, right: 420, top: 300, bottom: 324 } });
  const escCard = render(DeleteSessionDialog, { t })
    .find((node) => typeof node === 'object' && String(node.props?.className ?? '').includes('pbp-deleteCard'));
  escCard.props.ref.current = escCard;
  escCard.props.onKeyDown({ key: 'Escape', target: escCard, preventDefault: () => {} });
  check('Escape closes the confirmation', deleteRequest.value === null);
  globalThis.fetch = async () => { throw new Error('no POST expected'); };
  deleteRequest.set({ sessionId: 's9c', title: 'Nope', anchor: { left: 240, right: 420, top: 300, bottom: 324 } });
  const cancelBtn = buttonsOf(render(DeleteSessionDialog, { t })).find((b) => labelOf(b).includes('deleteSession.cancel'));
  cancelBtn.props.onClick();
  check('Cancel closes without deleting', deleteRequest.value === null);
}

{
  deleteRequest.set(null);
  check('no request renders no dialog', render(DeleteSessionDialog, { t }).length === 0);
}

// --- the POST -----------------------------------------------------------

{
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ ok: true, sessionId: 's9' }) };
  };
  deleteRequest.set({ sessionId: 's9', title: 'Dangerous' });
  const dialog = mount(DeleteSessionDialog, { t });
  const first = dialog.render();
  // One click: the Delete button in the very first view performs the delete.
  const del = buttonsOf(first).find((button) => labelOf(button).includes('deleteSession.delete'));
  check('one click on delete is enough', del !== undefined && del.props.disabled === false);
  del.props.onClick();
  await flush();
  const post = calls.find((call) => call.url === '/dsh-pocket-kit/session-delete');
  check('the delete POSTs to the Host route', post?.init?.method === 'POST');
  check('the POST names the session', JSON.parse(post?.init?.body ?? '{}').sessionId === 's9');
  check('a successful delete closes the dialog', deleteRequest.value === null);
}

{
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ error: 'boom' }) });
  deleteRequest.set({ sessionId: 's9', title: 'Dangerous' });
  const dialog = mount(DeleteSessionDialog, { t });
  buttonsOf(dialog.render()).find((button) => labelOf(button).includes('deleteSession.delete')).props.onClick();
  await flush();
  const after = dialog.render();
  check('a refused delete keeps the dialog open', deleteRequest.value?.sessionId === 's9');
  check('a refused delete surfaces the reason', textOf(after).includes('deleteSession.failed:boom'));
}

// --- post-delete navigation --------------------------------------------

{
  const opened = [];
  const started = [];
  resetSwitchCache();
  const ctx = {
    effect: (fn) => fn(),
    sessions: {
      list: {
        getSnapshot: () => ({
          ids: ['s9', 's10'],
          byId: {
            s9: { id: 's9', running: false, retainedBy: { mainView: 1 } },
            s10: { id: 's10', running: false, retainedBy: {} },
          },
          phase: 'ready',
        }),
      },
      refresh: async () => {},
    },
    uiWorkspace: {
      openSession: (id) => opened.push(id),
      startSession: () => started.push(true),
    },
    slots: { inject() {}, register: () => () => {} },
    locale: { register: () => () => {}, bind: () => t },
    configForms: { whileServed: (namespaces, body) => body() },
  };
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
  mod.apply(ctx);
  deleteRequest.set({ sessionId: 's9', title: 'Current' });
  const dialog = mount(DeleteSessionDialog, { t });
  buttonsOf(dialog.render()).find((button) => labelOf(button).includes('deleteSession.delete')).props.onClick();
  await flush(20);
  check('deleting the open session moves to a survivor', opened.includes('s10'));
  check('the open session is not reopened', opened.includes('s9') === false);
  deleteRequest.set(null);
}

{
  const opened = [];
  const started = [];
  resetSwitchCache();
  const ctx = {
    effect: (fn) => fn(),
    sessions: {
      list: {
        getSnapshot: () => ({
          ids: ['s9'],
          byId: { s9: { id: 's9', running: false, retainedBy: { mainView: 1 } } },
          phase: 'ready',
        }),
      },
      refresh: async () => {},
    },
    uiWorkspace: { openSession: (id) => opened.push(id), startSession: () => started.push(true) },
    slots: { inject() {}, register: () => () => {} },
    locale: { register: () => () => {}, bind: () => t },
    configForms: { whileServed: (namespaces, body) => body() },
  };
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
  mod.apply(ctx);
  deleteRequest.set({ sessionId: 's9', title: 'Only' });
  const dialog = mount(DeleteSessionDialog, { t });
  buttonsOf(dialog.render()).find((button) => labelOf(button).includes('deleteSession.delete')).props.onClick();
  await flush(20);
  check('deleting the last session opens a blank one', started.length === 1);
  deleteRequest.set(null);
}

// --- apply() wiring -----------------------------------------------------

{
  resetSwitchCache();
  const seats = [];
  const registrations = [];
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ path: '/h/config.yaml', values: { deleteSession: true }, errors: [] }) });
  const ctx = {
    effect: (fn) => fn(),
    sessions: { list: { getSnapshot: () => ({ ids: [], byId: {}, phase: 'ready' }) }, refresh: async () => {} },
    slots: {
      inject(seat, body) { seats.push(seat); return body(); },
      register(spec, Component) { registrations.push({ ...spec, Component }); return () => {}; },
    },
    locale: { register: () => () => {}, bind: () => t },
    configForms: { whileServed: (namespaces, body) => body() },
  };
  mod.apply(ctx);
  check('the menu seat is requested', seats.includes('sidebar.workspaces.session.menu.item'));
  check('the overlay seat is requested', seats.includes('shell.overlay'));
  const menu = registrations.find((entry) => entry?.name === 'sidebar.workspaces.session.menu.item' && entry.id === 'dsh-pocket-kit/delete-session');
  check('the delete row is registered', menu !== undefined);
  check('the delete row sits between fork and copy-id', menu?.order === 400);
  const overlay = registrations.find((entry) => entry?.name === 'shell.overlay' && entry.id === 'dsh-pocket-kit/delete-session-confirm');
  check('the confirm dialog is registered in the overlay', overlay !== undefined);
  check('the dialog is a component', typeof overlay?.Component === 'function');
  // A hard `sessions` dependency would block apply in a composition that never
  // activates it, so the service must be optional.
  check('the sessions service is not a hard dependency', mod.inject.includes('sessions') === false);
}

// --- the switch gate on the row ----------------------------------------

{
  // While the switch file is unread, an opt-in feature must stay hidden rather
  // than flash a destructive row and withdraw it.
  resetSwitchCache();
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ path: '/h/config.yaml', values: {}, errors: [] }) });
  const ctx = {
    effect: (fn) => fn(),
    sessions: { list: { getSnapshot: () => ({ ids: [], byId: {}, phase: 'ready' }) }, refresh: async () => {} },
    slots: { inject(seat, body) { return body(); }, register(spec, Component) { return () => {}; } },
    locale: { register: () => () => {}, bind: () => t },
    configForms: { whileServed: (namespaces, body) => body() },
  };
  mod.apply(ctx);
  // The seat component is registered, but the cache is still unread here.
  const seatNodes = render(DeleteSessionMenuItem, { sessionId: 's1', displayTitle: 'X', enabled: false, t });
  check('an unread opt-in switch renders no row', seatNodes.length === 0);
}

// --- stylesheet ---------------------------------------------------------

{
  const styleEl = { id: 'dsh-pocket-kit/styles', textContent: '' };
  globalThis.document = {
    getElementById: () => styleEl,
    createElement: () => ({ id: '', textContent: '' }),
    head: { appendChild() {} },
  };
  mod.__test.insertStyles();
  check('the danger row uses the error token', styleEl.textContent.includes('--dsw-alias-state-error-primary'));
  check('the danger row has a hover state', styleEl.textContent.includes('.pbp-dangerItem:hover'));
  check('the dialog styles are installed', styleEl.textContent.includes('.pbp-deleteBody'));
  delete globalThis.document;
}

console.log('');
console.log(fail === 0 ? 'PASS ' + pass : 'FAILED ' + fail + ' of ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);
