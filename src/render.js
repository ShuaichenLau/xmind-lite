// SVG markup generation (string based so the same code powers on-screen view and PNG export).
import { FONT_STACK, nodeColors, hexToRgba, getTheme } from './theme.js';
import { markerInfo, labelsText } from './markers.js';

export function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const round = (n) => Math.round(n * 100) / 100;

function estimateWidth(text, fontSize) {
  let w = 0;
  for (const ch of String(text ?? '')) {
    w += /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/.test(ch)
      ? fontSize
      : fontSize * 0.58;
  }
  return w;
}

export function edgeMarkup(layout, theme) {
  const byId = layout.byId;
  let html = '';
  for (const e of layout.edges) {
    const child = byId.get(e.to);
    if (!child) continue;
    const color = child.depth <= 1 ? nodeColors(theme, child).color : theme.edge;
    const width = child.depth <= 1 ? 2.6 : 1.7;
    html += `<path d="${e.d}" fill="none" stroke="${color}" stroke-opacity="${
      child.depth <= 1 ? 0.9 : 0.75
    }" stroke-width="${width}" stroke-linecap="round"/>`;
  }
  return html;
}

export function nodeMarkup(node, theme, selectedId) {
  const colors = nodeColors(theme, node);
  const isSelected = node.id === selectedId;
  const rx = node.radius;
  let html = `<g class="node${isSelected ? ' selected' : ''}" data-id="${escapeXml(node.id)}" transform="translate(${round(
    node.x,
  )},${round(node.y)})">`;

  html += `<rect class="node-box" x="0" y="0" width="${node.w}" height="${node.h}" rx="${rx}" ry="${rx}" fill="${
    colors.fill
  }" stroke="${colors.stroke}" stroke-width="${node.depth === 0 ? 0 : 1.6}"/>`;

  // markers row
  if (node.markers.length) {
    node.markers.forEach((id, i) => {
      const info = markerInfo(id);
      if (!info) return;
      const cx = node.padX + 7 + i * 17;
      const cy = node.padY + 7;
      if (info.type === 'priority') {
        html += `<circle cx="${cx}" cy="${cy}" r="7" fill="${info.color}"/>`;
        html += `<text x="${cx}" y="${cy + 3.6}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#fff" font-family="${FONT_STACK}">${info.text}</text>`;
      } else if (info.type === 'emoji') {
        html += `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" font-family="${FONT_STACK}">${info.text}</text>`;
      } else {
        html += `<circle cx="${cx}" cy="${cy}" r="4" fill="${info.color}"/>`;
      }
    });
  }

  // title lines (root / first level are centred, deeper topics are left aligned)
  const centered = node.depth <= 1;
  const textTop = node.padY + node.markerH;
  node.lines.forEach((line, i) => {
    const y = textTop + node.lineHeight * (i + 0.78);
    const x = centered ? node.w / 2 : node.padX;
    const anchor = centered ? ' text-anchor="middle"' : '';
    html += `<text x="${round(x)}" y="${round(y)}"${anchor} font-size="${node.fontSize}" font-weight="${
      node.weight
    }" font-family="${FONT_STACK}" fill="${colors.text}" xml:space="preserve">${escapeXml(line)}</text>`;
  });

  // labels
  if (node.labels.length) {
    const labelText = labelsText(node.labels);
    const chipW = Math.min(node.w - node.padX * 2, estimateWidth(labelText, 11) + 16);
    const chipY = node.h - node.padY - 17;
    html += `<rect x="${node.padX}" y="${round(chipY)}" width="${round(chipW)}" height="16" rx="8" fill="${hexToRgba(
      colors.color,
      0.14,
    )}" stroke="${hexToRgba(colors.color, 0.35)}" stroke-width="1"/>`;
    html += `<text x="${node.padX + chipW / 2}" y="${round(chipY + 11.5)}" text-anchor="middle" font-size="11" font-weight="500" font-family="${FONT_STACK}" fill="${
      colors.color
    }">${escapeXml(clip(labelText, chipW))}</text>`;
  }

  // notes indicator
  if (node.topic.notes) {
    html += `<text x="${node.w - 7}" y="${node.padY + 10}" text-anchor="end" font-size="10.5" font-family="${FONT_STACK}" fill="${hexToRgba(
      colors.text,
      0.55,
    )}">📝</text>`;
  }

  // collapse toggle
  if (node.hasChildren) {
    let cx;
    let cy;
    if (node.side === 'left') {
      cx = -9;
      cy = node.h / 2;
    } else if (node.side === 'down') {
      cx = node.w / 2;
      cy = node.h + 9;
    } else if (node.side === 'center') {
      cx = node.w + 9;
      cy = node.h / 2;
    } else {
      cx = node.w + 9;
      cy = node.h / 2;
    }
    const glyph = node.collapsed ? String(node.childCount) : '−';
    html += `<g class="collapse" data-toggle="${escapeXml(node.id)}" transform="translate(${round(cx)},${round(
      cy,
    )})"><circle r="8" fill="${theme.toggleFill}" stroke="${theme.toggleStroke}" stroke-width="1.2"/>` +
      `<text x="0" y="3.4" text-anchor="middle" font-size="${
        node.collapsed ? 9 : 11
      }" font-weight="600" font-family="${FONT_STACK}" fill="${theme.toggleText}">${escapeXml(glyph)}</text></g>`;
  }

  html += '</g>';
  return html;
}

function clip(text, width) {
  const max = Math.max(4, Math.floor((width - 12) / 6.2));
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

export function mapMarkup(layout, themeName, selectedId) {
  const theme = getTheme(themeName);
  let nodes = '';
  for (const node of layout.nodes) nodes += nodeMarkup(node, theme, selectedId);
  return { edges: edgeMarkup(layout, theme), nodes, theme };
}

/** Full standalone SVG document string (for PNG export). */
export function standaloneSvg(layout, themeName, selectedId, scale = 2, background) {
  const theme = getTheme(themeName);
  const { edges, nodes } = mapMarkup(layout, themeName, selectedId);
  const b = layout.bounds;
  const pad = 40;
  const w = Math.max(1, b.width + pad * 2);
  const h = Math.max(1, b.height + pad * 2);
  const bg = background || theme.bg;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(w * scale)}" height="${Math.ceil(
    h * scale,
  )}" viewBox="${round(b.x - pad)} ${round(b.y - pad)} ${round(w)} ${round(h)}">
<rect x="${round(b.x - pad)}" y="${round(b.y - pad)}" width="${round(w)}" height="${round(h)}" fill="${bg}"/>
<g>${edges}</g>
<g>${nodes}</g>
</svg>`;
}
