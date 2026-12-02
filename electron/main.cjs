// Electron main process: native window, app:// protocol, file dialogs, .xmind association.
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');

const APP_ROOT = path.join(__dirname, '..'); // 打包后 = resources/app

// ---- 启动参数（V8 新生代收紧一点，降低常驻内存；不影响功能）----
app.commandLine.appendSwitch('js-flags', '--max-semi-space-size=4 --max-old-space-size=768');
app.commandLine.appendSwitch('disable-features', 'MediaSessionService,HardwareMediaKeyHandling');
const ASSETS = path.join(APP_ROOT, 'assets');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.xmind': 'application/zip',
};

// 允许 file:// 风格的 app:// 页面使用 fetch / ES module / Blob
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
]);

process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));
process.on('uncaughtException', (err) => console.error('[uncaughtException]', err));

let mainWindow = null;
let hintVisible = false; // 快捷键浮层是否显示（由渲染进程同步过来，用于菜单勾选状态）
let pendingFiles = []; // 启动参数 / 双击关联文件

/** @type {string|null} 最近一次保存/打开的路径（用于标题显示） */
let currentPath = null;

function filesFromArgv(argv) {
  const out = [];
  for (const arg of argv) {
    if (typeof arg === 'string' && /\.xmind$/i.test(arg) && existsSync(arg)) {
      const full = path.resolve(arg);
      if (!out.includes(full)) out.push(full);
    }
  }
  return out;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: CAPTURE ? 1600 : 1440,
    height: CAPTURE ? 1000 : 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#f7f8fa',
    title: 'XMind Lite',
    icon: path.join(ASSETS, 'icon.png'),
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('enter-full-screen', () => mainWindow.webContents.send('fullscreen-changed', true));
  mainWindow.on('leave-full-screen', () => mainWindow.webContents.send('fullscreen-changed', false));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // 外链用系统浏览器打开，避免在应用内跳走
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadURL('app://bundle/index.html');

  mainWindow.webContents.on('did-finish-load', () => {
    if (pendingFiles.length) {
      for (const file of pendingFiles) openPathInWindow(file);
      pendingFiles = [];
    }
    if (SMOKE) runSmoke(mainWindow);
    if (CAPTURE) runCapture(mainWindow);
  });

  return mainWindow;
}

const SMOKE = process.argv.includes('--smoke');

