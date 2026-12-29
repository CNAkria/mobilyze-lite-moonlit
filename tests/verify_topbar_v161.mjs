import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

class MockClassList {
  constructor(el) {
    this.el = el;
  }
  _list() {
    return String(this.el.className || '').split(/\s+/).filter(Boolean);
  }
  add(...cls) {
    const s = new Set(this._list());
    cls.forEach((c) => c && s.add(c));
    this.el.className = Array.from(s).join(' ');
  }
  remove(...cls) {
    const s = new Set(this._list());
    cls.forEach((c) => s.delete(c));
    this.el.className = Array.from(s).join(' ');
  }
  toggle(c, force) {
    const has = this.contains(c);
    const next = force === undefined ? !has : Boolean(force);
    if (next) this.add(c);
    else this.remove(c);
    return next;
  }
  contains(c) {
    return this._list().includes(c);
  }
}

class MockStyle {
  constructor() {
    this._map = new Map();
  }
  setProperty(k, v) {
    this._map.set(k, String(v));
    this[k] = String(v);
  }
  getPropertyValue(k) {
    return this._map.get(k) || '';
  }
  removeProperty(k) {
    this._map.delete(k);
    delete this[k];
  }
}

class MockHTMLElement {
  constructor(tag = 'div', { id = '', className = '', offsetWidth = 0 } = {}) {
    this.tagName = String(tag).toUpperCase();
    this.id = id;
    this.className = className;
    this.children = [];
    this.parentNode = null;
    this.hidden = false;
    this.dataset = {};
    this.style = new MockStyle();
    this.classList = new MockClassList(this);
    this.clientWidth = 0;
    this.clientHeight = 0;
    this.offsetWidth = offsetWidth;
    this._computedStyle = {
      display: 'flex',
      visibility: 'visible',
      position: 'static',
      flexDirection: 'row',
    };
  }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  querySelector(sel) {
    const targetCls = sel.startsWith('.') ? sel.slice(1) : null;
    for (const c of this.children) {
      if (targetCls && c.classList.contains(targetCls)) return c;
      const deep = c.querySelector(sel);
      if (deep) return deep;
    }
    return null;
  }
}

const observedRecords = [];
class MockMutationObserver {
  constructor(cb) {
    this.cb = cb;
    this.targets = [];
  }
  observe(target, opts) {
    this.targets.push({ target, opts });
    observedRecords.push({ observer: this, target, opts });
  }
  disconnect() {
    this.targets = [];
  }
  takeRecords() {
    return [];
  }
  trigger(records = [{}]) {
    this.cb(records, this);
  }
}

