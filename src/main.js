// Application controller: document state, rendering, interaction, persistence.
import {
  createDocument,
  createTopic,
  createSheet,
  findTopic,
  findParent,
  isAncestor,
  countTopics,
  walk,
  uid,
  kindLabel,
} from './model.js';
import { computeLayout } from './layout.js';
import { mapMarkup, standaloneSvg } from './render.js';
import { measureTopic } from './text.js';
import { readXmind } from './xmind-read.js';
import { writeXmind } from './xmind-write.js';
import { getTheme, canvasBgForMode, themeNameForMode } from './theme.js';

const STORAGE_KEY = 'xmind-lite:doc:v1';
const FILE_VIEW_KEY = 'xmind-lite:file-views:v1';
// 聚焦时保证文字可读的最小缩放（10px 以下就看不清了）
const FOCUS_MIN_SCALE = 1;
const PREFS_KEY = 'xmind-lite:prefs:v1';

const $ = (sel) => document.querySelector(sel);
const svg = $('#map');
const viewport = $('#viewport');
const wrap = $('#canvas-wrap');
const statusEl = $('#status');
const tabsEl = $('#sheet-tabs');
const ctxMenu = $('#ctx-menu');
const fileInput = $('#file-input');
const dropMask = $('#drop-mask');
const zoomLabel = $('#zoom-label');

const app = {
  // 多标签页：app.tabs 保存每个文件的完整状态，下面这组字段始终代表“当前标签页”
  tabs: [],
  current: 0,
  sheets: [],
  active: 0,
  selected: null,
  fileName: '未命名.xmind',
  filePath: null,
  dirty: false,
  view: { x: 0, y: 0, scale: 1 },
  layout: null,
  history: [],
  hIndex: -1,
  editing: null,
  drag: null,
  suppressClick: false,
  viewMode: 'default', // default | eyecare | dark
  hintVisible: false, // 快捷键浮层
};

/* ------------------------------- helpers ------------------------------- */

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const currentSheet = () => app.sheets[app.active] || null;
const currentRoot = () => (currentSheet() ? currentSheet().root : null);

// 原生外壳（Electron）桥接；在浏览器里为 null
const desk = typeof window !== 'undefined' && window.xmindDesktop ? window.xmindDesktop : null;

function ensureXmindName(name) {
  return /\.xmind$/i.test(name || '') ? name : (name || '未命名') + '.xmind';
}

function baseName(p) {
  return String(p).split(/[\\\\/]/).pop();
}

function updateTitle() {
  const title = `${app.fileName}${app.dirty ? ' *' : ''} - XMind Lite`;
  document.title = title;
  if (desk) desk.setTitle(title);
}



/* ---------------------- 聚焦（选中主题的最佳视图） ---------------------- */

/** 视口中心附近的节点（用于“没有选中/选中不在视野内”时聚焦画布中心） */
function nodeNearViewportCenter() {
  if (!app.layout) return null;
  const rect = wrap.getBoundingClientRect();
  const cx = (rect.width / 2 - app.view.x) / app.view.scale;
  const cy = (rect.height / 2 - app.view.y) / app.view.scale;
  let best = null;
  let bestDist = Infinity;
  for (const n of app.layout.nodes) {
    const dx = Math.max(n.x - cx, 0, cx - (n.x + n.w));
    const dy = Math.max(n.y - cy, 0, cy - (n.y + n.h));
    const dist = Math.hypot(dx, dy);
    if (dist < bestDist) {
      bestDist = dist;
      best = n;
    }
  }
  return best;
}

function isNodeInViewport(node) {
  if (!node) return false;
  const rect = wrap.getBoundingClientRect();
  const x1 = node.x * app.view.scale + app.view.x;
  const y1 = node.y * app.view.scale + app.view.y;
  const x2 = (node.x + node.w) * app.view.scale + app.view.x;
  const y2 = (node.y + node.h) * app.view.scale + app.view.y;
  return x2 > 0 && x1 < rect.width && y2 > 0 && y1 < rect.height;
}

/**
 * 聚焦：把目标主题（含子树）按画布大小裁切适应到视口内。
 * - 有选中且可见 → 聚焦选中项
 * - 没有选中 / 选中跑出视野 → 自动取视口中心最近的主题
 */
function focusSelection(explicitId) {
  if (!app.layout) return;

  let id = explicitId || app.selected;
  let node = id ? app.layout.byId.get(id) : null;

  if (!node || !isNodeInViewport(node)) {
    const centerNode = nodeNearViewportCenter();
    if (centerNode) {
      id = centerNode.id;
      node = centerNode;
    }
  }
  if (!node) {
    fitView({ animate: true });
    return;
  }
  if (id !== app.selected) {
    app.selected = id;
    rerender();
    node = app.layout.byId.get(id);
    if (!node) {
      fitView({ animate: true });
      return;
    }
  }

  const topic = findTopic(currentRoot(), id);
  const ids = new Set([id]);
  if (topic) walk(topic, (t) => ids.add(t.id));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;
  for (const n of app.layout.nodes) {
    if (!ids.has(n.id)) continue;
    count += 1;
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.w > maxX) maxX = n.x + n.w;
    if (n.y + n.h > maxY) maxY = n.y + n.h;
  }
  if (!count) {
    fitView({ animate: true });
    return;
  }

  // 按画布可用区域计算“刚好装下子树”的比例
  const rect = wrap.getBoundingClientRect();
  const pad = 56;
  const bw = Math.max(maxX - minX, 1);
  const bh = Math.max(maxY - minY, 1);
  const fitScale = clamp(Math.min((rect.width - pad * 2) / bw, (rect.height - pad * 2) / bh), 0.1, 2.2);

  // 大树聚焦时如果只有 20%~40%，字会看不清：改用“最小可读比例”，把当前主题居中、按需裁切
  const cropped = fitScale < FOCUS_MIN_SCALE;
  const scale = cropped ? FOCUS_MIN_SCALE : fitScale;
  const target = cropped
    ? {
        scale,
        x: rect.width / 2 - (node.x + node.w / 2) * scale,
        y: rect.height / 2 - (node.y + node.h / 2) * scale,
      }
    : {
        scale,
        x: (rect.width - bw * scale) / 2 - minX * scale,
        y: (rect.height - bh * scale) / 2 - minY * scale,
      };
  animateViewTo(target);

  const label = (topic && topic.title) || '选中主题';
  toast(`已聚焦：${truncate(label, 20)} · ${Math.round(scale * 100)}%${cropped ? '（按可读比例裁切）' : ''}`);
}

/* --------------------------- 回到根节点 --------------------------- */

/** 选中中心主题并回到全局视图（从很深的子树里“退回来”） */
function goRoot() {
  const root = currentRoot();
  if (!root) return;
  if (app.selected !== root.id) {
    app.selected = root.id;
    rerender();
  }
  fitView({ animate: true });
  toast('已回到根节点');
}

/* -------------------- 按文件记住上次的视图状态 -------------------- */

let viewStates = loadViewStates();

