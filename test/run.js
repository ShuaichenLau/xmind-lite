// Self-tests: `npm test`
// 用仓库自带的 test/fixtures/demo.xmind 作为样本（可用 XMIND_SAMPLE 指向任意真实文件追加测试）
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

import { readXmind } from '../src/xmind-read.js';
import { writeXmind } from '../src/xmind-write.js';
import { parseXML, textOf } from '../src/xml.js';
import { computeLayout } from '../src/layout.js';
import { countTopics, walk, kindToStructure, structureToKind } from '../src/model.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(here, 'fixtures', 'demo.xmind');
const SAMPLE = process.env.XMIND_SAMPLE || FIXTURE;

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push(['PASS', name]);
  } catch (err) {
    results.push(['FAIL', name, err]);
  }
}

function titles(root) {
  const out = [];
  walk(root, (t, depth) => {
    out.push(`${'  '.repeat(depth)}${t.title}`);
  });
  return out;
}

/** 折叠节点不参与布局，这里按“可见节点”计数 */
function visibleCount(root) {
  let n = 0;
  walk(root, (t) => {
    n += 1;
    return !t.collapsed;
  });
  return n;
}

function findTopicByTitle(root, title) {
  let found = null;
  walk(root, (t) => {
    if (t.title === title) {
      found = t;
      return false;
    }
    return true;
  });
  return found;
}

/* --------------------------- 样本 .xmind 文件 --------------------------- */

await test('打开自带样本（新版 content.json）', async () => {
  const buf = readFileSync(SAMPLE);
  const { sheets, format } = await readXmind(buf);
  assert.equal(format, 'zen');
  assert.equal(sheets.length, 2, '样本含两张画布');
  assert.deepEqual(
    sheets.map((s) => s.title),
    ['功能演示', '第二画布'],
  );
  assert.equal(sheets[0].root.title, 'XMind Lite');
  assert.equal(sheets[0].structure, 'map');
  assert.equal(sheets[1].structure, 'right');
  assert.ok(countTopics(sheets[0].root) >= 40, '第一张画布主题数量');

  const root = sheets[0].root;
  assert.ok(titles(root).some((t) => t.includes('聚焦选中主题')), '中文标题正常');
  const withNotes = findTopicByTitle(root, '保存为 .xmind');
  assert.match(withNotes.notes, /content\.json/);
  const withLabels = findTopicByTitle(root, '备注与标签');
  assert.deepEqual(withLabels.labels, ['编辑']);
  const withMarkers = findTopicByTitle(root, '双击编辑文字');
  assert.deepEqual(withMarkers.markers, ['priority-1']);
  const collapsed = findTopicByTitle(root, '折叠与展开');
  assert.equal(collapsed.collapsed, true);
});