// 截图模式（用于生成 README 用的演示图）
const CAPTURE = (() => {
  const hit = process.argv.find((a) => typeof a === 'string' && a.startsWith('--capture='));
  return hit ? hit.slice('--capture='.length) : null;
})();
const CAPTURE_VIEW = (() => {
  const hit = process.argv.find((a) => typeof a === 'string' && a.startsWith('--capture-view='));
  return hit ? hit.slice('--capture-view='.length) : null;
})();
const CAPTURE_ACTION = (() => {
  const hit = process.argv.find((a) => typeof a === 'string' && a.startsWith('--capture-action='));
  return hit ? hit.slice('--capture-action='.length) : null;
})();
const CAPTURE_CLEAN = process.argv.includes('--capture-clean');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function argValue(prefix) {
  const hit = process.argv.find((a) => typeof a === 'string' && a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

/** 截图模式：等渲染完成 -> 可选切外观/聚焦/全部折叠 -> 截图保存 -> 退出 */
async function runCapture(win) {
  const exec = (code) => win.webContents.executeJavaScript(code, true);
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const n = await exec(`document.querySelectorAll('#viewport g.node').length`).catch(() => 0);
    if (n > 0) break;
    await sleep(300);
  }
  await sleep(500);

  if (CAPTURE_VIEW) {
    await exec(
      `(() => { const s = document.querySelector('#sel-view'); s.value = '${CAPTURE_VIEW}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`,
    );
    await sleep(700);
  }

  if (CAPTURE_ACTION === 'focus') {
    await exec(
      `(() => {
        const o = { bubbles: true, clientX: 200, clientY: 200 };
        const g = () => document.querySelectorAll('#viewport g.node')[2];
        ['mousedown', 'click'].forEach((t) => g().dispatchEvent(new MouseEvent(t, o)));
      })()`,
    );
    await sleep(400);
    await exec(`document.querySelector('#btn-focus').click()`);
    await sleep(1400);
  } else if (CAPTURE_ACTION === 'collapse') {
    win.webContents.send('menu', 'collapse-all');
    await sleep(1400);
  }

  if (CAPTURE_CLEAN) {
    await exec(`(() => {
      const h = document.querySelector('#hint');
      if (h) h.classList.add('hidden');
      document.body.classList.remove('has-hint');
    })()`);
  }
  await exec(`document.querySelectorAll('.toast').forEach((t) => t.remove())`);
  await sleep(400);

  const image = await win.webContents.capturePage();
  const scaled = image.resize({ width: 1600, quality: 'best' });
  await fs.writeFile(CAPTURE, scaled.toJPEG(90));
  app.exit(0);
}

/** 打包后的自检：确认页面、渲染、IPC 都正常，把结果写到 json 文件 */
async function runSmoke(win) {
  const outFile = argValue('--smoke-out=') || path.join(app.getPath('temp'), 'xmind-smoke.json');
  let finished = false;
  const guard = setTimeout(async () => {
    if (finished) return;
    try {
      await fs.writeFile(outFile, JSON.stringify({ error: 'smoke timeout (90s)' }));
    } catch { /* ignore */ }
    app.exit(3);
  }, 90000);
  try {
    await runSmokeBody(win, outFile);
    finished = true;
  } catch (err) {
    finished = true;
    try {
      await fs.writeFile(outFile, JSON.stringify({ error: String((err && err.stack) || err) }));
    } catch { /* ignore */ }
    app.exit(4);
  } finally {
    clearTimeout(guard);
  }
}

async function runSmokeBody(win, outFile) {
  const progressFile = outFile + '.progress.log';
  const trace = async (name) => {
    try {
      await fs.appendFile(progressFile, `${new Date().toISOString()} ${name}
`);
    } catch { /* ignore */ }
  };
  await trace('begin');
  const shotFile = argValue('--smoke-shot=');
  const shotFile2 = argValue('--smoke-shot2=');
  const shotFile3 = argValue('--smoke-shot3=');
  const shotFile4 = argValue('--smoke-shot4=');
  const logs = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) logs.push(message);
  });
  win.webContents.on('preload-error', (_e, file, err) => logs.push('preload error: ' + err.message));

  const expect = argValue('--smoke-expect=');
  const probe = `(() => {
    const q = (s) => { const el = document.querySelector(s); return el ? (el.textContent || '') : ''; };
    return {
      nodes: document.querySelectorAll('g.node').length,
      edges: document.querySelectorAll('#viewport > path').length,
      status: q('#status'),
      title: document.title,
      fileName: document.title.replace(/ - XMind Lite$/, '').replace(/ \*$/, ''),
      hasDesktopBridge: !!window.xmindDesktop,
      fileMenuVisible: (() => { const b = document.querySelector('#btn-file-menu'); return !!b && !b.hidden; })(),
      brandInToolbar: !!document.querySelector('.brand'),
      hintVisible: (() => { const h = document.querySelector('#hint'); return !!h && !h.classList.contains('hidden'); })(),
      toggles: document.querySelectorAll('.collapse').length,
      fileTabs: document.querySelectorAll('.file-tab').length,
      zoom: (document.querySelector('#zoom-label') || {}).textContent,
      dirtyTabs: document.querySelectorAll('.file-tab.dirty').length,
      selectedNodes: document.querySelectorAll('#viewport g.node.selected').length,
      undoDisabled: (document.querySelector('#btn-undo') || {}).disabled,
      tabNames: [...document.querySelectorAll('.file-tab-name')].map((el) => el.textContent),
      viewportTransform: (document.querySelector('#viewport') || {}).getAttribute ? document.querySelector('#viewport').getAttribute('transform') : null,
    };
  })()`;

  let result = null;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    try {
      result = await win.webContents.executeJavaScript(probe, true);
    } catch (err) {
      result = { error: String(err && err.message) };
    }
    const ready = result && result.nodes > 0 &&
      (!expect
        ? (result.nodes > 1 || (result.fileName && result.fileName !== '未命名.xmind'))
        : String(result.fileName || '').startsWith(expect));
    if (ready) break;
    await new Promise((r) => setTimeout(r, 400));
  }

  if (shotFile) {
    try {
      const image = await win.webContents.capturePage();
      await fs.writeFile(shotFile, image.toPNG());
    } catch (err) {
      logs.push('screenshot failed: ' + err.message);
    }
  }

  const steps = {};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await trace('before steps');

  // 聚焦（选中主题的最佳视图）+ 过渡动画
  steps.focus = await (async () => {
    try {
      const picked = await win.webContents.executeJavaScript(
        `(() => {
          const gs = [...document.querySelectorAll('#viewport g.node')];
          const g = gs[2] || gs[1] || gs[0];
          if (!g) return null;
          const o = { bubbles: true, clientX: 20, clientY: 20 };
          ['mousedown', 'click'].forEach((t) => g.dispatchEvent(new MouseEvent(t, o)));
          return g.getAttribute('data-id');
        })()`,
        true,
      );
      await sleep(400);
      const before = await win.webContents.executeJavaScript(
        `(document.querySelector('#zoom-label') || {}).textContent`, true);
      await win.webContents.executeJavaScript(`document.querySelector('#btn-focus').click()`, true);
      await sleep(90);
      const mid = await win.webContents.executeJavaScript(
        `(document.querySelector('#zoom-label') || {}).textContent`, true);
      await sleep(700);
      const after = await win.webContents.executeJavaScript(
        `(document.querySelector('#zoom-label') || {}).textContent`, true);
      const selected = await win.webContents.executeJavaScript(
        `document.querySelectorAll('#viewport g.node.selected').length`, true);
      const toastText = await win.webContents.executeJavaScript(
        `(document.querySelector('.toast') || {}).textContent || '(none)'`, true);
      return { picked, before, mid, after, selected, toast: toastText, changed: before !== after };
    } catch (err) {
      return { error: String(err && err.message) };
    }
  })();

  await trace('focus done');

  // 大图聚焦：子树太大 -> 按最小可读比例裁切（应回到 100%）
  steps.focusCropped = await (async () => {
    try {
      await win.webContents.executeJavaScript(`document.querySelector('#btn-root').click()`, true);
      await sleep(700);
      await win.webContents.executeJavaScript(`document.querySelector('#btn-focus').click()`, true);
      await sleep(900);
      const after = await win.webContents.executeJavaScript(probe, true);
      const transform = await win.webContents.executeJavaScript(
        `document.querySelector('#viewport').getAttribute('transform')`, true);
      const toastText = await win.webContents.executeJavaScript(
        `(document.querySelector('.toast') || {}).textContent || '(none)'`, true);
      return { zoom: after.zoom, selected: after.selectedNodes, toast: toastText, transform };
    } catch (err) {
      return { error: String(err && err.message) };
    }
  })();

  await trace('viewMemory done');

  // 快捷键浮层（帮助 → 快捷键说明 勾选切换）
  steps.hintPanel = await (async () => {
    try {
      const read = `(() => { const h = document.querySelector('#hint'); return !!h && !h.classList.contains('hidden'); })()`;
      const before = await win.webContents.executeJavaScript(read, true);
      win.webContents.send('hint-toggle');
      await sleep(500);
      const after = await win.webContents.executeJavaScript(read, true);
      const menuChecked = hintVisible;
      win.webContents.send('hint-toggle');
      await sleep(400);
      const back = await win.webContents.executeJavaScript(read, true);
      return { before, after, back, menuChecked, menuBack: hintVisible };
    } catch (err) {
      return { error: String(err && err.message) };
    }
  })();

  // 全屏
  steps.fullscreen = await (async () => {
    try {
      const before = win.isFullScreen();
      await win.webContents.executeJavaScript(`document.querySelector('#btn-fullscreen').click()`, true);
      await sleep(1200);
      const on = win.isFullScreen();
      const btnOn = await win.webContents.executeJavaScript(
        `(document.querySelector('#btn-fullscreen') || {}).classList ? document.querySelector('#btn-fullscreen').classList.contains('on') : null`,
        true,
      );
      await win.webContents.executeJavaScript(`document.querySelector('#btn-fullscreen').click()`, true);
      await sleep(1200);
      const off = win.isFullScreen();
      return { before, on, off, buttonStateMatches: btnOn === on };
    } catch (err) {
      return { error: String(err && err.message) };
    }
  })();

  // 护眼绿背景
  steps.eyeCare = await (async () => {
    try {
      const read = `(() => {
        const sel = document.querySelector('#sel-view');
        const wrapEl = document.querySelector('#canvas-wrap');
        const bar = document.querySelector('.toolbar');
        return {
          bg: getComputedStyle(wrapEl).backgroundColor,
          value: sel ? sel.value : null,
          dark: document.body.classList.contains('dark'),
          barBg: getComputedStyle(bar).backgroundColor,
          tabBarBg: getComputedStyle(document.querySelector('.file-tabs')).backgroundColor,
          tabBg: (() => { const t = document.querySelector('.file-tab.active'); return t ? getComputedStyle(t).backgroundColor : null; })(),
          prefs: localStorage.getItem('xmind-lite:prefs:v1'),
        };
      })()`;
      const setMode = async (mode) => {
        await win.webContents.executeJavaScript(
          `(() => { const s = document.querySelector('#sel-view'); s.value = '${mode}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`,
          true,
        );
        await sleep(450);
        return win.webContents.executeJavaScript(read, true);
      };
      const before = await win.webContents.executeJavaScript(read, true);
      const eyecare = await setMode('eyecare');
      const dark = await setMode('dark');
      return { before, eyecare, dark, _read: true };
    } catch (err) {
      return { error: String(err && err.message) };
    }
  })();

  await trace('focusCropped done');

  if (shotFile3) {
    try {
      const image = await win.webContents.capturePage();
      await fs.writeFile(shotFile3, image.toPNG());
    } catch (err) {
      logs.push('screenshot3 failed: ' + err.message);
    }
  }

  if (shotFile2) {
    try {
      const image = await win.webContents.capturePage();
      await fs.writeFile(shotFile2, image.toPNG());
    } catch (err) {
      logs.push('screenshot2 failed: ' + err.message);
    }
  }

  // 回到根节点：回到全局视图并选中根
  steps.goRoot = await (async () => {
    try {
      const rootId = await win.webContents.executeJavaScript(
        `(document.querySelector('#viewport g.node') || {}).getAttribute ? document.querySelector('#viewport g.node').getAttribute('data-id') : null`,
        true,
      );
      await win.webContents.executeJavaScript(`document.querySelector('#btn-root').click()`, true);
      await sleep(900);
      const after = await win.webContents.executeJavaScript(probe, true);
      const selectedId = await win.webContents.executeJavaScript(
        `(() => { const s = document.querySelector('#viewport g.node.selected'); return s ? s.getAttribute('data-id') : null; })()`,
        true,
      );
      return { zoom: after.zoom, selectedIsRoot: selectedId === rootId, selectedNodes: after.selectedNodes };
    } catch (err) {
      return { error: String(err && err.message) };
    }
  })();

  await trace('eyeCare + screenshots done');

  // 未选中/选中不在视野内时，按画布中心聚焦
  steps.focusCenter = await (async () => {
    try {
      await win.webContents.executeJavaScript(
        `(() => {
          const el = document.querySelector('#canvas-wrap');
          ['mousedown', 'mousemove', 'mouseup'].forEach(() => {});
          const down = new MouseEvent('mousedown', { bubbles: true, clientX: 30, clientY: 30, button: 0 });
          document.querySelector('#map').dispatchEvent(down);
          window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 700, clientY: 500 }));
          window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 700, clientY: 500 }));
          return true;
        })()`,
        true,
      );
      await sleep(300);
      const before = await win.webContents.executeJavaScript(
        `(document.querySelector('#zoom-label') || {}).textContent`, true);
      await win.webContents.executeJavaScript(`document.querySelector('#btn-focus').click()`, true);
      await sleep(110);
      const midTransform = await win.webContents.executeJavaScript(
        `document.querySelector('#viewport').getAttribute('transform')`, true);
      await sleep(900);
      const endTransform = await win.webContents.executeJavaScript(
        `document.querySelector('#viewport').getAttribute('transform')`, true);
      const after = await win.webContents.executeJavaScript(probe, true);
      return {
        before,
        after: after.zoom,
        selected: after.selectedNodes,
        nodes: after.nodes,
        animated: midTransform !== endTransform,
      };
    } catch (err) {
      return { error: String(err && err.message) };
    }
  })();

  await trace('focusCenter done');

  // 按文件记住视图：放大 -> 关闭标签页 -> 重新打开同一文件 -> 应恢复缩放
  steps.viewMemory = await (async () => {
    try {
      await win.webContents.executeJavaScript(`document.querySelector('#btn-zoom-in').click()`, true);
      await sleep(250);
      await win.webContents.executeJavaScript(`document.querySelector('#btn-zoom-in').click()`, true);
      await sleep(500);
      const zoomed = await win.webContents.executeJavaScript(
        `(document.querySelector('#zoom-label') || {}).textContent`, true);

      await win.webContents.executeJavaScript(
        `(() => {
          const tabs = [...document.querySelectorAll('.file-tab')];
          const active = tabs.find((t) => t.classList.contains('active')) || tabs[tabs.length - 1];
          active.querySelector('.file-tab-close').click();
        })()`, true);
      await sleep(700);
      const tabsAfterClose = await win.webContents.executeJavaScript(
        `document.querySelectorAll('.file-tab').length`, true);

      const argvFiles = filesFromArgv(process.argv.slice(1));
      const lastFile = argvFiles[argvFiles.length - 1];
      if (lastFile) openPathInWindow(lastFile);
      await sleep(1800);

      const reopened = await win.webContents.executeJavaScript(probe, true);
      return {
        zoomed,
        tabsAfterClose,
        afterReopen: reopened.zoom,
        tabsAfterReopen: reopened.fileTabs,
        restored: String(zoomed) === String(reopened.zoom),
      };
    } catch (err) {
      return { error: String(err && err.message) };
    }
  })();

  // 多标签页交互检查：切换 -> 新建 -> 关闭
  if (result && result.fileTabs > 1) {
    try {
      await win.webContents.executeJavaScript(`document.querySelectorAll('.file-tab')[0].click()`, true);
      await sleep(700);
      steps.afterSwitch = await win.webContents.executeJavaScript(probe, true);

      await win.webContents.executeJavaScript(`document.querySelector('#btn-new').click()`, true);
      await sleep(700);
      steps.afterNewTab = await win.webContents.executeJavaScript(probe, true);

      await win.webContents.executeJavaScript(
        `const tabs = document.querySelectorAll('.file-tab'); tabs[tabs.length - 1].querySelector('.file-tab-close').click();`,
        true,
      );
      await sleep(700);
      steps.afterCloseTab = await win.webContents.executeJavaScript(probe, true);

      // 编辑一个主题 -> 标签页应出现“未保存”标记，撤销按钮应可用
      steps.editAction = await win.webContents.executeJavaScript(
        `(() => {
          const opts = { bubbles: true, clientX: 20, clientY: 20 };
          const fire = (type) => {
            const g = document.querySelector('#viewport g.node');
            if (!g) return false;
            g.dispatchEvent(new MouseEvent(type, opts));
            return true;
          };
          fire('mousedown'); fire('click'); fire('dblclick');
          const ta = document.querySelector('.node-editor');

          if (!ta) {
            return { ok: false, reason: 'no-editor' };
          }
          ta.value = '标签页测试';
          ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          return { ok: true, nodesAfter: document.querySelectorAll('#viewport g.node').length, editing: !!document.querySelector('.node-editor') };
        })()`,
        true,
      );
      await sleep(700);
      steps.afterEdit = await win.webContents.executeJavaScript(probe, true);

      // 折叠按钮：点一次应隐藏子主题
      steps.afterCollapse = await (async () => {
        const before = await win.webContents.executeJavaScript(
          `Number(document.querySelectorAll('#viewport g.node').length)`, true);
        await win.webContents.executeJavaScript(
          `(() => { const c = document.querySelector('#viewport .collapse'); if (!c) return false;
             c.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true; })()`, true);
        await sleep(600);
        const after = await win.webContents.executeJavaScript(probe, true);
        after.nodesBefore = before;
        return after;
      })();
    } catch (err) {
      steps.error = String(err && err.message);
    }
  }

  // IPC 保存链路
  const tmp = path.join(path.dirname(outFile), 'xmind-smoke-save.xmind');
  let ipcSave = null;
  try {
    await win.webContents.executeJavaScript(
      `window.xmindDesktop.saveTo(${JSON.stringify(tmp)}, new Uint8Array([80, 75, 3, 4])).then(() => true)`,
      true,
    );
    ipcSave = (await fs.readFile(tmp)).length;
  } catch (err) {
    ipcSave = 'error: ' + (err && err.message);
  }

  // 内存面板自检：通过菜单消息打开并抓取内容
  steps.memoryPanel = await (async () => {
    try {
      win.webContents.send('menu', 'memory');
      await sleep(900);
      return await win.webContents.executeJavaScript(
        `(() => { const p = document.querySelector('.mem-panel'); return p ? p.innerText.slice(0, 900) : 'no-panel'; })()`,
        true,
      );
    } catch (err) {
      return 'error: ' + (err && err.message);
    }
  })();

  // 全部折叠 / 全部展开
  steps.collapseAll = await (async () => {
    try {
      const before = await win.webContents.executeJavaScript(
        `document.querySelectorAll('#viewport g.node').length`, true);
      win.webContents.send('menu', 'collapse-all');
      await sleep(900);
      const collapsed = await win.webContents.executeJavaScript(probe, true);
      if (shotFile4) {
        try {
          const image = await win.webContents.capturePage();
          await fs.writeFile(shotFile4, image.toPNG());
        } catch { /* ignore */ }
      }
      win.webContents.send('menu', 'expand-all');
      await sleep(900);
      const expanded = await win.webContents.executeJavaScript(probe, true);
      // 当前节点折叠 / 展开：选中第二个可见节点（第 1 个是中心主题）
      const nodeBefore = await win.webContents.executeJavaScript(
        `(() => {
          const g = document.querySelectorAll('#viewport g.node')[1];
          const o = { bubbles: true, clientX: 200, clientY: 200 };
          ['mousedown', 'click'].forEach((t) => g.dispatchEvent(new MouseEvent(t, o)));
          return document.querySelectorAll('#viewport g.node').length;
        })()`,
        true,
      );
      await sleep(400);
      win.webContents.send('menu', 'collapse-node');
      await sleep(700);
      const nodeCollapsed = await win.webContents.executeJavaScript(
        `document.querySelectorAll('#viewport g.node').length`, true);
      win.webContents.send('menu', 'expand-node');
      await sleep(700);
      const nodeExpanded = await win.webContents.executeJavaScript(
        `document.querySelectorAll('#viewport g.node').length`, true);
      return {
        before,
        collapsed: collapsed.nodes,
        expanded: expanded.nodes,
        zoom: collapsed.zoom,
        nodeBefore,
        nodeCollapsed,
        nodeExpanded,
      };
    } catch (err) {
      return { error: String(err && err.message) };
    }
  })();

  // 备注对话框（桌面版没有 window.prompt，必须走应用内对话框）
  steps.notesDialog = await (async () => {
    try {
      const opened = await win.webContents.executeJavaScript(
        `(() => {
          const o = { bubbles: true, clientX: 200, clientY: 200 };
          const fire = (type) => {
            const g = document.querySelectorAll('#viewport g.node')[1];
            if (!g) return false;
            g.dispatchEvent(new MouseEvent(type, o));
            return true;
          };
          fire('mousedown');
          fire('click');
          fire('contextmenu');
          const items = [...document.querySelectorAll('#ctx-menu .ctx-item')];
          const target = items.find((el) => el.textContent.includes('备注'));
          if (!target) return { ok: false, reason: 'no-menu-item' };
          target.click();
          return { ok: true, dialog: !!document.querySelector('.dlg-mask') };
        })()`,
        true,
      );
      await sleep(300);
      const typed = await win.webContents.executeJavaScript(
        `(() => {
          const input = document.querySelector('.dlg-input');
          if (!input) return { ok: false, reason: 'no-input' };
          input.value = '自检写入的备注';
          document.querySelector('.dlg [data-act="ok"]').click();
          return { ok: true };
        })()`,
        true,
      );
      await sleep(500);
      const applied = await win.webContents.executeJavaScript(
        `(() => {
          const texts = [...document.querySelectorAll('#viewport text')].map((t) => t.textContent);
          return { notesIcon: texts.filter((t) => t === '📝').length, dialogGone: !document.querySelector('.dlg-mask') };
        })()`,
        true,
      );
      return { opened, typed, applied };
    } catch (err) {
      return { error: String(err && err.message) };
    }
  })();

  await trace('all steps done');
  const metrics = collectMetrics();
  metrics.collectMetricsCalled = true;
  await fs.writeFile(outFile, JSON.stringify({ result, steps, logs, ipcSaveBytes: ipcSave, metrics: collectMetrics() }, null, 2));
  app.exit(0);
}