function loadViewStates() {
  try {
    const raw = localStorage.getItem(FILE_VIEW_KEY);
    const data = raw ? JSON.parse(raw) : null;
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function fileViewKey(tab) {
  if (!tab) return null;
  if (tab.filePath) return 'path:' + String(tab.filePath).toLowerCase();
  if (tab.fileName && tab.fileName !== '未命名.xmind') return 'name:' + tab.fileName;
  return null;
}

let viewSaveTimer = null;
function persistViewStates() {
  clearTimeout(viewSaveTimer);
  viewSaveTimer = setTimeout(() => {
    try {
      const entries = Object.entries(viewStates).sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
      viewStates = Object.fromEntries(entries.slice(0, 120));
      localStorage.setItem(FILE_VIEW_KEY, JSON.stringify(viewStates));
    } catch {
      /* ignore */
    }
  }, 300);
}

/** 记录当前标签页的视图（缩放/位置/选中/画布）；force=false 时也会记录，只是延迟落盘 */
function rememberView(force = false) {
  const tab = app.tabs[app.current];
  const key = fileViewKey(tab);
  if (!key || !tab) return;
  viewStates[key] = {
    view: { x: app.view.x, y: app.view.y, scale: app.view.scale },
    selected: app.selected,
    active: app.active,
    updatedAt: Date.now(),
  };
  if (force) persistViewStates();
  else persistViewStates();
}

/** 读取某个文件上次的视图状态（没有则返回 null —— 第一次打开） */
function recallView(tab) {
  const key = fileViewKey(tab);
  if (!key) return null;
  const saved = viewStates[key];
  if (!saved || !saved.view || typeof saved.view.scale !== 'number') return null;
  if (!Number.isFinite(saved.view.x) || !Number.isFinite(saved.view.y)) return null;
  if (saved.view.scale < 0.15 || saved.view.scale > 1.25 * 3) return null;
  return saved;
}

/* ------------------------------- 文件标签页 ------------------------------- */

let tabSeq = 0;

function makeTabState(init = {}) {
  tabSeq += 1;
  const sheets = init.sheets && init.sheets.length ? init.sheets : createDocument();
  return {
    key: `tab-${tabSeq}-${Math.random().toString(36).slice(2, 6)}`,
    sheets,
    active: 0,
    selected: sheets[0].root.id,
    fileName: init.fileName || '未命名.xmind',
    filePath: init.filePath || null,
    dirty: false,
    history: [],
    hIndex: -1,
    view: { x: 0, y: 0, scale: 1 },
  };
}

/** 把当前编辑状态写回 tabs[current]（对象引用共享，不需要深拷贝） */
function stashTab() {
  const tab = app.tabs[app.current];
  if (!tab) return;
  tab.sheets = app.sheets;
  tab.active = app.active;
  tab.selected = app.selected;
  tab.fileName = app.fileName;
  tab.filePath = app.filePath;
  tab.dirty = app.dirty;
  tab.history = app.history;
  tab.hIndex = app.hIndex;
  tab.view = { ...app.view };
  rememberView();
}

function loadTabState(index, { fit = false } = {}) {
  if (!app.tabs.length) app.tabs.push(makeTabState());
  app.current = clamp(index, 0, app.tabs.length - 1);
  const tab = app.tabs[app.current];
  app.sheets = tab.sheets && tab.sheets.length ? tab.sheets : createDocument();
  tab.sheets = app.sheets;
  app.active = clamp(tab.active || 0, 0, app.sheets.length - 1);
  const root = app.sheets[app.active].root;
  app.selected = tab.selected && findTopic(root, tab.selected) ? tab.selected : root.id;
  app.fileName = tab.fileName || '未命名.xmind';
  app.filePath = tab.filePath || null;
  app.dirty = !!tab.dirty;
  app.history = Array.isArray(tab.history) ? tab.history : [];
  app.hIndex = Number.isInteger(tab.hIndex) ? tab.hIndex : -1;
  app.view = tab.view ? { ...tab.view } : { x: 0, y: 0, scale: 1 };
  rerender();
  if (fit) fitView();
  else applyView();
  updateTitle();
  renderFileTabs();
  syncControls();
}

/** 空白未改动的标签页（可以直接被打开的文件复用） */
function isTabPristine(tab) {
  if (!tab) return true;
  if (tab.filePath || tab.dirty) return false;
  if (tab.fileName && tab.fileName !== '未命名.xmind') return false;
  if (!Array.isArray(tab.sheets) || tab.sheets.length !== 1) return false;
  const sheet = tab.sheets[0];
  if (!sheet || !sheet.root) return true;
  if ((sheet.root.children || []).length) return false;
  const title = String(sheet.root.title || '').trim();
  return title === '' || title === '中心主题';
}

function switchTab(index) {
  if (index === app.current) return;
  endEditing(true);
  stashTab();
  loadTabState(index);
}

function newTab(init) {
  endEditing(true);
  stashTab();
  app.tabs.push(makeTabState(init || {}));
  loadTabState(app.tabs.length - 1, { fit: !init });
  autosave();
}

function closeTab(index) {
  const tab = app.tabs[index];
  if (!tab) return;
  if (index === app.current) stashTab();
  if (tab.dirty && !confirm(`“${tab.fileName}”有未保存的修改，确定关闭吗？`)) return;
  const closingKey = fileViewKey(tab);
  if (closingKey && tab.view) {
    viewStates[closingKey] = { view: tab.view, selected: tab.selected, active: tab.active, updatedAt: Date.now() };
    persistViewStates();
  }
  app.tabs.splice(index, 1);
  if (!app.tabs.length) app.tabs.push(makeTabState());
  let next = app.current;
  if (index < app.current) next = app.current - 1;
  else if (index === app.current) next = Math.min(index, app.tabs.length - 1);
  app.current = clamp(next, 0, app.tabs.length - 1);
  loadTabState(app.current);
  autosave();
  renderFileTabs();
}

function cycleTab(delta) {
  if (app.tabs.length < 2) return;
  switchTab((app.current + delta + app.tabs.length) % app.tabs.length);
}

function renderFileTabs() {
  const bar = $('#file-tabs');
  if (!bar) return;
  bar.textContent = '';
  app.tabs.forEach((tab, i) => {
    const el = document.createElement('div');
    el.className = 'file-tab' + (i === app.current ? ' active' : '') + (tab.dirty ? ' dirty' : '');
    el.dataset.index = String(i);
    el.title = tab.filePath || tab.fileName;

    const name = document.createElement('span');
    name.className = 'file-tab-name';
    name.textContent = String(tab.fileName || '未命名.xmind').replace(/\.xmind$/i, '');
    el.appendChild(name);

    if (tab.dirty) {
      const dot = document.createElement('span');
      dot.className = 'file-tab-dirty';
      dot.textContent = '●';
      el.appendChild(dot);
    }

    const close = document.createElement('span');
    close.className = 'file-tab-close';
    close.textContent = '×';
    close.title = '关闭 (Ctrl+W)';
    close.addEventListener('mousedown', (e) => e.stopPropagation());
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      closeTab(i);
    });
    el.appendChild(close);

    el.addEventListener('click', () => switchTab(i));
    el.addEventListener('auxclick', (e) => {
      if (e.button === 1) {
        e.preventDefault();
        closeTab(i);
      }
    });
    bar.appendChild(el);
  });

  const add = document.createElement('div');
  add.className = 'file-tab-add';
  add.textContent = '+';
  add.title = '新建标签页 (Ctrl+T)';
  add.addEventListener('click', () => newTab());
  bar.appendChild(add);

  const active = bar.querySelector('.file-tab.active');
  if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

let toastTimer = null;
function toast(message, isError = false) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ------------------------------- rendering ------------------------------ */

function rerender({ keepView = true } = {}) {
  const sheet = currentSheet();
  if (!sheet) return;
  app.layout = computeLayout(sheet.root, {
    structure: sheet.structure,
    measure: measureTopic,
  });
  const { edges, nodes } = mapMarkup(app.layout, viewThemeName(), app.selected);
  viewport.innerHTML = edges + nodes;
  applyView();
  updateZoomLabel();
  updateStatus();
  renderTabs();
  renderFileTabs();
  syncControls();
  if (!keepView) fitView();
}

function viewThemeName() {
  return themeNameForMode(app.viewMode);
}

function applyView() {
  const { x, y, scale } = app.view;
  viewport.setAttribute('transform', `translate(${x},${y}) scale(${scale})`);
  const bg = canvasBgForMode(getTheme(viewThemeName()), app.viewMode);
  document.documentElement.style.setProperty('--canvas-bg', bg);
  wrap.style.background = bg;
  document.body.classList.toggle('dark', app.viewMode === 'dark');
}

/* ---------------------------- 快捷键浮层 ---------------------------- */

function applyHintVisibility() {
  const hint = $('#hint');
  if (!hint) return;
  hint.classList.toggle('hidden', !app.hintVisible);
  document.body.classList.toggle('has-hint', !!app.hintVisible);
}

function setHintVisible(on, { persist = true, notify = true } = {}) {
  app.hintVisible = !!on;
  if (persist) savePrefs({ hintVisible: app.hintVisible });
  applyHintVisibility();
  if (notify && desk && desk.setHintState) desk.setHintState(app.hintVisible);
  return app.hintVisible;
}

/* ------------------------------- 全屏 ------------------------------- */

let fullscreenOn = false;

function syncFullscreenButton(on) {
  fullscreenOn = !!on;
  const btn = $('#btn-fullscreen');
  if (!btn) return;
  btn.classList.toggle('on', fullscreenOn);
  btn.title = fullscreenOn ? '退出全屏 (F11 / Esc)' : '全屏 (F11)';
}

async function toggleFullscreen(force) {
  const want = typeof force === 'boolean' ? force : !fullscreenOn;
  try {
    if (desk && desk.setFullscreen) {
      const on = await desk.setFullscreen(want);
      syncFullscreenButton(on);
    } else if (document.fullscreenElement || want) {
      if (want) await document.documentElement.requestFullscreen();
      else if (document.fullscreenElement) await document.exitFullscreen();
      syncFullscreenButton(!!document.fullscreenElement);
    }
    toast(fullscreenOn ? '已进入全屏（F11 / Esc 退出）' : '已退出全屏');
  } catch (err) {
    toast('切换全屏失败：' + err.message, true);
  }
}

/* ---------------------------- 护眼绿背景 ---------------------------- */

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    const data = raw ? JSON.parse(raw) : null;
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function savePrefs(patch) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loadPrefs(), ...patch }));
  } catch {
    /* ignore */
  }
}

