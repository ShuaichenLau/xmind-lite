// 生成自带的演示样本（同时作为测试夹具），避免仓库依赖任何外部 .xmind 文件。
//   node scripts/make-demo.js
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTopic, createSheet, uid } from '../src/model.js';
import { writeXmind } from '../src/xmind-write.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function topic(title, children = [], extra = {}) {
  const t = createTopic(title);
  t.children = children;
  Object.assign(t, extra);
  return t;
}

const sheet1 = createSheet('功能演示', 'XMind Lite');
sheet1.structure = 'map';
sheet1.root = topic('XMind Lite', [
  topic('打开与保存', [
    topic('打开 .xmind', [topic('新版 content.json'), topic('旧版 content.xml'), topic('多选 / 拖入多个文件')]),
    topic('保存为 .xmind', [topic('兼容 XMind 2020+ 格式')], {
      notes: '保存时会把备注、标签、标记、折叠状态一起写回 content.json。',
    }),
    topic('导出 PNG', [], { labels: ['导出'] }),
  ]),
  topic('编辑', [
    topic('双击编辑文字', [], { markers: ['priority-1'] }),
    topic('Tab 子主题 / Enter 同级', [topic('拖拽可调整层级'), topic('Delete 删除')]),
    topic('备注与标签', [topic('备注用应用内对话框'), topic('标签支持逗号分隔')], {
      notes: 'Electron 不支持 window.prompt，所以这里用的是应用内对话框。',
      labels: ['编辑'],
    }),
    topic('撤销 / 重做', [topic('每标签页 60 步上限')]),
  ]),
  topic('视图', [
    topic('适应窗口', [], { markers: ['star-yellow'] }),
    topic('聚焦选中主题', [topic('按画布大小裁切'), topic('保证 ≥100% 可读比例')]),
    topic('回到根节点'),
    topic('折叠与展开', [topic('折叠当前主题'), topic('展开当前主题'), topic('全部折叠 / 全部展开')], {
      collapsed: true,
    }),
    topic('按文件记住视图', [topic('缩放 / 位置 / 选中主题'), topic('第一次打开才自动适应')]),
  ]),
  topic('外观', [
    topic('默认背景'),
    topic('护眼绿 (#c7edcc)'),
    topic('深色模式', [topic('工具栏 / 标签栏 / 面板同步')]),
  ]),
  topic('多标签页', [
    topic('Ctrl+T 新建'),
    topic('Ctrl+W 关闭'),
    topic('Ctrl+Tab 切换'),
    topic('未保存显示 ●'),
  ]),
  topic('快捷键', [
    topic('Tab / Enter 建主题'),
    topic('F2 编辑 · Space 折叠'),
    topic('Shift+F 聚焦 · Ctrl+Home 根节点'),
  ]),
  topic('说明', [
    topic('纯前端渲染', [topic('SVG + 自研布局引擎')], { labels: ['架构'] }),
    topic('桌面壳用 Electron', [topic('不依赖浏览器 / 不占端口')], { labels: ['架构'] }),
    topic('已标注：未签名安装包', [], { markers: ['symbol-attention'] }),
  ]),
]);

const sheet2 = createSheet('第二画布', '另一个画布');
sheet2.structure = 'right';
sheet2.root = topic('另一个画布', [
  topic('支持一个文件多张画布'),
  topic('底部标签切换', [topic('每张画布独立结构'), topic('独立主题与配色')]),
  topic('保存时一起写回'),
]);

const outDir = join(ROOT, 'test', 'fixtures');
mkdirSync(outDir, { recursive: true });

const bytes = await writeXmind([sheet1, sheet2], {
  activeId: sheet1.id,
  type: 'nodebuffer',
  creator: { name: 'XMind Lite', version: '1.0.0' },
});

const target = join(outDir, 'demo.xmind');
writeFileSync(target, bytes);
console.log(`[demo] 已生成 ${target}（${(bytes.length / 1024).toFixed(1)} KB）`);
console.log(`[demo] 画布数 2，根主题 “XMind Lite”，id 前缀 ${uid('t').slice(0, 2)}`);