function registerProtocol() {
  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url);
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      const full = path.normalize(path.join(APP_ROOT, rel));
      if (!full.startsWith(APP_ROOT)) return new Response('forbidden', { status: 403 });
      const data = await fs.readFile(full);
      return new Response(data, {
        headers: { 'content-type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream' },
      });
    } catch (err) {
      return new Response('not found: ' + err.message, { status: 404 });
    }
  });
}

async function readXmindFile(filePath) {
  const data = await fs.readFile(filePath);
  return { path: filePath, name: path.basename(filePath), data: new Uint8Array(data) };
}

function openPathInWindow(filePath) {
  if (!mainWindow) return;
  readXmindFile(filePath)
    .then((payload) => {
      currentPath = filePath;
      mainWindow.webContents.send('open-file', payload);
    })
    .catch((err) => {
      dialog.showErrorBox('打开失败', `${filePath}\n\n${err.message}`);
    });
}

function buildMenu() {
  const send = (action) => () => mainWindow && mainWindow.webContents.send('menu', action);
  const template = [
    {
      label: '文件',
      submenu: [
        { label: '打开…', accelerator: 'CmdOrCtrl+O', click: send('open') },
        { label: '保存', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: '另存为…', accelerator: 'CmdOrCtrl+Shift+S', click: send('save-as') },
        { type: 'separator' },
        { label: '新建画布', accelerator: 'CmdOrCtrl+N', click: send('new') },
        { label: '新建标签页', accelerator: 'CmdOrCtrl+T', click: send('new-tab') },
        { label: '关闭标签页', accelerator: 'CmdOrCtrl+W', click: send('close-tab') },
        { type: 'separator' },
        { label: '导出图片 (PNG)…', click: send('export-png') },
        { type: 'separator' },
        { role: 'quit', label: '退出' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { label: '撤销', accelerator: 'CmdOrCtrl+Z', click: send('undo') },
        { label: '重做', accelerator: 'CmdOrCtrl+Y', click: send('redo') },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { label: '适应窗口', accelerator: 'CmdOrCtrl+0', click: send('fit') },
        { label: '聚焦选中主题', accelerator: 'Shift+F', click: send('focus') },
        { label: '回到根节点', accelerator: 'CmdOrCtrl+Home', click: send('root') },
        { type: 'separator' },
        { label: '折叠当前主题', accelerator: 'Alt+-', click: send('collapse-node') },
        { label: '展开当前主题', accelerator: 'Alt+=', click: send('expand-node') },
        { label: '全部折叠', accelerator: 'CmdOrCtrl+Shift+-', click: send('collapse-all') },
        { label: '全部展开', accelerator: 'CmdOrCtrl+Shift+=', click: send('expand-all') },
        {
          label: '外观',
          submenu: [
            { label: '默认背景', click: send('view-default') },
            { label: '护眼绿背景', click: send('view-eyecare') },
            { label: '深色模式', click: send('view-dark') },
          ],
        },
        { label: '放大', accelerator: 'CmdOrCtrl+=', click: send('zoom-in') },
        { label: '缩小', accelerator: 'CmdOrCtrl+-', click: send('zoom-out') },
        { type: 'separator' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏 (F11)' },
        { role: 'reload', label: '重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
      ],
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '快捷键说明（浮层）',
          type: 'checkbox',
          checked: hintVisible,
          click: () => {
            if (mainWindow) mainWindow.webContents.send('hint-toggle');
          },
        },
        { label: '内存占用…', click: send('memory') },
        { label: '关于 XMind Lite', click: () => {
          dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: '关于',
            message: 'XMind Lite',
            detail: `版本 ${app.getVersion()}\n轻量思维导图编辑器，可直接打开 .xmind 文件。\nElectron ${process.versions.electron} / Chromium ${process.versions.chrome}`,
          });
        } },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* -------------------------------- IPC -------------------------------- */

function collectMetrics() {
  let metrics = [];
  try {
    metrics = app.getAppMetrics();
  } catch {
    metrics = [];
  }
  const rows = metrics.map((m) => {
    const mem = m.memory || {};
    const toMB = (kb) => (typeof kb === 'number' ? Math.round((kb / 1024) * 10) / 10 : null);
    return {
      pid: m.pid,
      type: m.type,
      name: m.name || m.serviceName || m.type,
      workingSetMB: toMB(mem.workingSetSize),
      peakWorkingSetMB: toMB(mem.peakWorkingSetSize),
      privateMB: toMB(mem.privateBytes),
    };
  });
  const total = rows.reduce((a, r) => a + (r.workingSetMB || 0), 0);
  return {
    processes: rows,
    totalWorkingSetMB: Math.round(total * 10) / 10,
    processCount: rows.length,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  };
}

ipcMain.on('app:hint-state', (_e, visible) => {
  if (hintVisible === !!visible) return;
  hintVisible = !!visible;
  buildMenu();
});

ipcMain.handle('app:metrics', () => collectMetrics());

ipcMain.handle('app:toggle-fullscreen', () => {
  if (!mainWindow) return false;
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  return next;
});

ipcMain.handle('app:set-fullscreen', (_e, on) => {
  if (!mainWindow) return false;
  mainWindow.setFullScreen(!!on);
  return mainWindow.isFullScreen();
});

ipcMain.handle('app:is-fullscreen', () => !!(mainWindow && mainWindow.isFullScreen()));

ipcMain.handle('dialog:open', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: '打开 XMind 文件（可多选）',
    filters: [
      { name: 'XMind 文件', extensions: ['xmind'] },
      { name: '所有文件', extensions: ['*'] },
    ],
    properties: ['openFile', 'multiSelections'],
  });
  if (res.canceled || !res.filePaths.length) return [];
  const payloads = [];
  for (const filePath of res.filePaths) payloads.push(await readXmindFile(filePath));
  if (payloads.length) currentPath = payloads[payloads.length - 1].path;
  return payloads;
});