function syncEyeCareSelect() {
  const sel = $('#sel-view');
  if (sel) sel.value = app.viewMode;
}

const VIEW_MODE_LABEL = { default: '默认背景', eyecare: '护眼绿背景', dark: '深色模式' };

function setViewMode(mode, { animate = false } = {}) {
  app.viewMode = ['default', 'eyecare', 'dark'].includes(mode) ? mode : 'default';
  savePrefs({ viewMode: app.viewMode });
  document.body.classList.toggle('dark', app.viewMode === 'dark');
  rerender();
  syncEyeCareSelect();
  if (animate) toast('外观：' + VIEW_MODE_LABEL[app.viewMode]);
}

function toggleEyeCare() {
  setViewMode(app.viewMode === 'eyecare' ? 'default' : 'eyecare', { animate: true });
}

function updateZoomLabel() {
  zoomLabel.textContent = Math.round(app.view.scale * 100) + '%';
}

function updateStatus() {
  const sheet = currentSheet();
  if (!sheet) return;
  const total = countTopics(sheet.root);
  const selected = app.selected ? findTopic(sheet.root, app.selected) : null;
  const parts = [`${total} 个主题`, kindLabel(sheet.structure)];
  if (selected) parts.push(`已选中：${truncate(selected.title || '(空)', 24)}`);
  statusEl.textContent = parts.join(' · ');
}

function renderTabs() {
  tabsEl.innerHTML = '';
  if (app.sheets.length <= 1) return;
  app.sheets.forEach((sheet, i) => {
    const el = document.createElement('div');
    el.className = 'sheet-tab' + (i === app.active ? ' active' : '');
    el.textContent = sheet.title || `画布 ${i + 1}`;
    el.onclick = () => {
      app.active = i;
      app.selected = sheet.root.id;
      rerender();
      fitView();
    };
    tabsEl.appendChild(el);
  });
}

function syncControls() {
  const sheet = currentSheet();
  if (!sheet) return;
  $('#sel-structure').value = sheet.structure;
  $('#btn-undo').disabled = app.hIndex <= 0;
  $('#btn-redo').disabled = app.hIndex >= app.history.length - 1;
}

function truncate(s, n) {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

/* -------------------------------- viewport ------------------------------- */

function fitView({ animate = false } = {}) {
  if (!app.layout) return;
  const b = app.layout.bounds;
  const rect = wrap.getBoundingClientRect();
  const pad = 70;
  const sx = (rect.width - pad * 2) / Math.max(b.width, 1);
  const sy = (rect.height - pad * 2) / Math.max(b.height, 1);
  const scale = clamp(Math.min(sx, sy), 0.08, 1.5);
  const target = {
    scale,
    x: (rect.width - b.width * scale) / 2 - b.x * scale,
    y: (rect.height - b.height * scale) / 2 - b.y * scale,
  };
  if (animate) {
    animateViewTo(target);
    return;
  }
  app.view.x = target.x;
  app.view.y = target.y;
  app.view.scale = target.scale;
  applyView();
  updateZoomLabel();
}

/* --------------------------- 视图动画（平滑过渡） --------------------------- */

let viewRaf = 0;
let viewFinishTimer = 0;

function cancelViewAnimation() {
  if (viewRaf) {
    cancelAnimationFrame(viewRaf);
    viewRaf = 0;
  }
  if (viewFinishTimer) {
    clearTimeout(viewFinishTimer);
    viewFinishTimer = 0;
  }
}

function prefersReducedMotion() {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** 平滑移动到目标视图；缩放按几何级数插值，视觉上更自然 */
function animateViewTo(target, { duration = 340 } = {}) {
  cancelViewAnimation();
  const from = { x: app.view.x, y: app.view.y, scale: app.view.scale };
  const to = {
    x: target.x,
    y: target.y,
    scale: Math.max(0.05, target.scale),
  };
  const unchanged =
    Math.abs(from.x - to.x) < 0.5 &&
    Math.abs(from.y - to.y) < 0.5 &&
    Math.abs(from.scale - to.scale) < 1e-4;

  const finish = () => {
    app.view.x = to.x;
    app.view.y = to.y;
    app.view.scale = to.scale;
    applyView();
    updateZoomLabel();
    rememberView();
  };

  if (unchanged || duration <= 0 || prefersReducedMotion()) {
    finish();
    return;
  }

  const start = performance.now();
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const ratio = to.scale / from.scale;

  let done = false;
  const settle = () => {
    if (done) return;
    done = true;
    cancelViewAnimation();
    finish();
  };

  const step = (now) => {
    if (done) return;
    const t = Math.min(1, (now - start) / duration);
    const k = easeInOutCubic(t);
    app.view.x = from.x + (to.x - from.x) * k;
    app.view.y = from.y + (to.y - from.y) * k;
    app.view.scale = from.scale * Math.pow(ratio, k);
    applyView();
    updateZoomLabel();
    if (t < 1) viewRaf = requestAnimationFrame(step);
    else settle();
  };

  viewRaf = requestAnimationFrame(step);
  // 兜底：窗口被遮挡/最小化时 rAF 会被浏览器节流，这里保证动画一定会结束并落到目标视图
  viewFinishTimer = setTimeout(settle, duration + 80);
}

function zoomAt(factor, px, py) {
  cancelViewAnimation();
  if (app.editing) endEditing(true);
  const next = clamp(app.view.scale * factor, 0.08, 4);
  const k = next / app.view.scale;
  app.view.x = px - (px - app.view.x) * k;
  app.view.y = py - (py - app.view.y) * k;
  app.view.scale = next;
  applyView();
  updateZoomLabel();
}

function screenToModel(clientX, clientY) {
  const rect = svg.getBoundingClientRect();
  return {
    x: (clientX - rect.left - app.view.x) / app.view.scale,
    y: (clientY - rect.top - app.view.y) / app.view.scale,
  };
}

/* -------------------------------- history -------------------------------- */

function snapshot() {
  return JSON.stringify({ sheets: app.sheets, active: app.active, fileName: app.fileName });
}

// 撤销历史占用上限：步数 + 字节数（大文件时不至于把内存吃满）
const HISTORY_MAX_STEPS = 60;
const HISTORY_MAX_BYTES = 8 * 1024 * 1024;

function trimHistory() {
  let bytes = 0;
  for (const snap of app.history) bytes += snap.length;
  while (
    app.history.length > 1 &&
    (app.history.length > HISTORY_MAX_STEPS || bytes > HISTORY_MAX_BYTES)
  ) {
    bytes -= app.history[0].length;
    app.history.shift();
    app.hIndex = Math.max(0, app.hIndex - 1);
  }
}

function commit({ dirty = true } = {}) {
  const snap = snapshot();
  if (dirty) {
    app.dirty = true;
    updateTitle();
  }
  if (app.history[app.hIndex] === snap) return;
  app.history = app.history.slice(0, app.hIndex + 1);
  app.history.push(snap);
  trimHistory();
  app.hIndex = app.history.length - 1;
  stashTab();
  autosave();
  syncControls();
}

function restoreSnapshot(snap) {
  const data = JSON.parse(snap);
  app.sheets = data.sheets;
  app.active = Math.min(data.active, app.sheets.length - 1);
  app.fileName = data.fileName;
  if (!findTopic(currentRoot(), app.selected)) app.selected = currentRoot().id;
  app.dirty = true;
  stashTab();
  updateTitle();
  rerender();
  syncControls();
}

function undo() {
  if (app.hIndex <= 0) return;
  app.hIndex -= 1;
  restoreSnapshot(app.history[app.hIndex]);
  autosave();
}

function redo() {
  if (app.hIndex >= app.history.length - 1) return;
  app.hIndex += 1;
  restoreSnapshot(app.history[app.hIndex]);
  autosave();
}

/* ------------------------------ persistence ------------------------------ */

let autosaveTimer = null;
function autosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    try {
      stashTab();
      const tabs = app.tabs.map((tab) => {
        const history = tab.history.slice(-40);
        return {
          key: tab.key,
          sheets: tab.sheets,
          active: tab.active,
          selected: tab.selected,
          fileName: tab.fileName,
          filePath: tab.filePath,
          dirty: tab.dirty,
          history,
          hIndex: Math.max(0, tab.hIndex - (tab.history.length - history.length)),
          view: tab.view,
        };
      });
      const persist = (payload) => localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      const base = { version: 2, current: app.current, savedAt: Date.now() };
      try {
        persist({ ...base, tabs });
      } catch {
        // 超配额：先丢掉历史，再不行只保留当前标签页
        persist({ ...base, tabs: tabs.map((t) => ({ ...t, history: [], hIndex: -1 })) });
      }
    } catch {
      /* quota exceeded – ignore */
    }
  }, 400);
}

