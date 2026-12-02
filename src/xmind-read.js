// Reading .xmind workbooks (XMind 2020+ content.json, XMind 8 content.xml).
import { openZip } from './zip.js';
import { parseXML, localName, childElements, firstChild, textOf } from './xml.js';
import { createTopic, createSheet, structureToKind, uid } from './model.js';

/**
 * @param {ArrayBuffer|Uint8Array|Blob} data
 * @returns {Promise<{sheets: object[], meta: object}>}
 */
export async function readXmind(data) {
  const zip = await openZip(data);

  const jsonFile = zip.file('content.json');
  if (jsonFile) {
    const text = await jsonFile.async('string');
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      throw new Error('content.json 解析失败: ' + err.message);
    }
    const sheets = sheetsFromZen(parsed);
    if (!sheets.length) throw new Error('content.json 中没有任何画布');
    return { sheets, meta: await readMetadata(zip), format: 'zen' };
  }

  const xmlFile = zip.file('content.xml');
  if (xmlFile) {
    const text = await xmlFile.async('string');
    const sheets = sheetsFromLegacyXml(text);
    if (!sheets.length) throw new Error('content.xml 中没有任何画布');
    return { sheets, meta: await readMetadata(zip), format: 'legacy' };
  }

  throw new Error('不是有效的 .xmind 文件（缺少 content.json / content.xml）');
}

export async function readMetadata(zip) {
  const file = zip.file('metadata.json');
  if (!file) return {};
  try {
    return JSON.parse(await file.async('string')) || {};
  } catch {
    return {};
  }
}

/* ------------------------------- XMind Zen ------------------------------- */

export function sheetsFromZen(data) {
  let list;
  if (Array.isArray(data)) list = data;
  else if (data && Array.isArray(data.sheets)) list = data.sheets;
  else if (data && data.rootTopic) list = [data];
  else list = [];
  return list.filter((s) => s && (s.rootTopic || s.class === 'sheet')).map(sheetFromZen);
}

export function sheetFromZen(sheet) {
  const rootRaw = sheet.rootTopic || {};
  const root = topicFromZen(rootRaw);
  if (!root.title) root.title = sheet.title || '中心主题';
  const s = createSheet(sheet.title || '画布 1');
  s.id = sheet.id || s.id;
  s.title = sheet.title || '画布 1';
  s.root = root;
  s.structure = structureToKind(rootRaw.structureClass || sheet.structureClass);
  s.theme = 'classic';
  s.raw = sheet;
  s.rawTheme = sheet.theme || null;
  s.legend = sheet.legend || null;
  return s;
}

export function topicFromZen(raw) {
  if (!raw || typeof raw !== 'object') raw = {};
  const topic = createTopic(typeof raw.title === 'string' ? raw.title : '', raw.id || uid('topic'));
  topic.notes = extractZenNotes(raw.notes);
  topic.labels = Array.isArray(raw.labels) ? raw.labels.filter((l) => typeof l === 'string') : [];
  topic.markers = Array.isArray(raw.markers)
    ? raw.markers.map((m) => (typeof m === 'string' ? m : m && m.markerId)).filter(Boolean)
    : [];
  topic.collapsed = raw.branch === 'folded';
  const attached = raw.children && Array.isArray(raw.children.attached) ? raw.children.attached : [];
  topic.children = attached.map(topicFromZen);
  topic.raw = raw;
  return topic;
}

function extractZenNotes(notes) {
  if (!notes) return '';
  if (typeof notes === 'string') return notes;
  if (notes.plain && typeof notes.plain.content === 'string') return notes.plain.content;
  if (notes.realHTML && typeof notes.realHTML.content === 'string') return stripHtml(notes.realHTML.content);
  if (notes.html && typeof notes.html.content === 'string') return stripHtml(notes.html.content);
  return '';
}

/* ------------------------------ XMind 8 XML ------------------------------ */

export function sheetsFromLegacyXml(xmlText) {
  const doc = parseXML(xmlText);
  const sheets = findAllLocal(doc, 'sheet');
  return sheets.map(sheetFromLegacy);
}

function findAllLocal(node, name, out = []) {
  for (const child of node.children || []) {
    if (localName(child.name) === name) out.push(child);
    findAllLocal(child, name, out);
  }
  return out;
}

function sheetFromLegacy(el) {
  const topicEls = childElements(el, 'topic');
  const rootEl = topicEls[0] || null;
  const title = firstChild(el, 'title') ? textOf(firstChild(el, 'title')) : '';
  const sheet = createSheet(title || '画布 1');
  sheet.id = el.attrs.id || sheet.id;
  sheet.title = title || '画布 1';
  sheet.root = rootEl ? topicFromLegacy(rootEl) : createTopic(title || '中心主题');
  if (!rootEl && title) sheet.root.title = title;
  sheet.structure = structureToKind(
    (rootEl && (rootEl.attrs['structure-class'] || rootEl.attrs.structureClass)) || '',
  );
  sheet.raw = {};
  return sheet;
}

function topicFromLegacy(el) {
  const titleEl = firstChild(el, 'title');
  const title = titleEl ? textOf(titleEl) : el.attrs.title || '';
  const topic = createTopic(title, el.attrs.id || uid('topic'));

  const childrenEl = firstChild(el, 'children');
  if (childrenEl) {
    const groups = childElements(childrenEl, 'topics');
    if (groups.length) {
      for (const group of groups) {
        const type = group.attrs.type || 'attached';
        if (type !== 'attached') continue;
        for (const t of childElements(group, 'topic')) topic.children.push(topicFromLegacy(t));
      }
    } else {
      for (const t of childElements(childrenEl, 'topic')) topic.children.push(topicFromLegacy(t));
    }
  }

  const notesEl = firstChild(el, 'notes');
  if (notesEl) {
    const plain = firstChild(notesEl, 'plain');
    topic.notes = plain ? textOf(plain).trim() : textOf(notesEl).trim();
  }

  const markerRefs = firstChild(el, 'marker-refs');
  if (markerRefs) {
    topic.markers = childElements(markerRefs, 'marker-ref')
      .map((m) => m.attrs['marker-id'] || m.attrs.markerId)
      .filter(Boolean);
  }

  const labelsEl = firstChild(el, 'labels');
  if (labelsEl) {
    topic.labels = childElements(labelsEl, 'label')
      .map((l) => textOf(l).trim())
      .filter(Boolean);
  }

  const branch = el.attrs.branch;
  if (branch === 'folded') topic.collapsed = true;

  return topic;
}

/* --------------------------------- utils --------------------------------- */

export function stripHtml(html) {
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