ipcMain.handle('dialog:save', async (_e, suggestedName, bytes) => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: '保存为 XMind 文件',
    defaultPath: path.join(currentPath ? path.dirname(currentPath) : app.getPath('documents'), suggestedName || 'xmind.xmind'),
    filters: [{ name: 'XMind 文件', extensions: ['xmind'] }],
  });
  if (res.canceled || !res.filePath) return null;
  await fs.writeFile(res.filePath, Buffer.from(bytes));
  currentPath = res.filePath;
  return res.filePath;
});

ipcMain.handle('dialog:export-png', async (_e, suggestedName, bytes) => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: '导出图片',
    defaultPath: path.join(app.getPath('pictures'), suggestedName || 'mindmap.png'),
    filters: [{ name: 'PNG 图片', extensions: ['png'] }],
  });
  if (res.canceled || !res.filePath) return null;
  await fs.writeFile(res.filePath, Buffer.from(bytes));
  return res.filePath;
});

ipcMain.handle('file:save', async (_e, filePath, bytes) => {
  await fs.writeFile(filePath, Buffer.from(bytes));
  currentPath = filePath;
  return filePath;
});

ipcMain.handle('file:read', async (_e, filePath) => readXmindFile(filePath));

ipcMain.on('app:title', (_e, title) => {
  if (mainWindow) mainWindow.setTitle(title || 'XMind Lite');
});

ipcMain.on('app:close', () => {
  if (mainWindow) mainWindow.close();
});

/* ------------------------------ lifecycle ------------------------------ */

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const files = filesFromArgv(argv);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      for (const file of files) openPathInWindow(file);
    }
  });

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    if (mainWindow) openPathInWindow(filePath);
    else pendingFiles.push(filePath);
  });

  pendingFiles = filesFromArgv(process.argv.slice(1));

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.xmindlite.app');
    registerProtocol();
    buildMenu();

    if (process.argv.includes('--clear-storage')) {
      const { session } = require('electron');
      session.defaultSession.clearStorageData().then(() => {
        console.log('[storage] cleared');
        app.exit(0);
      });
      return;
    }

    // 自检时先清空本地会话，保证结果可复现
    if (process.argv.includes('--smoke')) {
      const { session } = require('electron');
      try {
        await session.defaultSession.clearStorageData();
      } catch { /* ignore */ }
    }

    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
