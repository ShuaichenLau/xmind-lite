// Pure layout engine: computes node boxes and edge paths from a topic tree.
import { FONT_STACK } from './theme.js';

const DEFAULTS = { gapH: 64, gapV: 14 };

/**
 * @param {object} root topic tree
 * @param {{structure?:'map'|'right'|'left'|'down', measure:(t,d)=>object, gapH?:number, gapV?:number}} options
 */
export function computeLayout(root, options = {}) {
  const measure = options.measure;
  if (typeof measure !== 'function') throw new Error('computeLayout: `measure` is required');
  const structure = options.structure || 'map';
  const gapH = options.gapH ?? DEFAULTS.gapH;
  const gapV = options.gapV ?? DEFAULTS.gapV;

  const sizes = new Map();
  (function index(t, depth) {
    sizes.set(t.id, { ...measure(t, depth), depth });
    for (const c of t.children || []) index(c, depth + 1);
  })(root, 0);

  const nodes = [];
  const byId = new Map();
  const edges = [];

  const kidsOf = (t) => (t.collapsed ? [] : t.children || []);
  const sizeOf = (t) => sizes.get(t.id);

  // Subtree extents (memoised per layout run).
  const extH = new Map();
  const extW = new Map();
  function subtreeH(t) {
    if (extH.has(t.id)) return extH.get(t.id);
    const s = sizeOf(t);
    const kids = kidsOf(t);
    let v = s.h;
    if (kids.length) {
      let sum = 0;
      kids.forEach((c, i) => (sum += subtreeH(c) + (i ? gapV : 0)));
      v = Math.max(s.h, sum);
    }
    extH.set(t.id, v);
    return v;
  }
  function subtreeW(t) {
    if (extW.has(t.id)) return extW.get(t.id);
    const s = sizeOf(t);
    const kids = kidsOf(t);
    let v = s.w;
    if (kids.length) {
      let sum = 0;
      kids.forEach((c, i) => (sum += subtreeW(c) + (i ? gapH : 0)));
      v = Math.max(s.w, sum);
    }
    extW.set(t.id, v);
    return v;
  }

  function addNode(t, x, y, side, branch, dir) {
    const s = sizeOf(t);
    const node = { id: t.id, ...s, topic: t, x, y, side, branch, dir, hasChildren: s.hasChildren };
    nodes.push(node);
    byId.set(t.id, node);
    return node;
  }

  /** horizontal tree; `innerX` is the edge facing the parent */
  function placeH(t, innerX, yCenter, dir, branch) {
    const s = sizeOf(t);
    const x = dir > 0 ? innerX : innerX - s.w;
    const node = addNode(t, x, yCenter - s.h / 2, dir > 0 ? 'right' : 'left', branch, dir);
    const kids = kidsOf(t);
    if (!kids.length) return node;
    let total = 0;
    kids.forEach((c, i) => (total += subtreeH(c) + (i ? gapV : 0)));
    let y = yCenter - total / 2;
    const childInnerX = dir > 0 ? x + s.w + gapH : x - gapH;
    for (const c of kids) {
      const h = subtreeH(c);
      const child = placeH(c, childInnerX, y + h / 2, dir, branch);
      edges.push({ from: t.id, to: c.id, d: edgePathH(node, child) });
      y += h + gapV;
    }
    return node;
  }

  /** vertical tree (org chart) */
  function placeV(t, xCenter, yTop, branch) {
    const s = sizeOf(t);
    const node = addNode(t, xCenter - s.w / 2, yTop, 'down', branch, 1);
    const kids = kidsOf(t);
    if (!kids.length) return node;
    let total = 0;
    kids.forEach((c, i) => (total += subtreeW(c) + (i ? gapH : 0)));
    let x = xCenter - total / 2;
    const childTop = yTop + s.h + gapV + 22;
    for (const c of kids) {
      const w = subtreeW(c);
      const child = placeV(c, x + w / 2, childTop, branch);
      edges.push({ from: t.id, to: c.id, d: edgePathV(node, child) });
      x += w + gapH;
    }
    return node;
  }

  if (structure === 'down') {
    placeV(root, 0, 0, -1);
  } else if (structure === 'right' || structure === 'left') {
    const s = sizeOf(root);
    const dir = structure === 'right' ? 1 : -1;
    const innerX = dir > 0 ? 0 : s.w;
    placeH(root, innerX, 0, dir, -1);
  } else {
    // balanced mind map: split depth-1 branches by weight on both sides
    const s = sizeOf(root);
    const rootNode = addNode(root, 0, -s.h / 2, 'center', -1, 1);
    const kids = kidsOf(root).map((k, i) => ({ topic: k, h: subtreeH(k), i }));
    const sorted = [...kids].sort((a, b) => b.h - a.h);
    const right = [];
    const left = [];
    let rTotal = 0;
    let lTotal = 0;
    const indexOf = new Map(kids.map((k) => [k.topic.id, k.i]));
    for (const it of sorted) {
      if (rTotal <= lTotal) {
        right.push(it);
        rTotal += it.h + gapV;
      } else {
        left.push(it);
        lTotal += it.h + gapV;
      }
    }
    const byOrder = (a, b) => indexOf.get(a.topic.id) - indexOf.get(b.topic.id);
    right.sort(byOrder);
    left.sort(byOrder);

    const placeSide = (items, dir) => {
      if (!items.length) return;
      let total = 0;
      items.forEach((it, i) => (total += it.h + (i ? gapV : 0)));
      let y = -total / 2;
      for (const it of items) {
        const innerX = dir > 0 ? s.w + gapH : -gapH;
        const child = placeH(it.topic, innerX, y + it.h / 2, dir, indexOf.get(it.topic.id));
        edges.push({ from: root.id, to: it.topic.id, d: edgePathH(rootNode, child) });
        y += it.h + gapV;
      }
    };
    placeSide(right, 1);
    placeSide(left, -1);
  }

  const bounds = getBounds(nodes);
  return { nodes, edges, byId, bounds, structure };
}

export function edgePathH(parent, child) {
  const right = child.x >= parent.x;
  const x1 = right ? parent.x + parent.w : parent.x;
  const y1 = parent.y + parent.h / 2;
  const x2 = right ? child.x : child.x + child.w;
  const y2 = child.y + child.h / 2;
  const dx = Math.max(16, Math.abs(x2 - x1) / 2);
  const c1 = right ? x1 + dx : x1 - dx;
  const c2 = right ? x2 - dx : x2 + dx;
  return `M${r(x1)},${r(y1)} C${r(c1)},${r(y1)} ${r(c2)},${r(y2)} ${r(x2)},${r(y2)}`;
}

export function edgePathV(parent, child) {
  const x1 = parent.x + parent.w / 2;
  const y1 = parent.y + parent.h;
  const x2 = child.x + child.w / 2;
  const y2 = child.y;
  const dy = Math.max(18, (y2 - y1) / 2);
  return `M${r(x1)},${r(y1)} C${r(x1)},${r(y1 + dy)} ${r(x2)},${r(y2 - dy)} ${r(x2)},${r(y2)}`;
}

function r(n) {
  return Math.round(n * 100) / 100;
}

export function getBounds(nodes) {
  if (!nodes.length) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x - 12);
    minY = Math.min(minY, n.y - 12);
    maxX = Math.max(maxX, n.x + n.w + 12);
    maxY = Math.max(maxY, n.y + n.h + 14);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export { FONT_STACK };
