// Preload: minimal, explicit bridge between the renderer and the native shell.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('xmindDesktop', {
  isDesktop: true,
  platform: process.platform,

  /** 原生“打开”对话框 → {path, name, data: Uint8Array} | null */
  openDialog: () => ipcRenderer.invoke('dialog:open'),
  /** 读取指定路径的文件 */
  readFile: (filePath) => ipcRenderer.invoke('file:read', filePath),
  /** “另存为”对话框并写入 → 新路径 | null */
  saveAs: (suggestedName, bytes) => ipcRenderer.invoke('dialog:save', suggestedName, bytes),
  /** 直接写入已有路径 */
  saveTo: (filePath, bytes) => ipcRenderer.invoke('file:save', filePath, bytes),
  /** 导出 PNG 对话框并写入 */
  exportPng: (suggestedName, bytes) => ipcRenderer.invoke('dialog:export-png', suggestedName, bytes),

  /** 拖拽进来的文件拿真实路径 */
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || null;
    } catch {
      return null;
    }
  },

  /** 快捷键浮层：把当前状态同步给菜单（勾选状态） */
  setHintState: (visible) => ipcRenderer.send('app:hint-state', !!visible),
  onHintToggle: (handler) => ipcRenderer.on('hint-toggle', () => handler()),

  /** 进程内存占用 */
  getMetrics: () => ipcRenderer.invoke('app:metrics'),

  /** 全屏 */
  toggleFullscreen: () => ipcRenderer.invoke('app:toggle-fullscreen'),
  setFullscreen: (on) => ipcRenderer.invoke('app:set-fullscreen', !!on),
  isFullscreen: () => ipcRenderer.invoke('app:is-fullscreen'),
  onFullscreenChange: (handler) => ipcRenderer.on('fullscreen-changed', (_e, on) => handler(!!on)),

  setTitle: (title) => ipcRenderer.send('app:title', title),
  close: () => ipcRenderer.send('app:close'),

  /** 菜单 / 系统事件 */
  onMenu: (handler) => ipcRenderer.on('menu', (_e, action) => handler(action)),
  onOpenFile: (handler) => ipcRenderer.on('open-file', (_e, payload) => handler(payload)),
});