await test('旧版 XMind 8 content.xml 也能打开', async () => {
  const { default: JSZip } = await import('jszip');
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<xmap-content xmlns="urn:xmind:xmap:xmlns:content:2.0" version="2.0">
  <sheet id="sheet-1">
    <topic id="root-1" structure-class="org.xmind.ui.logic.right">
      <title>中心主题 &amp; 节点</title>
      <children>
        <topics type="attached">
          <topic id="a"><title>分支 A</title>
            <children><topics type="attached"><topic id="a1"><title>A-1</title></topic></topics></children>
            <notes><plain>这里是备注</plain></notes>
            <marker-refs><marker-ref marker-id="priority-1"/></marker-refs>
            <labels><label>重点</label></labels>
          </topic>
          <topic id="b" branch="folded"><title>分支 B</title>
            <children><topics type="attached"><topic id="b1"><title>B-1</title></topic></topics></children>
          </topic>
        </topics>
      </children>
    </topic>
    <title>画布一</title>
  </sheet>
</xmap-content>`;
  const zip = new JSZip();
  zip.file('content.xml', xml);
  const legacyBuf = await zip.generateAsync({ type: 'nodebuffer' });
  const { sheets, format } = await readXmind(legacyBuf);
  assert.equal(format, 'legacy');
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0].root.title, '中心主题 & 节点');
  assert.equal(sheets[0].title, '画布一');
  assert.equal(sheets[0].structure, 'right');
  assert.equal(countTopics(sheets[0].root), 5);

  const a = sheets[0].root.children[0];
  assert.equal(a.title, '分支 A');
  assert.equal(a.notes, '这里是备注');
  assert.deepEqual(a.markers, ['priority-1']);
  assert.deepEqual(a.labels, ['重点']);
  assert.equal(sheets[0].root.children[1].collapsed, true);

  // 旧版文件也可以另存为新版
  const out = await writeXmind(sheets, { type: 'uint8array' });
  const back = await readXmind(out);
  assert.equal(countTopics(back.sheets[0].root), 5);
});

await test('保存为 .xmind 后可以再次打开（往返一致）', async () => {
  const first = await readXmind(readFileSync(SAMPLE));
  const out = await writeXmind(first.sheets, {
    activeId: first.sheets[0].id,
    type: 'uint8array',
  });
  const second = await readXmind(out);
  assert.equal(second.sheets.length, first.sheets.length);
  assert.deepEqual(
    second.sheets.map((s) => titles(s.root)),
    first.sheets.map((s) => titles(s.root)),
  );
  assert.equal(kindToStructure(second.sheets[0].structure), 'org.xmind.ui.map.unbalanced');
  assert.equal(structureToKind('org.xmind.ui.logic.right'), 'right');
});

await test('编辑后的模型可保存并保留备注/标签/标记/折叠', async () => {
  const { sheets } = await readXmind(readFileSync(SAMPLE));
  const child = sheets[0].root.children[0];
  child.title = '已修改的标题';
  child.notes = '笔记第一行\n笔记第二行';
  child.labels = ['重点', '复习'];
  child.markers = ['priority-1', 'star-yellow'];
  child.collapsed = true;

  const out = await writeXmind(sheets, { type: 'uint8array' });
  const back = (await readXmind(out)).sheets[0].root.children[0];
  assert.equal(back.title, '已修改的标题');
  assert.equal(back.notes, '笔记第一行\n笔记第二行');
  assert.deepEqual(back.labels, ['重点', '复习']);
  assert.deepEqual(back.markers, ['priority-1', 'star-yellow']);
  assert.equal(back.collapsed, true);
});

await test('新建文档结构完整', async () => {
  const { createDocument } = await import('../src/model.js');
  const sheets = createDocument();
  const out = await writeXmind(sheets, { type: 'uint8array' });
  const back = await readXmind(out);
  assert.equal(back.sheets.length, 1);
  assert.equal(back.sheets[0].root.title, '中心主题');
  assert.equal(countTopics(back.sheets[0].root), 1);
});

/* --------------------------------- utils --------------------------------- */

await test('XML 解析器处理实体 / CDATA / 自闭合标签', () => {
  const xml = `<?xml version="1.0"?>
  <!-- comment -->
  <root a="1" b='2 &amp; 3'>
    <item id="x"><title><![CDATA[<b>粗体</b>]]></title></item>
    <empty />
    <text>中文 &lt;ok&gt; &#65;</text>
  </root>`;
  const doc = parseXML(xml);
  const root = doc.children[0];
  assert.equal(root.name, 'root');
  assert.equal(root.attrs.a, '1');
  assert.equal(root.attrs.b, '2 & 3');
  assert.equal(textOf(root.children.find((c) => c.name === 'item')), '<b>粗体</b>');
  assert.equal(textOf(root.children.find((c) => c.name === 'text')), '中文 <ok> A');
});

/* -------------------------------- layout -------------------------------- */

const fakeMeasure = (topic, depth) => {
  const len = (topic.title || ' ').length;
  return {
    lines: [topic.title || ' '],
    w: 40 + len * 8,
    h: depth === 0 ? 44 : 32,
    fontSize: 14,
    weight: 400,
    font: '14px x',
    lineHeight: 20,
    padX: 10,
    padY: 8,
    markerH: 0,
    labelH: 0,
    markers: [],
    labels: [],
    radius: 8,
    hasChildren: topic.children.length > 0,
    collapsed: !!topic.collapsed,
    childCount: topic.children.length,
  };
};

await test('布局：四种结构均无 NaN 且边数正确', async () => {
  const { sheets } = await readXmind(readFileSync(SAMPLE));
  const root = sheets[0].root;
  const total = visibleCount(root); // 样本里有一个折叠分支
  assert.ok(total < countTopics(root), '样本应包含折叠分支');
  for (const structure of ['map', 'right', 'left', 'down']) {
    const layout = computeLayout(root, { structure, measure: fakeMeasure });
    assert.equal(layout.nodes.length, total);
    assert.equal(layout.edges.length, total - 1);
    for (const n of layout.nodes) {
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y), `node ${n.id} 坐标非法`);
      assert.ok(n.id, '布局节点必须带 id（data-id 依赖它）');
    }
    for (const e of layout.edges) assert.ok(!e.d.includes('NaN'), '边路径含 NaN');
    assert.ok(layout.bounds.width > 0 && layout.bounds.height > 0);
  }
});

await test('布局：折叠节点不展开子主题', async () => {
  const { sheets } = await readXmind(readFileSync(SAMPLE));
  const root = sheets[0].root;
  const before = computeLayout(root, { structure: 'map', measure: fakeMeasure }).nodes.length;
  const branch = root.children[0];
  const hidden = countTopics(branch) - 1;
  branch.collapsed = true;
  const after = computeLayout(root, { structure: 'map', measure: fakeMeasure }).nodes.length;
  assert.equal(after, before - hidden);
});

/* -------------------- 可选：额外验证任意真实文件 -------------------- */

if (process.env.XMIND_SAMPLE) {
  await test('打开 XMIND_SAMPLE 指定的真实文件', async () => {
    const { sheets } = await readXmind(readFileSync(process.env.XMIND_SAMPLE));
    assert.ok(sheets.length >= 1);
    assert.ok(countTopics(sheets[0].root) >= 1);
    console.log(
      `    样本：${sheets[0].title} · 根主题 “${sheets[0].root.title}” · ${countTopics(sheets[0].root)} 个主题`,
    );
  });
}

/* -------------------------------- report -------------------------------- */

const failed = results.filter((r) => r[0] === 'FAIL');
for (const [state, name, err] of results) {
  console.log(`${state === 'PASS' ? '✓' : '✗'} ${name}`);
  if (err) console.log('   ', err.message);
}
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
