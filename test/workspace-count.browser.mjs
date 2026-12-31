/**
 * Browser check for dsh-pocket-kit's workspace session counts.
 *
 * The running app needs a pairing token, so this drives the plugin's real,
 * unmodified client bundle (lib/client.js) inside a page whose Workspace rows
 * replicate ui-workspace's own markup and CSS: rows/Rows.tsx:210-259 for the
 * child order, rows/Rows.module.css verbatim (class names un-hashed) for the
 * layout, and light-theme values from dsh-client-ui-theme design-platform.css
 * for the tokens. Only the service layer is faked; the decorator, its observer,
 * its styles and its switch handling are shipped code.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  // The repo does not depend on Playwright; this session's shared install lives here.
  ({ chromium } = createRequire('/Users/chi/.dsh/.tools/pwrender/')('playwright'));
}

const SCREENSHOT_DIR = process.env.PBK_SHOT_DIR || '/tmp/pbk';

const CLIENT = new URL('../lib/client.js', import.meta.url);
const clientSource = readFileSync(CLIENT, 'utf8');

const ROW_CSS = `
:root{
  --dsw-alias-label-primary: rgb(15, 17, 21);
  --dsw-alias-label-secondary: rgb(71, 76, 85);
  --dsw-alias-label-tertiary: rgb(129, 133, 140);
  --dsw-alias-label-caption: rgb(173, 178, 184);
  --dsw-alias-interactive-bg-hover: rgba(38, 49, 72, 0.06);
  --dsw-alias-state-business-primary: rgb(0, 102, 255);
  --dsw-radius-md: 8px; --dsw-radius-xs: 4px; --ds-ease-in-out: cubic-bezier(0.4,0,0.2,1);
  --dsh-sidebar-label-gap: 6px; --dsh-sidebar-row-padding: 12px; --dsh-sidebar-paint-inset: 4px;
}
body{margin:0;background:#fff;font-family:-apple-system,"SF Pro Text",sans-serif;color:var(--dsw-alias-label-primary)}
.side{width:264px;padding:10px}
.group{display:flex;flex-direction:column;gap:2px;margin-bottom:10px}
.sessionRow{display:flex;align-items:center;gap:0;height:32px;border-radius:var(--dsw-radius-md);box-sizing:border-box;padding:0 8px;padding-inline-start:calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset) + 16px);color:var(--dsw-alias-label-primary)}
.sessionRow .dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-business-primary);flex:none;margin-inline-end:8px}
.sessionRow .dot.idle{background:transparent;border:1px solid var(--dsw-alias-label-caption)}
.sessionRow .title{margin:0 var(--dsh-sidebar-label-gap)}
.projectRow{display:flex;align-items:center;gap:var(--dsh-sidebar-label-gap);border-radius:var(--dsw-radius-md);border-inline:var(--dsh-sidebar-paint-inset) solid transparent;background-clip:padding-box;box-sizing:border-box;padding:0 8px;padding-inline-start:calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset));cursor:pointer;height:32px;color:var(--dsw-alias-label-primary)}
.projectRow .rowActions{height:20px}
.slot{flex:none;width:16px;height:20px;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary)}
.projectRow .chevron{display:none;color:var(--dsw-alias-label-caption)}
.projectText{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;line-height:20px}
.rowActions{flex:none;display:none;align-items:center;gap:12px}
.iconButton{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;margin:-4px;border:none;border-radius:var(--dsw-radius-xs);padding:0;background:transparent;color:var(--dsw-alias-label-tertiary)}
@media (hover:hover){
  .projectRow:hover{background-color:var(--dsw-alias-interactive-bg-hover)}
  .projectRow:hover .chevron{display:inline-flex}
  .projectRow:hover .folder{display:none}
  .projectRow:hover .rowActions{display:inline-flex}
}
`;

const sidebar = `
<div class="group"><div class="projectRow" data-row-key="workspace:w1" role="treeitem" aria-expanded="true">
<span class="slot folder">&#128193;</span><span class="slot chevron">&#9654;</span>
<span class="projectText"><span class="title">dsh-pocket-kit</span></span>
<span class="rowActions"><span class="iconButton">&#8943;</span><span class="iconButton">&#65291;</span></span>
</div>
<div class="sessionRow" data-row-key="session:s1"><span class="dot idle"></span><span class="title">restore swallowed input</span></div>
<div class="sessionRow" data-row-key="session:s2"><span class="dot"></span><span class="title">paint counts on rows</span></div>
<div class="sessionRow" data-row-key="session:s3"><span class="dot idle"></span><span class="title">write the docs</span></div>
</div>
<div class="group"><div class="projectRow" data-row-key="workspace:w2" role="treeitem" aria-expanded="true">
<span class="slot folder">&#128193;</span><span class="slot chevron">&#9654;</span>
<span class="projectText"><span class="title">empty-project</span></span>
<span class="rowActions"><span class="iconButton">&#8943;</span><span class="iconButton">&#65291;</span></span>
</div></div>
<div class="group"><div class="projectRow" data-row-key="workspace:" role="treeitem" aria-expanded="true">
<span class="slot folder">&#128193;</span><span class="slot chevron">&#9654;</span>
<span class="projectText"><span class="title">Ungrouped</span></span>
</div>
<div class="sessionRow" data-row-key="session:s5"><span class="dot idle"></span><span class="title">loose session</span></div>
</div>`;

// What the page runs: the shipped bundle, a module shim, and fake services.
function boot(clientSource) {
  const React = {
    createElement: (type, props, ...children) => ({ __el: true, type, props: props || {}, children: children.flat(Infinity) }),
    Fragment: 'Fragment',
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }),
  };
  const primitives = { Switch: 'Switch', Button: 'Button', Tooltip: 'Tooltip' };
  const registered = {};
  window.__ModuleLoader__ = { load: (spec) => { registered[spec.id] = spec; } };
  new Function('window', clientSource)(window);
  const req = (id) => (id === 'react' ? React : id === '@deepseek-ai/dsh-client-ui-primitives' ? primitives : {});
  const exports = registered['dsh-pocket-kit'].factory(req);
  const NS = 'dsh-pocket-kit';

  const sessions = {
    ids: ['s1', 's2', 's3', 's4', 's5', 'blank', 'sub1'],
    byId: {
      s1: { id: 's1', running: false, retainedBy: { mainView: 1 } },
      s2: { id: 's2', running: false },
      s3: { id: 's3', running: false },
      s4: { id: 's4', running: true },
      s5: { id: 's5', running: false },
      blank: { id: 'blank', running: false, blank: true },
      sub1: { id: 'sub1', running: true, origin: 'subagent' },
    },
    sessionListeners: new Set(),
  };
  const sessionList = {
    getSnapshot: () => ({ ids: sessions.ids, byId: sessions.byId, phase: 'ready' }),
    subscribe: (fn) => { sessions.sessionListeners.add(fn); return () => sessions.sessionListeners.delete(fn); },
  };
  const workspaces = {
    items: [
      { workspaceId: 'w1', path: '/x/dsh-pocket-kit', title: 'dsh-pocket-kit', sessionIds: ['s1', 's2', 's3', 'sub1'] },
      { workspaceId: 'w2', path: '/x/empty-project', title: 'empty-project', sessionIds: ['s4'] },
    ],
    archived: ['s4'],
    workspaceListeners: new Set(),
  };
  const workspaceList = {
    getSnapshot: () => ({ items: workspaces.items, archivedSessionIds: workspaces.archived, pinnedSessionIds: [], state: 'ready', phase: 'ready' }),
    subscribe: (fn) => { workspaces.workspaceListeners.add(fn); return () => workspaces.workspaceListeners.delete(fn); },
  };
  const status = { table: new Map([['s2', { running: true }]]), statusListeners: new Set() };
  const statusObservable = {
    getSnapshot: () => status.table,
    subscribe: (fn) => { status.statusListeners.add(fn); return () => status.statusListeners.delete(fn); },
  };
  const dicts = {};
  const slots = { registered: {}, injected: {} };
  const cleanups = [];
  // Cordis only exposes injected services. Model that gate here: reading an
  // undeclared service, or an undeclared sub-service, throws instead of quietly
  // falling back -- that is how the missing session-status inject was caught in
  // the first place. Since DSH 0.4.0-alpha.1 the associated key uses `:`.
  const declaredInject = new Set(exports.inject);
  const uiSession = new Proxy({ sessionStatus: statusObservable }, {
    get(target, prop) {
      if (typeof prop === 'string' && !declaredInject.has('uiSession:' + prop) && !declaredInject.has('uiSession')) {
        throw new Error('Cordis: uiSession.' + prop + ' was not injected');
      }
      if (prop === 'sessionStatus' && !declaredInject.has('uiSession:sessionStatus')) {
        throw new Error('Cordis: uiSession:sessionStatus was not injected');
      }
      return target[prop];
    },
  });
  if (!exports.inject.includes('uiSession:sessionStatus')) {
    throw new Error('inject must use the colon associated key uiSession:sessionStatus');
  }
  const ctx = {
    get: (name) => {
      if (!declaredInject.has(name)) throw new Error('Cordis: ' + name + ' was not injected');
      return ({ sessions: { list: sessionList }, workspaces: { list: workspaceList } })[name];
    },
    inject: (names, cb) => {
      const bag = {};
      if (names.includes('sessions')) bag.sessions = { list: sessionList };
      if (names.includes('workspaces')) bag.workspaces = { list: workspaceList };
      cb(bag);
    },
    uiSession,
    configForms: { whileServed: (ns, cb) => { cb(); } },
    slots: {
      inject: (name, factory) => { slots.injected[name] = (slots.injected[name] || []).concat([factory()]); },
      register: (name, opts, component) => { slots.registered[name + ':' + opts.id] = { opts, component }; return { dispose() {} }; },
    },
    locale: {
      register: (ns, pack) => { Object.assign(dicts, pack); },
      bind: () => (key, params) => {
        let text = (dicts.en || {})[key] != null ? dicts.en[key] : (dicts.zh || {})[key] != null ? dicts.zh[key] : key;
        for (const pair of Object.entries(params || {})) text = text.split('{' + pair[0] + '}').join(String(pair[1]));
        return text;
      },
    },
    effect: (fn) => { const off = fn(); if (typeof off === 'function') cleanups.push(off); },
  };

  window.__pbk = {
    exports, ctx, dicts, slots, cleanups, sessions, workspaces, status,
    sessionList, workspaceList,
    addRow() {
      sessions.byId.s6 = { id: 's6', running: true };
      sessions.ids.push('s6');
      [...sessions.sessionListeners].forEach((fn) => fn());
      const side = document.getElementById('side');
      const wrap = document.createElement('div');
      wrap.className = 'group';
      wrap.innerHTML = '<div class="projectRow" data-row-key="workspace:w3" role="treeitem" aria-expanded="true">'
        + '<span class="slot folder"></span><span class="slot chevron"></span>'
        + '<span class="projectText"><span class="title">later-project</span></span>'
        + '<span class="rowActions"><span class="iconButton"></span></span></div>';
      side.appendChild(wrap);
      workspaces.items.push({ workspaceId: 'w3', path: '/x/later-project', title: 'later-project', sessionIds: ['s6'] });
      [...workspaces.workspaceListeners].forEach((fn) => fn());
    },
  };
  exports.apply(ctx);
}

const results = [];
const record = (name, ok, detail) => { results.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail ?? '') }); };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 320, height: 560 }, deviceScaleFactor: 2 });
const p = await context.newPage();
p.on('pageerror', (e) => record('no page error', false, String(e)));
await p.route('http://fixture.local/dsh-pocket-kit/switches', (route) => route.fulfill({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify({ values: { workspaceCounts: true }, path: '/tmp/config.yaml', errors: [] }),
}));
await p.route('http://fixture.local/fixture.html', (route) => route.fulfill({
  status: 200,
  contentType: 'text/html',
  body: '<!doctype html><html><head><meta charset="utf-8"><title>workspace counts fixture</title><style>'
    + ROW_CSS + '</style></head><body><aside class="side" id="side">' + sidebar + '</aside></body></html>',
}));
await p.goto('http://fixture.local/fixture.html', { waitUntil: 'domcontentloaded' });
await p.evaluate(({ clientSource, bootSource }) => {
  const fn = new Function('clientSource', '(' + bootSource + ')(clientSource)');
  fn(clientSource);
}, { clientSource, bootSource: String(boot) });
await p.waitForTimeout(150);

const painted = await p.evaluate(() => [...document.querySelectorAll('[data-row-key^="workspace:"]')].map((row) => {
  const span = row.querySelector('[data-pbk-ws-count]');
  const kids = [...row.children];
  const cs = span ? getComputedStyle(span) : null;
  return {
    key: row.getAttribute('data-row-key'),
    text: span ? span.textContent : null,
    title: span ? span.getAttribute('title') : null,
    index: span ? kids.indexOf(span) : -1,
    lastChildClass: kids[kids.length - 1] ? kids[kids.length - 1].className : null,
    height: row.getBoundingClientRect().height,
    color: cs ? cs.color : null,
    size: cs ? cs.fontSize : null,
    numeric: cs ? cs.fontVariantNumeric : null,
    wrap: cs ? cs.whiteSpace : null,
    flex: cs ? cs.flex : null,
    countRight: span ? span.getBoundingClientRect().right : null,
    titleRight: row.querySelector('.title').getBoundingClientRect().right,
  };
}));
const at = (key) => painted.find((row) => row.key === 'workspace:' + key) || {};
const sw = await p.evaluate(() => ({ path: window.__pbk.exports.__test.switchCache.path, styleTag: !!document.getElementById('dsh-pocket-kit/styles'), dicts: Object.keys(window.__pbk.dicts).length }));

record('the switch file was read through the real route', sw.path === '/tmp/config.yaml', sw.path);
record('the plugin stylesheet is in the document', sw.styleTag, JSON.stringify(sw));
record('three workspace headers exist', painted.length === 3, JSON.stringify(painted.map((x) => x.key)));
record('w1 reads 1/3/3 (one running, three unarchived, subagent excluded)', at('w1').text === '1/3/3', at('w1').text);
record('the tooltip explains all three numbers', at('w1').title === '1 running, 3 unarchived, 3 total sessions', at('w1').title);
record('the count sits before the hover-only action strip', at('w1').index === 3 && at('w1').lastChildClass === 'rowActions', `${at('w1').index} of last=${at('w1').lastChildClass}`);
record('an archived-only workspace reads 0/0/1, not nothing', at('w2').text === '0/0/1', at('w2').text);
record('the ungrouped bucket is counted', at('').text === '0/1/1', at('').text);
record('the count does not change the row height', at('w1').height === 32 && at('w2').height === 32, at('w1').height);
record('the count is dim tertiary ink', at('w1').color === 'rgb(129, 133, 140)', at('w1').color);
record('figures are tabular, 11px, unwrapped, unflexed', at('w1').numeric.includes('tabular-nums') && at('w1').size === '11px' && at('w1').wrap === 'nowrap' && at('w1').flex === '0 0 auto', JSON.stringify([at('w1').numeric, at('w1').size, at('w1').wrap, at('w1').flex]));
record('the number trails the row instead of hugging the title', at('w1').countRight > at('w1').titleRight, `${at('w1').titleRight} -> ${at('w1').countRight}`);
await p.screenshot({ path: SCREENSHOT_DIR + '/1-rest.png' });

await p.hover('[data-row-key="workspace:w1"]');
await p.waitForTimeout(120);
const hovered = await p.evaluate(() => {
  const row = document.querySelector('[data-row-key="workspace:w1"]');
  const span = row.querySelector('[data-pbk-ws-count]');
  const actions = row.querySelector('.rowActions');
  const kids = [...row.children];
  return {
    visible: getComputedStyle(actions).display !== 'none',
    left: span.getBoundingClientRect().left <= actions.getBoundingClientRect().left,
    order: kids.indexOf(span) < kids.indexOf(actions),
    text: span.textContent,
  };
});
await p.screenshot({ path: SCREENSHOT_DIR + '/2-hover.png' });
record('hover reveals the action strip in the fixture', hovered.visible);
record('the count stays left of the action strip on hover', hovered.visible && hovered.left && hovered.order && hovered.text === '1/3/3', JSON.stringify(hovered));

await p.evaluate(() => window.__pbk.addRow());
await p.waitForTimeout(150);
const late = await p.evaluate(() => {
  const row = document.querySelector('[data-row-key="workspace:w3"]');
  return row ? (row.querySelector('[data-pbk-ws-count]') || {}).textContent || 'no span' : 'no row';
});
await p.screenshot({ path: SCREENSHOT_DIR + '/3-new-row.png' });
record('a row rendered after mount is painted by the observer alone', late === '1/1/1', late);

await p.evaluate(() => {
  window.__pbk.status.table.set('s1', { running: true });
  [...window.__pbk.status.statusListeners].forEach((fn) => fn());
});
await p.waitForTimeout(120);
const started = await p.evaluate(() => (document.querySelector('[data-row-key="workspace:w1"] [data-pbk-ws-count]') || {}).textContent);
record('a session starting moves x with no DOM mutation at all', started === '2/3/3', started);

await p.evaluate(() => {
  window.__pbk.workspaces.archived.push('s3');
  [...window.__pbk.workspaces.workspaceListeners].forEach((fn) => fn());
});
await p.waitForTimeout(120);
const archived = await p.evaluate(() => (document.querySelector('[data-row-key="workspace:w1"] [data-pbk-ws-count]') || {}).textContent);
record('archiving a session moves it from y to z, leaving x alone', archived === '2/2/3', archived);

const spans = await p.evaluate(() => [...document.querySelectorAll('[data-row-key^="workspace:"]')]
  .map((row) => row.querySelectorAll('[data-pbk-ws-count]').length));
record('no row accumulated a second span through all that churn', spans.every((n) => n <= 1), JSON.stringify(spans));

await p.evaluate(() => window.__pbk.exports.__test.switchCache.publish({ values: { workspaceCounts: false } }));
await p.waitForTimeout(80);
const off = await p.evaluate(() => document.querySelectorAll('[data-pbk-ws-count]').length);
await p.screenshot({ path: SCREENSHOT_DIR + '/4-off.png' });
record('switching the feature off empties every row', off === 0, off);

await p.evaluate(async () => {
  window.__pbk.exports.__test.switchCache.publish({ values: { workspaceCounts: true } });
  await new Promise((resolve) => setTimeout(resolve, 80));
});
const backOn = await p.evaluate(() => (document.querySelector('[data-row-key="workspace:w1"] [data-pbk-ws-count]') || {}).textContent);
record('switching it back on repaints without a reload', backOn === '2/2/3', backOn);

await p.evaluate(() => {
  document.getElementById('side').innerHTML = '<div class="sessionRow" data-row-key="session:s1"><span class="title">a flat session list</span></div>';
  window.__pbk.handle = window.__pbk.exports.__test.startWorkspaceCounts({ root: document.body, read: () => new Map([['w1', { active: 1, total: 2 }]]) });
});
await p.waitForTimeout(120);
const flat = await p.evaluate(() => document.querySelectorAll('[data-pbk-ws-count]').length);
record('a flat list ends up with no counts and no errors', flat === 0, flat);

await browser.close();
let failed = 0;
for (const r of results) { if (!r.ok) failed += 1; console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.detail ? '  -> ' + r.detail : ''}`); }
console.log(`${failed === 0 ? 'PASS' : 'FAILED'} ${results.length - failed} of ${results.length}`);
process.exit(failed === 0 ? 0 : 1);
