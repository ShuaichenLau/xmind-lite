# XMind Lite

一个**轻量、零构建**的思维导图编辑器：直接打开 `.xmind` 文件（新版 `content.json` 与 XMind 8 的 `content.xml` 都支持），
编辑后可以再存回 `.xmind` 给 XMind 用；同时也提供**不依赖浏览器**的 Windows 桌面版（Electron）。

- 支持格式：XMind 2020+ / XMind 8 / 本应用保存的文件
- 前端零构建：原生 ES Module + 自研布局引擎 + SVG 渲染，运行时只依赖一个 `jszip`（已内置在 `vendor/`）
- 平台：Windows 11 x64（浏览器版不限平台）
- 版本：0.1.5 · **[⬇ 下载安装包](https://github.com/ShuaichenLau/xmind-lite/releases/latest)**

![主界面](docs/screenshots/main.jpg)

## 功能

**文件**

- 打开 `.xmind`：自动识别 `content.json`（2020+）与 `content.xml`（XMind 8），支持多画布（底部标签切换）
- 多选打开 / 拖入多个文件 / 命令行传多个路径，**每个文件一个标签页**
- 保存为 `.xmind`（XMind 2020+ 格式，保留备注、标签、标记、折叠状态与原始 `theme` 字段）
- 导出 PNG（2 倍分辨率，背景跟随当前外观）
- 同一文件重复打开只会切到已有标签页，不会开两份

**编辑**

- 双击编辑、`Tab` 子主题、`Enter` 同级、`Delete` 删除、拖拽调整层级
- 备注（应用内对话框，支持 `Ctrl+Enter` 保存）、标签（逗号分隔）、XMind 标记（优先级 / 星标 / 旗帜 / 表情…）
- 撤销 / 重做（每标签页 60 步且 ≤ 8MB）

**视图**

- `适应`（整图填充）、`聚焦`（按画布大小裁切缩放到最佳百分比，**保证 ≥100% 可读比例**）、`根节点`
- 全部折叠 / 全部展开 / 折叠当前 / 展开当前
- 切换带平滑缩放动画；滚轮平移、`Ctrl+滚轮` 缩放、拖拽平移
- **按文件记住上次视图**（缩放 / 位置 / 选中主题 / 画布），第一次打开才自动适应窗口

**外观**：默认 / 护眼绿 `#c7edcc` / 深色模式（画布 + 工具栏 + 标签栏 + 面板整套配色）
**其他**：多画布、全屏（`F11`）、自动保存（多标签恢复）、内存占用面板

## 截图

| 多标签页 | 深色模式 |
| --- | --- |
| ![多标签页](docs/screenshots/tabs.jpg) | ![深色模式](docs/screenshots/dark.jpg) |

| 护眼绿 | 聚焦（按可读比例裁切） |
| --- | --- |
| ![护眼绿](docs/screenshots/eyecare.jpg) | ![聚焦](docs/screenshots/focus.jpg) |

| 全部折叠 |  |
| --- | --- |
| ![全部折叠](docs/screenshots/collapsed.jpg) | 截图由 `node scripts/make-screenshots.js` 用真实程序自动生成 |

## 快速开始

### 方式一：Windows 安装包（推荐给普通用户）

从 **[Releases](https://github.com/ShuaichenLau/xmind-lite/releases/latest)** 下载
`XMind-Lite-Setup-0.1.5-x64.exe`（80 MB，SHA256 `753873ee…1d0302`），源码构建也会输出到 `dist-installer/`。

- 按用户安装（默认 `%LOCALAPPDATA%\Programs\xmind-lite`），**不需要管理员权限**
- 自动创建桌面 / 开始菜单快捷方式，并注册 `.xmind` 文件关联
- 卸载干净（程序目录、快捷方式、注册表关联都会移除）
- 未签名：首次运行 SmartScreen 会提示，点「更多信息 → 仍要运行」

### 方式二：绿色版

把 `dist/XMind Lite/` 整个文件夹拷到任意位置，双击 `XMind Lite.exe` 即可（内置 Electron 运行时，无需安装）。

### 方式三：从源码运行

```bash
npm install            # 只装 jszip / electron / electron-builder / resedit
npm start              # 浏览器版 → http://localhost:5173
npm run desktop        # 桌面版（Electron，开发模式）
npm test               # 单元测试（Node，无需图形环境）
```

浏览器版打开文件：点工具栏「文件 ▾ → 打开…」、把 `.xmind` 拖进窗口，或直接用地址参数
`http://localhost:5173/?file=/test/fixtures/demo.xmind`（`?file=` 可重复，用来一次开多个标签页）。

## 快捷键

| 按键 | 作用 | 按键 | 作用 |
| --- | --- | --- | --- |
| `Tab` | 新建子主题 | `Enter` | 新建同级主题 |
| `F2` / 直接打字 | 编辑文字 | `Space` | 折叠 / 展开当前主题 |
| `Delete` | 删除主题 | `0` / `Ctrl+0` | 适应窗口 |
| 方向键 | 选择相邻主题 | `Shift+F` | 聚焦当前主题 |
| `Ctrl+Home` | 回到根节点 | `Ctrl+Shift+-` / `+` | 全部折叠 / 全部展开 |
| `Alt+-` / `Alt+=` | 折叠 / 展开当前 | `F11` / `Esc` | 全屏 / 退出全屏 |
| `Ctrl+N` | 新建画布 | `Ctrl+T` / `Ctrl+W` | 新建 / 关闭标签页 |
| `Ctrl+Tab` | 下一个标签页 | `Ctrl+Z` / `Ctrl+Shift+Z` | 撤销 / 重做 |
| `Ctrl+S` | 保存 | `Ctrl+Shift+S` | 另存为 |
| `Ctrl+O` | 打开 | `Ctrl+滚轮` | 缩放 |

## 工程结构

```
xmind-lite/
├── index.html                 界面骨架（工具栏 / 标签栏 / 画布 / 状态栏）
├── server.js                  零依赖静态服务器（浏览器版本地开发用）
├── package.json               脚本与 electron-builder 配置（含 fileAssociations）
├── vendor/jszip.min.js        唯一的运行时第三方依赖（UMD，直接 <script> 引入）
│
├── src/                       前端主体（原生 ES Module，零构建）
│   ├── main.js                应用控制器：状态机、渲染调度、交互、快捷键、标签页、撤销、偏好
│   ├── model.js               文档模型（topic / sheet）+ XMind structureClass ↔ 布局类型映射
│   ├── xmind-read.js          .xmind 读取：zip → content.json / content.xml → 模型
│   ├── xmind-write.js         .xmind 写入：模型 → content.json + metadata + manifest → zip
│   ├── xml.js                 极简 XML 解析器（CDATA / 实体 / 自闭合，用于 XMind 8）
│   ├── layout.js              纯函数布局引擎（思维导图 / 逻辑图左右 / 组织架构）
│   ├── render.js              SVG 生成（字符串拼装，屏幕渲染与 PNG 导出共用）
│   ├── text.js                文本测量与中英混排换行（Canvas 度量）
│   ├── theme.js               配色（经典蓝 / 深色）、护眼绿背景、视图模式映射
│   ├── markers.js             XMind 标记 id → 图标 / 优先级徽章
│   └── zip.js                 JSZip 适配（浏览器用 vendor 全局，Node 测试用 node_modules）
│
├── electron/                  桌面壳
│   ├── main.cjs               主进程：app:// 协议、原生菜单、文件对话框、单实例、
│   │                          `.xmind` 参数打开、内存指标、自检 / 截图模式
│   └── preload.cjs            受限 IPC 桥（contextIsolation，无 nodeIntegration）
│
├── scripts/                   构建与工具脚本
│   ├── build-exe.js           打绿色版 dist/XMind Lite/（含 exe 图标与版本资源）
│   ├── build-installer.js     打 NSIS 安装包（自动递增版本号）
│   ├── bump-version.js        版本号自增（patch / minor / major / 指定）
│   ├── make-icon.js           纯 JS 生成 icon.png + icon.ico（无第三方依赖）
│   ├── make-demo.js           生成演示/测试样本 test/fixtures/demo.xmind
│   ├── make-screenshots.js    自动生成 README 截图
│   └── vendor.js              postinstall：把 jszip 复制到 vendor/
│
├── build/installer.nsh        卸载时清理 `.xmind` 关联的自定义 NSIS 脚本
├── assets/                    图标（icon.png / icon.ico，构建时生成）
│
├── test/
│   ├── run.js                 单元测试（8 项，Node 运行）
│   ├── fixtures/*.xmind       自带演示样本（demo.xmind 同时作为测试夹具：2 画布 / 52 主题）
│   ├── diag.html              浏览器端实测页（真实字体度量 / PNG 导出 / 保存往返）
│   ├── focus-diag.html        iframe 交互自检页（聚焦 / 折叠 / 浮层 / 文件下拉）
│   └── measure-memory.ps1     内存占用测量（Windows）
│
├── tools/
│   ├── associate-xmind.ps1    把 `.xmind` 关联到绿色版 / 修复关联（只写 HKCU）
│   └── associate-txt-notepadpp.ps1  把 `.txt` 默认打开方式设为 Notepad++
│
└── docs/screenshots/          README 用截图（由脚本生成）
```

## 实现要点

**1. 文件格式** — `.xmind` 就是一个 zip：

| 文件 | 说明 |
| --- | --- |
| `content.json` | XMind 2020+ 的内容：`[{ sheet: { id, class, title, rootTopic, theme } }]`，主题树在 `rootTopic.children.attached` |
| `content.xml` | XMind 8 的内容：`<sheet><topic><title/><children><topics type="attached">` |
| `metadata.json` / `manifest.json` | 元数据与文件清单（保存时一并生成） |

读取时优先 `content.json`（新版文件里可能同时带一个仅供旧版 XMind 的占位 `content.xml`）；
保存时输出 2020+ 格式，并把 XMind 的 `theme`、`extensions`、`comments` 等未知字段原样带回。

**2. 布局** — `src/layout.js` 是纯函数：输入主题树 + `measure` 回调，输出节点矩形、连线贝塞尔路径与整体包围盒。
子树高度用递归 + memo 计算，四种结构共用同一套坐标输出，因此完全可测（`npm test` 里有断言）。

**3. 渲染** — `src/render.js` 直接产出 SVG 字符串，既能 `innerHTML` 到页面，也能拼成独立 SVG 用于 PNG 导出；
节点颜色按「分支色」（第一个一级祖先的序号）分配，深色模式换整套调色板。

**4. 状态** — 每个标签页独立保存 `sheets / active / selected / view / history`；
撤销是整棵树的 JSON 快照（按步数和字节数双上限）；
偏好（外观、快捷键浮层）与「按文件的视图记忆」存在 `localStorage`，自动保存还会做超配额降级。

**5. 桌面壳** — 页面跑在自定义的 `app://bundle/` 协议上（不占端口、不需要本地服务器），
渲染进程通过 preload 暴露的少量 IPC 使用原生能力（打开/保存/另存为/导出/全屏/内存指标/菜单事件）；
工具栏按钮只在浏览器版出现（原生菜单已经覆盖），桌面版额外接管 `.xmind` 双击、单实例和窗口标题。

## 构建

```bash
# 绿色版：dist/XMind Lite/XMind Lite.exe
npm run build:exe

# 安装包：dist-installer/XMind-Lite-Setup-<version>-x64.exe（版本号自动 +1）
npm run build:installer
node scripts/build-installer.js minor      # 次版本 +1
node scripts/build-installer.js --no-bump  # 按当前版本重打包

# README 截图
node scripts/make-screenshots.js

# 演示样本
node scripts/make-demo.js
```

首次构建若 Electron 运行时缺失，可用镜像重新下载：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

## 测试

```bash
npm test
```

覆盖：打开自带样本（2 画布 / 52 主题 / 中文标题 / 备注 / 标签 / 标记 / 折叠）、
XMind 8 `content.xml` 解析、保存往返一致、编辑后字段保留、XML 解析器、
四种结构布局无 NaN 且边数正确、折叠节点不参与布局。
想验证真实文件：`XMIND_SAMPLE="D:/某文件.xmind" npm test`。

桌面版还有一套**端到端自检**（真实启动 exe，脚本化点击并校验）：

```bash
"dist/XMind Lite/XMind Lite.exe" --smoke --smoke-out=test/out/smoke.json \
  --smoke-expect=demo.xmind "test/fixtures/demo.xmind"
```

覆盖：渲染节点数、多标签页切换/新建/关闭、聚焦与动画、回到根节点、视图记忆恢复、
全部折叠/展开、备注对话框、外观三态、全屏、快捷键浮层与菜单勾选同步、内存指标。

## 已知限制

- 不渲染 XMind 的图片、概要、边界、关系线、自由主题；文本类字段会原样保留，但图片资源（`resources/*`）不会写回新文件
- 不套用 XMind 的 `theme` 样式渲染（固定经典蓝配色 / 深色模式），另存时仍保留原 `theme` 字段
- 聚焦超大分支时会按 100% 可读比例显示并裁切超出部分（提示条会标注）
- 单次操作为一个工作簿；超大文件（数千主题）可打开，但为一次性重绘，交互略慢
- 安装包未签名（SmartScreen 首次提示）、仅 x64；ARM64 设备走 x64 模拟

## License

[MIT](LICENSE) © 2026 ShuaichenLau

第三方组件：Electron（MIT）、JSZip（MIT / GPLv3 双协议，本项目使用 MIT），详见 `vendor/jszip.min.js` 头部注释。