function restoreAutosave() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (!data) return false;

    if (Array.isArray(data.tabs) && data.tabs.length) {
      app.tabs = data.tabs
        .filter((t) => t && Array.isArray(t.sheets) && t.sheets.length && t.sheets[0].root)
        .map((t) => ({ ...makeTabState(), ...t, key: t.key || makeTabState().key }));
      if (!app.tabs.length) return false;
      app.current = clamp(data.current || 0, 0, app.tabs.length - 1);
      return true;
    }

    // 旧版单文档格式
    if (Array.isArray(data.sheets) && data.sheets.length) {
      app.tabs = [makeTabState({ sheets: data.sheets, fileName: data.fileName })];
      app.current = 0;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/* -------------------------------- editing -------------------------------- */

function positionEditor(el, node) {
  const rect = wrap.getBoundingClientRect();
  const scale = app.view.scale;
  el.style.left = rect.left + app.view.x + node.x * scale + 'px';
  el.style.top = rect.top + app.view.y + node.y * scale + 'px';
  el.style.width = Math.max(60, node.w * scale) + 'px';
  el.style.height = Math.max(32, node.h * scale) + 'px';
  el.style.fontSize = node.fontSize * scale + 'px';
  el.style.fontWeight = String(node.weight);
  el.style.padding = `${node.padY * scale}px ${node.padX * scale}px`;
}

function startEditing(id) {
  if (!id) return;
  const node = app.layout && app.layout.byId.get(id);
  const topic = findTopic(currentRoot(), id);
  if (!node || !topic) return;
  endEditing(true);

  const ta = document.createElement('textarea');
  ta.className = 'node-editor';
  ta.value = topic.title;
  positionEditor(ta, node);
  document.body.appendChild(ta);
  ta.focus();
  ta.select();

  const state = { id, el: ta, done: false };
  app.editing = state;

  const finish = (commitText, value) => {
    if (state.done) return;
    state.done = true;
    app.editing = null;
    ta.remove();
    if (!commitText) return;
    const t = findTopic(currentRoot(), id);
    if (!t) return;
    const next = value.replace(/\r?\n/g, ' ').trim();
    if (next === t.title) return;
    t.title = next;
    commit();
    rerender();
  };

  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      finish(true, ta.value);
      addChild(id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
      rerender();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const value = ta.value;
      finish(true, value);
      addChild(id);
    }
  });
  ta.addEventListener('blur', () => finish(true, ta.value));
  ta.dataset.nodeId = id;
}

function endEditing(commitText) {
  const state = app.editing;
  if (!state) return;
  const value = state.el.value;
  state.el.blur();
  if (!state.done) {
    state.done = true;
    app.editing = null;
    state.el.remove();
    if (commitText) {
      const t = findTopic(currentRoot(), state.id);
      const next = value.replace(/\r?\n/g, ' ').trim();
      if (t && next !== t.title) {
        t.title = next;
        commit();
        rerender();
      }
    }
  }
}

/* ----------------------------- mutations ----------------------------- */

function applyChange({ refit = false } = {}) {
  commit();
  rerender();
  if (refit) fitView();
}

function addChild(parentId) {
  const parent = findTopic(currentRoot(), parentId);
  if (!parent) return;
  const topic = createTopic('新主题');
  parent.children.push(topic);
  parent.collapsed = false;
  app.selected = topic.id;
  applyChange();
  startEditing(topic.id);
}

function addSibling(id) {
  const root = currentRoot();
  const parent = findParent(root, id);
  if (!parent) {
    addChild(id);
    return;
  }
  const topic = createTopic('新主题');
  const index = parent.children.findIndex((c) => c.id === id);
  parent.children.splice(index + 1, 0, topic);
  app.selected = topic.id;
  applyChange();
  startEditing(topic.id);
}

function deleteTopic(id) {
  const root = currentRoot();
  if (!root || root.id === id) {
    toast('中心主题不能删除', true);
    return;
  }
  const topic = findTopic(root, id);
  if (!topic) return;
  if (topic.children.length && !confirm(`“${topic.title}”还有 ${topic.children.length} 个子主题，确定一起删除吗？`)) return;
  const parent = findParent(root, id);
  if (!parent) return;
  parent.children = parent.children.filter((c) => c.id !== id);
  app.selected = parent.id;
  applyChange();
}

function moveTopic(id, newParentId) {
  const root = currentRoot();
  if (id === root.id || id === newParentId) return;
  const topic = findTopic(root, id);
  const newParent = findTopic(root, newParentId);
  if (!topic || !newParent) return;
  if (isAncestor(topic, newParent)) {
    toast('不能移动到自己的子主题里', true);
    return;
  }
  const oldParent = findParent(root, id);
  if (!oldParent) return;
  oldParent.children = oldParent.children.filter((c) => c.id !== id);
  newParent.children.push(topic);
  newParent.collapsed = false;
  app.selected = id;
  applyChange();
}

function toggleCollapse(id) {
  const topic = findTopic(currentRoot(), id);
  if (!topic || !topic.children.length) return;
  topic.collapsed = !topic.collapsed;
  applyChange();
}

/** 折叠 / 展开当前选中主题 */
function setSelectedCollapsed(collapsed, { silent = false } = {}) {
  const id = app.selected;
  const topic = id ? findTopic(currentRoot(), id) : null;
  if (!topic) return false;
  if (!topic.children || !topic.children.length) {
    if (!silent) toast('该主题没有子主题');
    return false;
  }
  if (topic.collapsed === collapsed) {
    if (!silent) toast(collapsed ? '该主题已经是折叠状态' : '该主题已经是展开状态');
    return false;
  }
  topic.collapsed = collapsed;
  applyChange({ refit: true });
  toast((collapsed ? '已折叠：' : '已展开：') + truncate(topic.title || '(未命名)', 20));
  return true;
}

function collapseSelected() {
  setSelectedCollapsed(true);
}

function expandSelected() {
  setSelectedCollapsed(false);
}