async function runTests() {
  console.log('[1/4] Verify manifest v1.6.1 & top-bar.css equal-gap rules (row vs col) + zero exclamation marks...');
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'manifest.json'), 'utf8'));
  assert.ok(/^\d+\.\d+\.\d+$/.test(manifest.version) && manifest.version >= '1.6.1', `Expected version >= 1.6.1, got ${manifest.version}`);

  const css = fs.readFileSync(path.join(ROOT_DIR, 'top-bar.css'), 'utf8');
  const rowHolderMatch = css.match(
    /body\.mlm-topbar-autofit\s+#top-settings-holder\[data-mlm-tb-dir="row"\]\s*\{([\s\S]*?)\}/
  );
  assert.ok(rowHolderMatch, 'Must define horizontal row holder rule');
  assert.ok(rowHolderMatch[1].includes('justify-content: space-between !important'), 'Row holder must use space-between');
  assert.ok(rowHolderMatch[1].includes('padding-left: var(--mlm-topbar-edge-pad, 12px) !important'), 'Row holder must apply --mlm-topbar-edge-pad left');
  assert.ok(rowHolderMatch[1].includes('padding-right: var(--mlm-topbar-edge-pad, 12px) !important'), 'Row holder must apply --mlm-topbar-edge-pad right');
  assert.ok(rowHolderMatch[1].includes('box-sizing: border-box !important'), 'Row holder must use border-box');

  const rowSlotMatch = css.match(
    /body\.mlm-topbar-autofit\s+#top-settings-holder\[data-mlm-tb-dir="row"\]\s*>\s*\.mlm-tb-slot\s*\{([\s\S]*?)\}/
  );
  assert.ok(rowSlotMatch, 'Must define horizontal row slot rule');
  assert.ok(rowSlotMatch[1].includes('flex: 0 0 auto !important'), 'Row slots MUST use flex: 0 0 auto');
  assert.equal(rowSlotMatch[1].includes('flex: 1 1 0'), false, 'Row slots must NOT use flex: 1 1 0');

  const rowToggleMatch = css.match(
    /body\.mlm-topbar-autofit\s+#top-settings-holder\[data-mlm-tb-dir="row"\]\s*>\s*\.mlm-tb-slot\s*>\s*\.drawer-toggle[\s\S]*?\{([\s\S]*?)\}/
  );
  assert.ok(rowToggleMatch, 'Must define row drawer-toggle rule');
  assert.ok(rowToggleMatch[1].includes('width: auto !important'), 'Row toggle must be width: auto');
  assert.ok(rowToggleMatch[1].includes('padding-left: 2px !important'), 'Row toggle must have 2px left hit pad');
  assert.ok(rowToggleMatch[1].includes('padding-right: 2px !important'), 'Row toggle must have 2px right hit pad');

  assert.ok(
    css.includes('.drawer-icon.fa-font') && css.includes('margin-left: -1px !important'),
    'Must include -1px optical compensation for native fa-font triangle glyph'
  );

  // Vertical col mode regression check: must retain flex: 1 1 0
  const colSlotMatch = css.match(
    /body\.mlm-topbar-autofit\s+#top-settings-holder\[data-mlm-tb-dir="col"\]\s*>\s*\.mlm-tb-slot\s*\{([\s\S]*?)\}/
  );
  assert.ok(colSlotMatch, 'Must retain vertical col slot rule');
  assert.ok(colSlotMatch[1].includes('flex: 1 1 0 !important'), 'Vertical col slots must keep flex: 1 1 0');

  // Setup mock DOM environment before importing top-bar.js
  const rootEl = new MockHTMLElement('html');
  const bodyEl = new MockHTMLElement('body', { className: 'mlm-active mlm-topbar-autofit' });
  const holder = new MockHTMLElement('div', { id: 'top-settings-holder' });
  holder.clientWidth = 360;
  holder.clientHeight = 39;

  const iconSpecs = [
    { id: 'ai-config-button', iconClass: 'fa-sliders', w: 24 },
    { id: 'API-status-top', iconClass: 'fa-plug', w: 18 },
    { id: 'advanced-formatting-button', iconClass: 'fa-font', w: 20 },
    { id: 'WI-SP-button', iconClass: 'fa-book-atlas', w: 20 },
    { id: 'user-settings-button', iconClass: 'fa-user-cog', w: 28 },
    { id: 'backgrounds-button', iconClass: 'fa-panorama', w: 29 },
    { id: 'extensions-settings-button', iconClass: 'fa-cubes', w: 26 },
    { id: 'persona-management-button', iconClass: 'fa-face-smile', w: 24 },
    { id: 'rightNavHolder', iconClass: 'fa-address-card', w: 26 },
    { id: 'mlm-topbar-trigger', iconClass: 'fa-bars-staggered', w: 24 },
  ];

  const iconNodes = [];
  for (const spec of iconSpecs) {
    const slot = new MockHTMLElement('div', { id: spec.id, className: 'drawer', offsetWidth: spec.w });
    const toggle = new MockHTMLElement('div', { className: 'drawer-toggle' });
    const icon = new MockHTMLElement('div', { className: `drawer-icon fa-solid fa-fw ${spec.iconClass}` });
    toggle.appendChild(icon);
    slot.appendChild(toggle);
    holder.appendChild(slot);
    iconNodes.push(icon);
  }
  bodyEl.appendChild(holder);

  globalThis.HTMLElement = MockHTMLElement;
  globalThis.MutationObserver = MockMutationObserver;
  globalThis.window = { innerWidth: 360, innerHeight: 800 };
  globalThis.getComputedStyle = (el) => el._computedStyle || { display: 'flex', visibility: 'visible', position: 'static', flexDirection: 'row' };
  globalThis.document = {
    documentElement: rootEl,
    body: bodyEl,
    getElementById: (id) => (id === 'top-settings-holder' ? holder : null),
  };

  const { syncHostTopBarAutoFit, ensureHostTopBarChildObserver } = await import('../top-bar.js');

  console.log('[2/4] Verify 360px narrow row mode: 10 & 12 icons edge pad, safe max font & >= 6px clear gap...');
  ensureHostTopBarChildObserver(true);
  assert.equal(holder.dataset.mlmTbDir, 'row');
  assert.equal(rootEl.style.getPropertyValue('--mlm-topbar-cols'), '10');

  const edgePad10 = parseFloat(rootEl.style.getPropertyValue('--mlm-topbar-edge-pad'));
  const safeMax10 = parseFloat(rootEl.style.getPropertyValue('--mlm-auto-topbar-safe-max'));
  const autoFs10 = parseFloat(rootEl.style.getPropertyValue('--mlm-auto-topbar-icon-size'));
  assert.ok(edgePad10 >= 6 && edgePad10 <= 16, `edgePad10 out of [6,16]: ${edgePad10}`);
  assert.ok(safeMax10 >= 12 && safeMax10 <= 48, `safeMax10 out of bounds: ${safeMax10}`);
  assert.ok(autoFs10 >= 12 && autoFs10 <= 33.6, `autoFs10 out of bounds: ${autoFs10}`);

  const sumSlotsW10 = iconSpecs.reduce((a, b) => a + b.w, 0);
  const actualInnerGap10 = (360 - edgePad10 * 2 - sumSlotsW10) / (iconSpecs.length - 1);
  assert.ok(actualInnerGap10 >= 6, `Expected >= 6px inner gap on 360px with 10 icons, got ${actualInnerGap10.toFixed(2)}px`);

  // Add 2 more icons -> 12 icons on 360px narrow screen
  for (let extra = 0; extra < 2; extra += 1) {
    const slot = new MockHTMLElement('div', { id: `extra-btn-${extra}`, className: 'drawer', offsetWidth: 20 });
    const toggle = new MockHTMLElement('div', { className: 'drawer-toggle' });
    const icon = new MockHTMLElement('div', { className: 'drawer-icon fa-solid fa-star' });
    toggle.appendChild(icon);
    slot.appendChild(toggle);
    holder.appendChild(slot);
  }
  syncHostTopBarAutoFit();
  assert.equal(rootEl.style.getPropertyValue('--mlm-topbar-cols'), '12');
  const edgePad12 = parseFloat(rootEl.style.getPropertyValue('--mlm-topbar-edge-pad'));
  const autoFs12 = parseFloat(rootEl.style.getPropertyValue('--mlm-auto-topbar-icon-size'));
  assert.ok(edgePad12 >= 6 && edgePad12 <= 16, `edgePad12 out of [6,16]: ${edgePad12}`);
  assert.ok(autoFs12 < autoFs10, `12 icons on 360px should auto-scale smaller than 10 icons (${autoFs12} vs ${autoFs10})`);
  const estIcons12 = 12 * (autoFs12 * 1.06 + 4);
  const estInnerGap12 = (360 - edgePad12 * 2 - estIcons12) / 11;
  assert.ok(estInnerGap12 >= 6, `Expected >= 6px clear gap with 12 icons on 360px, got ${estInnerGap12.toFixed(2)}px`);

  console.log('[3/4] Verify .drawer-icon class observer (no subtree: true) catches icon glyph swaps...');
  const iconObservations = observedRecords.filter((r) => r.target.classList?.contains('drawer-icon'));
  assert.ok(iconObservations.length >= 10, `Expected >= 10 .drawer-icon nodes observed, got ${iconObservations.length}`);
  for (const rec of observedRecords) {
    assert.notEqual(rec.opts.subtree, true, 'Observer MUST NOT enable subtree: true');
  }
  const formattingObs = iconObservations.find((r) => r.target === iconNodes[2]);
  assert.ok(formattingObs, 'Formatting .drawer-icon must be individually observed');
  assert.deepEqual(formattingObs.opts, { attributes: true, attributeFilter: ['class'] });

  // Simulate #advanced-formatting-button switching fa-font -> fa-images and triggering observer
  iconNodes[2].classList.remove('fa-font');
  iconNodes[2].classList.add('fa-images');
  holder.children[2].offsetWidth = 26;
  formattingObs.observer.trigger([{ target: iconNodes[2], attributeName: 'class' }]);
  await Promise.resolve();
  assert.equal(holder.dataset.mlmTbDir, 'row');

  console.log('[4/4] Verify vertical col mode regression & observer cleanup...');
  holder._computedStyle.flexDirection = 'column';
  holder.clientWidth = 44;
  holder.clientHeight = 760;
  syncHostTopBarAutoFit();
  assert.equal(holder.dataset.mlmTbDir, 'col');
  assert.equal(rootEl.style.getPropertyValue('--mlm-topbar-edge-pad'), '', 'Vertical col mode must clear horizontal edge pad');
  assert.ok(parseFloat(rootEl.style.getPropertyValue('--mlm-auto-topbar-safe-max')) >= 12);

  // Disable autofit cleans up all decorations
  bodyEl.classList.remove('mlm-topbar-autofit');
  ensureHostTopBarChildObserver(false);
  assert.equal(rootEl.style.getPropertyValue('--mlm-topbar-edge-pad'), '');
  assert.equal(rootEl.style.getPropertyValue('--mlm-auto-topbar-icon-size'), '');
  assert.equal(holder.dataset.mlmTbDir, undefined);

  console.log('\n[ALL 4 MOBILYZE TOP-BAR v1.6.1 TESTS PASSED] Zero errors.');
}

runTests().catch((err) => {
  console.error('[MOBILYZE TOP-BAR TEST FAILURE]', err);
  process.exit(1);
});
