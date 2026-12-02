// Text measuring + wrapping for topic boxes (browser only).
import { FONT_STACK } from './theme.js';
import { markerInfo, labelsText } from './markers.js';

let ctx = null;
function context() {
  if (!ctx) {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 8;
    ctx = canvas.getContext('2d');
  }
  return ctx;
}

const TOKEN_RE = /[A-Za-z0-9_@#.,:;'"()[\]{}+\-*/=&%$!?<>|~^\\]+|\s+|./gu;

function tokenize(text) {
  return text.match(TOKEN_RE) || [];
}

export function wrapText(text, maxWidth, font) {
  const c = context();
  c.font = font;
  const out = [];
  for (const paragraph of String(text ?? '').split(/\r?\n/)) {
    if (!paragraph) {
      out.push('');
      continue;
    }
    let line = '';
    for (const token of tokenize(paragraph)) {
      const candidate = line + token;
      if (line && c.measureText(candidate).width > maxWidth) {
        out.push(line.replace(/\s+$/, ''));
        line = /^\s+$/.test(token) ? '' : token.replace(/^\s+/, '');
      } else if (!line && c.measureText(token).width > maxWidth) {
        // a single very long word: hard-break per character
        let chunk = '';
        for (const ch of token) {
          if (chunk && c.measureText(chunk + ch).width > maxWidth) {
            out.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        line = chunk;
      } else {
        line = candidate;
      }
    }
    out.push(line.replace(/\s+$/, ''));
  }
  if (!out.length) out.push('');
  // safety net: hard-split any line that is still wider than the box
  const fixed = [];
  for (const l of out) {
    if (!l || c.measureText(l).width <= maxWidth) {
      fixed.push(l);
      continue;
    }
    let chunk = '';
    for (const ch of l) {
      if (chunk && c.measureText(chunk + ch).width > maxWidth) {
        fixed.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    if (chunk) fixed.push(chunk);
  }
  return fixed.length ? fixed : [''];
}

export function textWidth(text, font) {
  const c = context();
  c.font = font;
  return c.measureText(String(text ?? '')).width;
}

/**
 * Measure a topic box. Returns everything needed by layout + render so both stay in sync.
 */
export function measureTopic(topic, depth) {
  const isRoot = depth === 0;
  const fontSize = isRoot ? 18 : depth === 1 ? 15 : 14;
  const weight = isRoot ? 700 : depth === 1 ? 600 : 400;
  const font = `${weight} ${fontSize}px ${FONT_STACK}`;
  const padX = isRoot ? 18 : 14;
  const padY = isRoot ? 12 : 9;
  const lineHeight = Math.round(fontSize * 1.45);
  const maxTextWidth = isRoot ? 300 : 230;

  const lines = wrapText(topic.title || ' ', maxTextWidth, font);
  let contentW = 0;
  for (const line of lines) contentW = Math.max(contentW, textWidth(line || ' ', font));

  const markers = topic.markers || [];
  const labels = topic.labels || [];

  const markerH = markers.length ? 19 : 0;
  const labelH = labels.length ? 21 : 0;

  let labelW = 0;
  if (labels.length) {
    labelW = textWidth(labelsText(labels), `500 11px ${FONT_STACK}`) + 20;
  }

  const minW = isRoot ? 96 : 52;
  const w = Math.max(minW, Math.ceil(contentW + padX * 2), labelW, markers.length * 17 + padX * 2);
  const h = Math.ceil(padY * 2 + markerH + lines.length * lineHeight + labelH);

  return {
    lines,
    w,
    h,
    fontSize,
    weight,
    font,
    lineHeight,
    padX,
    padY,
    markerH,
    labelH,
    markers,
    labels,
    radius: isRoot ? 14 : depth === 1 ? 10 : 8,
    hasChildren: (topic.children || []).length > 0,
    collapsed: !!topic.collapsed,
    childCount: (topic.children || []).length,
  };
}

export { markerInfo };
