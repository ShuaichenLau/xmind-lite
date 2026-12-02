// Writing .xmind workbooks in the modern (XMind 2020+) format.
import { createZip } from './zip.js';
import { kindToStructure } from './model.js';

/**
 * @param {object[]} sheets document sheets
 * @param {{activeId?:string, type?:'blob'|'uint8array', creator?:object}} [options]
 */
export async function writeXmind(sheets, options = {}) {
  const zip = await createZip();
  const content = sheets.map(sheetToZen);
  const metadata = {
    creator: options.creator || { name: 'XMind Lite', version: '1.0.0' },
    activeSheetId: options.activeId || (sheets[0] && sheets[0].id),
  };
  const manifest = {
    'file-entries': {
      'content.json': {},
      'metadata.json': {},
    },
  };

  zip.file('content.json', JSON.stringify(content));
  zip.file('metadata.json', JSON.stringify(metadata));
  zip.file('manifest.json', JSON.stringify(manifest));

  return zip.generateAsync({
    type: options.type || 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

export function sheetToZen(sheet) {
  const raw = sheet.raw && typeof sheet.raw === 'object' ? sheet.raw : {};
  const out = { ...raw };
  out.id = sheet.id;
  out.class = 'sheet';
  out.title = sheet.title || '画布 1';
  out.rootTopic = topicToZen(sheet.root, true, sheet.structure);
  if (sheet.rawTheme) out.theme = sheet.rawTheme;
  if (sheet.legend) out.legend = sheet.legend;
  return out;
}

export function topicToZen(topic, isRoot = false, structure) {
  const raw = topic.raw && typeof topic.raw === 'object' ? topic.raw : {};
  const out = { ...raw };
  out.id = topic.id;
  out.class = 'topic';
  out.title = topic.title ?? '';

  // children
  const extraChildren = [];
  if (raw.children && typeof raw.children === 'object') {
    for (const [key, value] of Object.entries(raw.children)) {
      if (key !== 'attached' && Array.isArray(value)) extraChildren.push([key, value]);
    }
  }
  const attached = (topic.children || []).map((c) => topicToZen(c, false));
  if (attached.length || extraChildren.length) {
    const children = {};
    if (attached.length) children.attached = attached;
    for (const [key, value] of extraChildren) children[key] = value;
    out.children = children;
  } else {
    delete out.children;
  }

  // notes
  if (topic.notes) {
    const plain = { content: topic.notes };
    out.notes = { plain, realHTML: { content: notesToHtml(topic.notes) }, html: { content: notesToHtml(topic.notes) } };
  } else {
    delete out.notes;
  }

  // labels
  if (topic.labels && topic.labels.length) out.labels = [...topic.labels];
  else delete out.labels;

  // markers
  if (topic.markers && topic.markers.length) {
    const known = new Map(
      (Array.isArray(raw.markers) ? raw.markers : [])
        .filter((m) => m && m.markerId)
        .map((m) => [m.markerId, m]),
    );
    out.markers = topic.markers.map((id) => known.get(id) || { markerId: id });
  } else {
    delete out.markers;
  }

  if (topic.collapsed) out.branch = 'folded';
  else if (out.branch === 'folded') delete out.branch;

  if (isRoot) out.structureClass = kindToStructure(structure);
  return out;
}

function notesToHtml(text) {
  const escaped = String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const body = escaped
    .split(/\n{2,}/)
    .map((para) => `<p>${para.replace(/\n/g, '<br/>')}</p>`)
    .join('');
  return `<html><body>${body}</body></html>`;
}