/** 全部折叠 / 全部展开（中心主题保持展开，否则会只剩一个节点） */
function setAllCollapsed(collapsed) {
  const root = currentRoot();
  if (!root) return;
  let changed = 0;
  walk(root, (topic, depth) => {
    if (!topic.children || !topic.children.length) return true;
    if (depth === 0) return true;
    if (topic.collapsed !== collapsed) {
      topic.collapsed = collapsed;
      changed += 1;
    }
    return true;
  });
  if (!changed) {
    toast(collapsed ? '已经是全部折叠状态' : '已经是全部展开状态');
    return;
  }
  applyChange();
  fitView({ animate: true });
  toast(
    collapsed
      ? `已折叠所有分支（${changed} 个主题）`
      : `已展开所有分支（${changed} 个主题）`,
  );
}

function collapseAll() {
  setAllCollapsed(true);
}

function expandAll() {
  setAllCollapsed(false);
}

function setTitle(id, title) {
  const topic = findTopic(currentRoot(), id);
  if (!topic || topic.title === title) return;
  topic.title = title;
  applyChange();
}

async function editNotes(id) {
  const topic = findTopic(currentRoot(), id);
  if (!topic) return;
  const value = await askText({
    title: '备注',
    value: topic.notes || '',
    multiline: true,
    hint: 'Ctrl+Enter 保存 · Esc 取消',
  });
  if (value === null) return;
  topic.notes = value;
  applyChange();
}

async function editLabels(id) {
  const topic = findTopic(currentRoot(), id);
  if (!topic) return;
  const value = await askText({
    title: '标签',
    value: (topic.labels || []).join(', '),
    placeholder: '用逗号分隔，留空清除',
    hint: '多个标签用逗号分隔 · 留空则清除',
  });
  if (value === null) return;
  topic.labels = value
    .split(/[,，]/)
    .map((v) => v.trim())
    .filter(Boolean);
  applyChange();
}

function toggleMarker(id, markerId) {
  const topic = findTopic(currentRoot(), id);
  if (!topic) return;
  const set = new Set(topic.markers || []);
  if (set.has(markerId)) set.delete(markerId);
  else set.add(markerId);
  topic.markers = [...set];
  applyChange();
}

/* --------------------------- selection helpers --------------------------- */

function selectNode(id) {
  if (app.selected === id) return;
  app.selected = id;
  rerender();
}

function nodeAt(clientX, clientY) {
  const el = document.elementFromPoint(clientX, clientY);
  if (!el) return null;
  const g = el.closest ? el.closest('g.node') : null;
  return g ? g.getAttribute('data-id') : null;
}

function nodeById(id) {
  return app.layout ? app.layout.byId.get(id) || null : null;
}

function moveSelection(direction) {
  if (!app.layout) return;
  const from = nodeById(app.selected);
  if (!from) {
    selectNode(currentRoot().id);
    return;
  }
  const fx = from.x + from.w / 2;
  const fy = from.y + from.h / 2;
  const dirs = {
    left: [-1, 0],
    right: [1, 0],
    up: [0, -1],
    down: [0, 1],
  };
  const [dx, dy] = dirs[direction];
  let best = null;
  let bestScore = Infinity;
  for (const n of app.layout.nodes) {
    if (n.id === from.id) continue;
    const nx = n.x + n.w / 2;
    const ny = n.y + n.h / 2;
    const vx = nx - fx;
    const vy = ny - fy;
    const primary = vx * dx + vy * dy;
    if (primary <= 4) continue;
    const perp = Math.abs(vx * dy - vy * dx);
    const score = primary + perp * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = n;
    }
  }
  if (best) selectNode(best.id);
}

/* ------------------------------- file I/O ------------------------------- */

/** 把已读取的二进制内容装进一个标签页 */
async function openBuffer(buffer, name, filePath = null) {
  const { sheets, meta } = await readXmind(buffer);

  // 同一个文件已经打开 → 直接切过去
  if (filePath) {
    const existing = app.tabs.findIndex((t) => t.filePath && t.filePath === filePath);
    if (existing >= 0) {
      if (existing !== app.current) switchTab(existing);
      toast('该文件已在打开的标签页中');
      return;
    }
  }

  endEditing(true);
  stashTab();

  const tab = makeTabState({ sheets, fileName: name || '未命名.xmind', filePath });
  if (meta && meta.activeSheetId) {
    const idx = sheets.findIndex((s2) => s2.id === meta.activeSheetId);
    if (idx >= 0) tab.active = idx;
  }
  tab.selected = tab.sheets[tab.active].root.id;

  let index;
  if (isTabPristine(app.tabs[app.current])) {
    index = app.current;
    app.tabs[index] = tab;
  } else {
    app.tabs.push(tab);
    index = app.tabs.length - 1;
  }

  const saved = recallView(tab);
  if (saved) {
    tab.view = { ...saved.view };
    if (Number.isInteger(saved.active) && saved.active >= 0 && saved.active < tab.sheets.length) {
      tab.active = saved.active;
    }
    const activeRoot = tab.sheets[tab.active].root;
    if (saved.selected && findTopic(activeRoot, saved.selected)) tab.selected = saved.selected;
    loadTabState(index, { fit: false });
    applyView();
    updateZoomLabel();
  } else {
    loadTabState(index, { fit: true });
  }
  commit({ dirty: false });
  autosave();
  toast(
    `已打开：${app.fileName}（共 ${app.tabs.length} 个标签页，${countTopics(currentRoot())} 个主题）` +
      (saved ? ' · 已恢复上次视图' : ''),
  );
}

async function openFile(file) {
  try {
    const filePath = desk && desk.getPathForFile ? desk.getPathForFile(file) : null;
    await openBuffer(await file.arrayBuffer(), file.name, filePath);
  } catch (err) {
    console.error(err);
    toast('打开失败：' + file.name + ' - ' + err.message, true);
  }
}

// 多个打开请求串行执行，避免并发时都判定当前标签页为空白页而互相覆盖
let openQueue = Promise.resolve();
function enqueueOpen(fn) {
  openQueue = openQueue.then(fn, fn);
  return openQueue;
}

/** 一次打开多个文件（每个文件一个标签页） */
async function openFiles(fileList) {
  const files = [...fileList].filter((f) => f && /\.xmind$/i.test(f.name));
  if (!files.length) return;
  for (const file of files) await openFile(file);
}

async function openViaDialog() {
  if (!desk) {
    fileInput.click();
    return;
  }
  try {
    const payloads = await desk.openDialog();
    if (!payloads || !payloads.length) return;
    for (const payload of payloads) await openBuffer(payload.data, payload.name, payload.path);
  } catch (err) {
    console.error(err);
    toast('打开失败：' + err.message, true);
  }
}

async function saveFile({ saveAs = false } = {}) {
  try {
    const blob = await writeXmind(app.sheets, {
      activeId: currentSheet() && currentSheet().id,
      type: 'blob',
    });
    const name = ensureXmindName(app.fileName);

    if (desk) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let target = app.filePath;
      if (saveAs || !target) {
        target = await desk.saveAs(name, bytes);
        if (!target) return;
        app.filePath = target;
        app.fileName = baseName(target);
      } else {
        await desk.saveTo(target, bytes);
      }
      app.dirty = false;
      updateTitle();
      toast('已保存：' + target);
      return;
    }

    download(blob, name);
    app.dirty = false;
    updateTitle();
    toast('已保存：' + name);
  } catch (err) {
    console.error(err);
    toast('保存失败：' + err.message, true);
  }
}

async function exportPng() {
  try {
    const sheet = currentSheet();
    const themeName = viewThemeName();
    const bg = canvasBgForMode(getTheme(themeName), app.viewMode);
    const svgText = standaloneSvg(app.layout, themeName, app.selected, 2, bg);
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('SVG 渲染失败'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.width || 1200;
    canvas.height = img.height || 800;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    URL.revokeObjectURL(url);
    const imageBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const pngName = app.fileName.replace(/\.xmind$/i, '') + '.png';

    if (desk) {
      const target = await desk.exportPng(pngName, new Uint8Array(await imageBlob.arrayBuffer()));
      if (target) toast('已导出图片：' + target);
      return;
    }
    download(imageBlob, pngName);
    toast('已导出图片');
  } catch (err) {
    console.error(err);
    toast('导出失败：' + err.message, true);
  }
}

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ----------------------------- interactions ----------------------------- */

function bindEvents() {
  fileInput.onchange = async () => {
    const files = fileInput.files ? [...fileInput.files] : [];
    fileInput.value = '';
    if (files.length) await openFiles(files);
  };
  bindFileMenu();
  $('#btn-undo').onclick = undo;
  $('#btn-redo').onclick = redo;
  $('#btn-zoom-in').onclick = () => {
    const r = wrap.getBoundingClientRect();
    zoomAt(1.2, r.width / 2, r.height / 2);
  };
  $('#btn-zoom-out').onclick = () => {
    const r = wrap.getBoundingClientRect();
    zoomAt(1 / 1.2, r.width / 2, r.height / 2);
  };
  $('#btn-fit').onclick = () => fitView({ animate: true });
  const focusBtn = $('#btn-focus');
  if (focusBtn) focusBtn.onclick = () => focusSelection();
  const rootBtn = $('#btn-root');
  if (rootBtn) rootBtn.onclick = () => goRoot();
  const hintClose = document.querySelector('#hint .hint-close');
  if (hintClose) {
    hintClose.onclick = (e) => {
      e.stopPropagation();
      setHintVisible(false);
      toast('已隐藏快捷键说明（帮助 → 快捷键说明 可重新打开）');
    };
  }

  const fsBtn = $('#btn-fullscreen');
  if (fsBtn) fsBtn.onclick = () => toggleFullscreen();
  if (desk && desk.onFullscreenChange) {
    desk.onFullscreenChange((on) => syncFullscreenButton(on));
    desk.isFullscreen().then((on) => syncFullscreenButton(on)).catch(() => {});
  } else {
    document.addEventListener('fullscreenchange', () => syncFullscreenButton(!!document.fullscreenElement));
  }

  const viewSel = $('#sel-view');
  if (viewSel) {
    viewSel.onchange = (e) => setViewMode(e.target.value, { animate: true });
  }

  $('#sel-structure').onchange = (e) => {
    const sheet = currentSheet();
    if (!sheet) return;
    sheet.structure = e.target.value;
    applyChange({ refit: true });
  };

  // pointer interactions
  svg.addEventListener('mousedown', onPointerDown);
  window.addEventListener('mousemove', onPointerMove);
  window.addEventListener('mouseup', onPointerUp);
  svg.addEventListener('click', onClick);
  svg.addEventListener('dblclick', onDoubleClick);
  svg.addEventListener('contextmenu', onContextMenu);

  wrap.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = wrap.getBoundingClientRect();
        const factor = Math.exp(-e.deltaY * 0.0016);
        zoomAt(factor, e.clientX - rect.left, e.clientY - rect.top);
      } else {
        app.view.x -= e.deltaX;
        app.view.y -= e.deltaY;
        applyView();
      }
    },
    { passive: false },
  );

  window.addEventListener('keydown', onKeyDown);

  // 点击空白处收起浮动菜单（右键菜单 / 文件下拉）
  document.addEventListener(
    'mousedown',
    (e) => {
      if (ctxMenu.hidden) return;
      if (e.target.closest && e.target.closest('#ctx-menu')) return;
      if (e.target.closest && e.target.closest('#btn-file-menu')) return;
      hideCtx();
    },
    true,
  );

  // drag & drop files
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) {
      dragDepth += 1;
      dropMask.classList.add('show');
    }
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) dropMask.classList.remove('show');
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropMask.classList.remove('show');
    const files = e.dataTransfer && e.dataTransfer.files ? [...e.dataTransfer.files] : [];
    const xmindFiles = files.filter((f) => /\.xmind$/i.test(f.name));
    if (xmindFiles.length) openFiles(xmindFiles);
  });

  window.addEventListener('beforeunload', () => {
    stashTab();
    rememberView(true);
    if (app.history[app.hIndex]) autosave();
  });

  window.addEventListener('resize', () => {
    // keep the map in view roughly
    applyView();
  });
}

function onPointerDown(e) {
  if (e.button !== 0) return;
  if (app.editing) endEditing(true);

  const target = e.target;
  const toggle = target.closest && target.closest('.collapse');
  if (toggle) return;

  const nodeEl = target.closest && target.closest('g.node');
  if (nodeEl) {
    const id = nodeEl.getAttribute('data-id');
    selectNode(id);
    app.drag = {
      mode: 'node',
      id,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      moved: false,
    };
    return;
  }

  cancelViewAnimation();
  app.drag = { mode: 'pan', startX: e.clientX, startY: e.clientY, originX: app.view.x, originY: app.view.y, active: true };
  svg.classList.add('panning');
}

function onPointerMove(e) {
  const drag = app.drag;
  if (!drag) return;

  if (drag.mode === 'pan') {
    app.view.x = drag.originX + (e.clientX - drag.startX);
    app.view.y = drag.originY + (e.clientY - drag.startY);
    applyView();
    return;
  }

  const dx = e.clientX - drag.startX;
  const dy = e.clientY - drag.startY;
  if (!drag.active && Math.hypot(dx, dy) < 4) return;
  drag.active = true;
  drag.moved = true;

  const targetId = nodeAt(e.clientX, e.clientY);
  document.querySelectorAll('g.node.drop-target').forEach((el) => el.classList.remove('drop-target'));
  const ok = targetId && targetId !== drag.id && !isAncestor(findTopic(currentRoot(), drag.id), findTopic(currentRoot(), targetId));
  if (ok) {
    const el = document.querySelector(`g.node[data-id="${cssEscape(targetId)}"]`);
    if (el) el.classList.add('drop-target');
  }

  let line = document.getElementById('drag-line');
  if (!line) {
    line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    line.setAttribute('id', 'drag-line');
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', '#2f6feb');
    line.setAttribute('stroke-width', '2');
    line.setAttribute('stroke-dasharray', '6 5');
    line.setAttribute('pointer-events', 'none');
    svg.appendChild(line);
  }
  const from = nodeById(drag.id);
  if (from) {
    const rect = svg.getBoundingClientRect();
    const sx = app.view.x + (from.x + from.w / 2) * app.view.scale;
    const sy = app.view.y + (from.y + from.h / 2) * app.view.scale;
    const tx = e.clientX - rect.left;
    const ty = e.clientY - rect.top;
    line.setAttribute('d', `M${sx},${sy} L${tx},${ty}`);
  }
}

function onPointerUp(e) {
  const drag = app.drag;
  app.drag = null;
  svg.classList.remove('panning');
  const line = document.getElementById('drag-line');
  if (line) line.remove();
  document.querySelectorAll('g.node.drop-target').forEach((el) => el.classList.remove('drop-target'));
  if (!drag) return;

  if (drag.mode === 'node' && drag.moved) {
    app.suppressClick = true;
    const targetId = nodeAt(e.clientX, e.clientY);
    if (targetId && targetId !== drag.id) moveTopic(drag.id, targetId);
  }
}

function onClick(e) {
  const toggle = e.target.closest && e.target.closest('.collapse');
  if (toggle) {
    e.stopPropagation();
    toggleCollapse(toggle.getAttribute('data-toggle'));
    return;
  }
  if (app.suppressClick) {
    app.suppressClick = false;
    return;
  }
  const nodeEl = e.target.closest && e.target.closest('g.node');
  if (nodeEl) selectNode(nodeEl.getAttribute('data-id'));
  else if (e.target === svg) {
    app.selected = null;
    rerender();
  }
}

function onDoubleClick(e) {
  const nodeEl = e.target.closest && e.target.closest('g.node');
  if (nodeEl) {
    startEditing(nodeEl.getAttribute('data-id'));
    return;
  }
  if (e.target === svg) {
    const m = screenToModel(e.clientX, e.clientY);
    const picked = app.layout.nodes.find(
      (n) => m.x >= n.x && m.x <= n.x + n.w && m.y >= n.y && m.y <= n.y + n.h,
    );
    if (picked) startEditing(picked.id);
  }
}

function cssEscape(value) {
  if (window.CSS && CSS.escape) return CSS.escape(value);
  return String(value).replace(/["\\]/g, '\\$&');
}



/* ---------------------------- 应用内输入对话框 ---------------------------- */

/** 替代 window.prompt：Electron 不支持 prompt，这里用应用内对话框（浏览器/桌面一致） */
function askText({ title, value = '', multiline = false, hint = '', placeholder = '' }) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'dlg-mask';
    overlay.innerHTML = `
      <div class="dlg" role="dialog" aria-modal="true">
        <div class="dlg-title">${escapeHtml(title)}</div>
        <div class="dlg-body"></div>
        ${hint ? `<div class="dlg-hint">${escapeHtml(hint)}</div>` : ''}
        <div class="dlg-actions">
          <button class="tb" data-act="cancel">取消</button>
          <button class="tb primary" data-act="ok">确定</button>
        </div>
      </div>`;
    const body = overlay.querySelector('.dlg-body');
    const field = document.createElement(multiline ? 'textarea' : 'input');
    if (multiline) field.rows = 6;
    else field.type = 'text';
    field.className = 'dlg-input';
    field.placeholder = placeholder;
    field.value = value;
    body.appendChild(field);

    let closed = false;
    const close = (result) => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(result);
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        close(null);
      } else if (ev.key === 'Enter' && (!multiline || ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
        ev.stopPropagation();
        close(field.value);
      }
    };

    overlay.addEventListener('mousedown', (ev) => {
      if (ev.target === overlay) close(null);
    });
    overlay.querySelector('[data-act="ok"]').onclick = () => close(field.value);
    overlay.querySelector('[data-act="cancel"]').onclick = () => close(null);
    document.addEventListener('keydown', onKey, true);

    document.body.appendChild(overlay);
    field.focus();
    if (multiline) field.setSelectionRange(field.value.length, field.value.length);
    else field.select();
  });
}

/* ------------------------------ 内存占用面板 ------------------------------ */

function historyBytes() {
  return (app.history || []).reduce((a, snap) => a + snap.length, 0);
}

function autosaveBytes() {
  try {
    return (localStorage.getItem(STORAGE_KEY) || '').length;
  } catch {
    return 0;
  }
}

async function showMemoryPanel() {
  const mb = (bytes) => (bytes / 1048576).toFixed(2) + ' MB';
  let processInfo = '';
  if (desk && desk.getMetrics) {
    const m = await desk.getMetrics();
    const rows = m.processes
      .map(
        (p) =>
          `${String(p.type || '?').padEnd(8)} pid ${String(p.pid).padEnd(7)} ${
            p.workingSetMB != null ? String(p.workingSetMB).padStart(6) + ' MB' : '     -'
          }${p.peakWorkingSetMB != null ? `  峰值 ${p.peakWorkingSetMB} MB` : ''}`,
      )
      .join('\n');
    processInfo =
      `Chromium 进程（共 ${m.processCount} 个，合计 working set ${m.totalWorkingSetMB} MB）\n` +
      rows;
  } else {
    const mem = performance.memory;
    processInfo = mem
      ? `JS 堆：${mb(mem.usedJSHeapSize)} / 上限 ${mb(mem.jsHeapSizeLimit)}`
      : '当前环境不支持进程内存统计';
  }

  const docTotal = app.tabs.reduce((a, t) => a + (t.sheets || []).reduce((b, sh) => b + countTopics(sh.root), 0), 0);
  const docInfo =
    `标签页 ${app.tabs.length} 个 · 主题 ${docTotal} 个\n` +
    `撤销历史：当前标签页 ${app.history.length} 步 / ${mb(historyBytes())}（全局限 ${HISTORY_MAX_STEPS} 步 或 ${mb(HISTORY_MAX_BYTES)}）\n` +
    `自动保存体积：${mb(autosaveBytes())}（localStorage）\n` +
    `SVG 元素：${document.querySelectorAll('#viewport *').length} 个`;

  let panel = document.querySelector('.mem-panel');
  if (!panel) {
    panel = document.createElement('div');
    panel.className = 'mem-panel';
    document.body.appendChild(panel);
    panel.addEventListener('click', (e) => {
      const act = e.target && e.target.dataset ? e.target.dataset.act : null;
      if (act === 'close') panel.remove();
      else if (act === 'refresh') showMemoryPanel();
      else if (act === 'clear-history') {
        app.history = [app.history[app.hIndex] || snapshot()];
        app.hIndex = 0;
        stashTab();
        syncControls();
        autosave();
        toast('已清空撤销历史');
        showMemoryPanel();
      } else if (act === 'clear-autosave') {
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch {
          /* ignore */
        }
        toast('已清空本地自动保存');
        showMemoryPanel();
      }
    });
  }
  panel.innerHTML = `<div class="mem-head"><span>内存占用</span><span class="mem-close" data-act="close">×</span></div>
    <pre class="mem-body">${escapeHtml(processInfo)}

${escapeHtml(docInfo)}</pre>
    <div class="mem-actions">
      <button class="tb" data-act="refresh">刷新</button>
      <button class="tb" data-act="clear-history">清空撤销历史</button>
      <button class="tb" data-act="clear-autosave">清空自动保存</button>
    </div>`;
}

/* ---------------------------- context menu ---------------------------- */

function onContextMenu(e) {
  e.preventDefault();
  const nodeEl = e.target.closest && e.target.closest('g.node');
  if (!nodeEl) {
    showCtx(e.clientX, e.clientY, null);
    return;
  }
  const id = nodeEl.getAttribute('data-id');
  selectNode(id);
  showCtx(e.clientX, e.clientY, id);
}

function menuItem(label, key, onClick, danger = false) {
  return { label, key, onClick, danger };
}

function showCtx(x, y, id) {
  const topic = id ? findTopic(currentRoot(), id) : null;
  if (id && !topic) return;
  if (!topic) {
    // 画布空白处：只给全局操作
    const items = [
      menuItem('新建标签页', 'Ctrl+T', () => newTab()),
      { sep: true },
      menuItem('全部折叠', 'Ctrl+Shift+-', () => collapseAll()),
      menuItem('全部展开', 'Ctrl+Shift+=', () => expandAll()),
      { sep: true },
      menuItem('导出图片 (PNG)', '', () => exportPng()),
    ];
    paintCtx(x, y, items);
    return;
  }
  const items = [
    menuItem('新建子主题', 'Tab', () => addChild(id)),
    menuItem('新建同级主题', 'Enter', () => addSibling(id)),
    menuItem('编辑文字', 'F2', () => startEditing(id)),
    menuItem('备注', '', () => editNotes(id)),
    menuItem('标签', '', () => editLabels(id)),
    menuItem('重要标记 ⭐', '', () => toggleMarker(id, 'star-yellow')),
    menuItem('优先级 1️⃣', '', () => toggleMarker(id, 'priority-1')),
    { sep: true },
    menuItem('折叠此主题', 'Alt+-', () => setSelectedCollapsed(true)),
    menuItem('展开此主题', 'Alt+=', () => setSelectedCollapsed(false)),
    { sep: true },
    menuItem('全部折叠', 'Ctrl+Shift+-', () => collapseAll()),
    menuItem('全部展开', 'Ctrl+Shift+=', () => expandAll()),
    menuItem('导出图片 (PNG)', '', () => exportPng()),
    menuItem('删除', 'Del', () => deleteTopic(id), true),
  ];
  if (currentRoot().id === id) items.splice(items.length - 1, 1);

  paintCtx(x, y, items);
}

function paintCtx(x, y, items) {
  ctxMenu.innerHTML = items
    .map((item, i) => {
      if (item.sep) return '<div class="ctx-sep"></div>';
      return `<div class="ctx-item${item.danger ? ' danger' : ''}" data-index="${i}"><span>${escapeHtml(
        item.label,
      )}</span><span class="k">${escapeHtml(item.key)}</span></div>`;
    })
    .join('');
  ctxMenu.hidden = false;
  const rect = ctxMenu.getBoundingClientRect();
  ctxMenu.style.left = Math.min(x, window.innerWidth - rect.width - 8) + 'px';
  ctxMenu.style.top = Math.min(y, window.innerHeight - rect.height - 8) + 'px';
  ctxMenu.onclick = (ev) => {
    const el = ev.target.closest('.ctx-item');
    if (!el) return;
    const item = items[Number(el.dataset.index)];
    hideCtx();
    if (item && item.onClick) item.onClick();
  };
}

function hideCtx() {
  ctxMenu.hidden = true;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ------------------------------- keyboard ------------------------------- */

function onKeyDown(e) {
  if (app.editing) return;
  const mod = e.ctrlKey || e.metaKey;

  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
    return;
  }
  if (mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    saveFile({ saveAs: e.shiftKey });
    return;
  }
  if (mod && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    openViaDialog();
    return;
  }

  if (mod && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    newTab();
    return;
  }
  if (mod && e.key.toLowerCase() === 't') {
    e.preventDefault();
    newTab();
    return;
  }
  if (mod && e.key.toLowerCase() === 'w') {
    e.preventDefault();
    closeTab(app.current);
    return;
  }
  if (!mod && e.shiftKey && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    focusSelection();
    return;
  }

  if (mod && e.shiftKey && (e.key === '-' || e.key === '_')) {
    e.preventDefault();
    collapseAll();
    return;
  }
  if (mod && e.shiftKey && (e.key === '=' || e.key === '+')) {
    e.preventDefault();
    expandAll();
    return;
  }

  if (e.key === 'F11') {
    e.preventDefault();
    toggleFullscreen();
    return;
  }
  if (e.key === 'Escape' && fullscreenOn) {
    e.preventDefault();
    toggleFullscreen(false);
    return;
  }

  if (e.altKey && !mod && (e.key === '-' || e.key === '_')) {
    e.preventDefault();
    collapseSelected();
    return;
  }
  if (e.altKey && !mod && (e.key === '=' || e.key === '+')) {
    e.preventDefault();
    expandSelected();
    return;
  }

  if (mod && e.key === 'Home') {
    e.preventDefault();
    goRoot();
    return;
  }

  if (mod && e.key === 'Tab') {
    e.preventDefault();
    cycleTab(e.shiftKey ? -1 : 1);
    return;
  }

  if (ctxMenu && !ctxMenu.hidden) hideCtx();

  const id = app.selected;
  if (!id) return;

  switch (e.key) {
    case 'Tab':
      e.preventDefault();
      addChild(id);
      break;
    case 'Enter':
      e.preventDefault();
      addSibling(id);
      break;
    case 'F2':
      e.preventDefault();
      startEditing(id);
      break;
    case 'Delete':
    case 'Backspace':
      e.preventDefault();
      deleteTopic(id);
      break;
    case ' ':
      e.preventDefault();
      toggleCollapse(id);
      break;
    case 'ArrowLeft':
      e.preventDefault();
      moveSelection('left');
      break;
    case 'ArrowRight':
      e.preventDefault();
      moveSelection('right');
      break;
    case 'ArrowUp':
      e.preventDefault();
      moveSelection('up');
      break;
    case 'ArrowDown':
      e.preventDefault();
      moveSelection('down');
      break;
    case '0':
      fitView({ animate: true });
      break;
    default:
      if (/^[a-zA-Z0-9\u4e00-\u9fff]$/.test(e.key) && !mod) {
        startEditing(id);
        const el = app.editing && app.editing.el;
        if (el) {
          el.value = e.key;
          el.select();
        }
      }
  }
}

/* ------------------------------- 文件菜单 ------------------------------- */

function bindFileMenu() {
  const btn = $('#btn-file-menu');
  if (!btn) return;
  // 桌面版用原生菜单栏，浏览器版才需要这个下拉
  btn.hidden = !!desk;
  if (desk) return;
  btn.onclick = () => {
    const rect = btn.getBoundingClientRect();
    paintCtx(rect.left, rect.bottom + 6, [
      menuItem('新建空白页', 'Ctrl+T', () => newTab()),
      { sep: true },
      menuItem('打开…', 'Ctrl+O', () => openViaDialog()),
      menuItem('保存', 'Ctrl+S', () => saveFile()),
      menuItem('另存为…', 'Ctrl+Shift+S', () => saveFile({ saveAs: true })),
      { sep: true },
      menuItem('导出图片 (PNG)', '', () => exportPng()),
      { sep: true },
      menuItem('快捷键说明（浮层）', app.hintVisible ? '已开' : '已关', () => setHintVisible(!app.hintVisible)),
    ]);
  };
}

/* ------------------------------ desktop shell ------------------------------ */

function bindDesktop() {
  if (!desk) return;
  // 帮助 → 快捷键说明（浮层）勾选状态与渲染进程保持同步
  if (desk.onHintToggle) desk.onHintToggle(() => setHintVisible(!app.hintVisible));
  if (desk.setHintState) desk.setHintState(app.hintVisible);

  desk.onOpenFile((payload) => {
    enqueueOpen(() =>
      openBuffer(payload.data, payload.name, payload.path).catch((err) => {
        console.error(err);
        toast('打开失败：' + err.message, true);
      }),
    );
  });

  desk.onMenu((action) => {
    switch (action) {
      case 'open':
        openViaDialog();
        break;
      case 'save':
        saveFile();
        break;
      case 'save-as':
        saveFile({ saveAs: true });
        break;
      case 'new':
        newTab();
        break;
      case 'new-tab':
        newTab();
        break;
      case 'close-tab':
        closeTab(app.current);
        break;
      case 'memory':
        showMemoryPanel();
        break;
      case 'export-png':
        exportPng();
        break;
      case 'undo':
        undo();
        break;
      case 'redo':
        redo();
        break;
      case 'fit':
        fitView({ animate: true });
        break;
      case 'focus':
        focusSelection();
        break;
      case 'root':
        goRoot();
        break;
      case 'eyecare':
        toggleEyeCare();
        break;
      case 'view-default':
        setViewMode('default', { animate: true });
        break;
      case 'view-eyecare':
        setViewMode('eyecare', { animate: true });
        break;
      case 'view-dark':
        setViewMode('dark', { animate: true });
        break;
      case 'fullscreen':
        toggleFullscreen();
        break;
      case 'collapse-node':
        collapseSelected();
        break;
      case 'expand-node':
        expandSelected();
        break;
      case 'collapse-all':
        collapseAll();
        break;
      case 'expand-all':
        expandAll();
        break;
      case 'zoom-in':
        $('#btn-zoom-in').click();
        break;
      case 'zoom-out':
        $('#btn-zoom-out').click();
        break;
      default:
        break;
    }
  });
}

/* --------------------------------- init --------------------------------- */

function init() {
  const prefs = loadPrefs();
  app.hintVisible = typeof prefs.hintVisible === 'boolean' ? prefs.hintVisible : true;
  applyHintVisibility();
  app.viewMode = prefs.viewMode || (prefs.eyeCare ? 'eyecare' : 'default');
  if (!['default', 'eyecare', 'dark'].includes(app.viewMode)) app.viewMode = 'default';
  document.body.classList.toggle('dark', app.viewMode === 'dark');
  syncEyeCareSelect();
  if (!restoreAutosave()) app.tabs = [makeTabState()];
  if (!app.tabs.length) app.tabs = [makeTabState()];
  bindEvents();
  loadTabState(clamp(app.current, 0, app.tabs.length - 1), { fit: true });
  commit({ dirty: false });
  updateTitle();
  bindDesktop();

  // convenience: ?file=/path/to/xxx.xmind auto-opens a file (handy for testing/sharing)
  const params = new URLSearchParams(location.search);
  const presetStructure = params.get('structure');
  const applyPresets = () => {
    if (presetStructure && ['map', 'right', 'left', 'down'].includes(presetStructure)) {
      app.sheets.forEach((sheet) => (sheet.structure = presetStructure));
    }
    rerender();
    fitView();
  };

  const fileParams = params.getAll('file').filter(Boolean);
  if (fileParams.length) {
    enqueueOpen(async () => {
      for (const fileParam of fileParams) {
        try {
          const res = await fetch(fileParam);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          const name = decodeURIComponent(fileParam.split('/').pop() || 'map.xmind');
          await openFile(new File([blob], name, { type: 'application/zip' }));
        } catch (err) {
          toast('自动打开失败：' + err.message, true);
        }
      }
      if (presetStructure) applyPresets();
    });
  } else if (presetStructure) {
    applyPresets();
  }
}

init();
