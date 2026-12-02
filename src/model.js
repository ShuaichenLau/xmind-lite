// Document model: plain, JSON-serializable objects.
// topic = { id, title, children[], notes, labels[], markers[], collapsed, raw{} }

let counter = 0;

export function uid(prefix = 't') {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function createTopic(title = '', id) {
  return {
    id: id || uid('topic'),
    title,
    children: [],
    notes: '',
    labels: [],
    markers: [],
    collapsed: false,
    raw: {},
  };
}

export function createSheet(title = '画布 1', rootTitle = '中心主题') {
  return {
    id: uid('sheet'),
    title,
    structure: 'map',
    theme: 'classic',
    root: createTopic(rootTitle),
    raw: {},
    rawTheme: null,
  };
}

export function createDocument() {
  return [createSheet()];
}

/* ---------- traversal ---------- */

export function walk(topic, fn, depth = 0, parent = null) {
  if (fn(topic, depth, parent) === false) return;
  for (const child of topic.children) walk(child, fn, depth + 1, topic);
}

export function findTopic(root, id) {
  if (!root || !id) return null;
  let found = null;
  walk(root, (t) => {
    if (t.id === id) {
      found = t;
      return false;
    }
    return true;
  });
  return found;
}

export function findParent(root, id) {
  let found = null;
  walk(root, (t) => {
    if (t.children.some((c) => c.id === id)) {
      found = t;
      return false;
    }
    return true;
  });
  return found;
}

export function isAncestor(maybeAncestor, node) {
  if (!maybeAncestor || !node) return false;
  if (maybeAncestor === node) return true;
  let hit = false;
  walk(maybeAncestor, (t) => {
    if (t === node) {
      hit = true;
      return false;
    }
    return true;
  });
  return hit;
}

export function countTopics(root) {
  let n = 0;
  walk(root, () => {
    n += 1;
  });
  return n;
}

export function depthOf(root, id) {
  let d = -1;
  walk(root, (t, depth) => {
    if (t.id === id) {
      d = depth;
      return false;
    }
    return true;
  });
  return d;
}

/* ---------- structure mapping (XMind structureClass <-> our layout kind) ---------- */

const STRUCTURE_TO_KIND = {
  'org.xmind.ui.map.unbalanced': 'map',
  'org.xmind.ui.map.clockwise': 'map',
  'org.xmind.ui.map.anticlockwise': 'map',
  'org.xmind.ui.logic.right': 'right',
  'org.xmind.ui.logic.left': 'left',
  'org.xmind.ui.tree.right': 'right',
  'org.xmind.ui.tree.left': 'left',
  'org.xmind.ui.org-chart.down': 'down',
  'org.xmind.ui.org-chart.up': 'down',
  'org.xmind.ui.timeline.horizontal': 'right',
  'org.xmind.ui.fishbone.rightHeaded': 'right',
  'org.xmind.ui.fishbone.leftHeaded': 'left',
};

const KIND_TO_STRUCTURE = {
  map: 'org.xmind.ui.map.unbalanced',
  right: 'org.xmind.ui.logic.right',
  left: 'org.xmind.ui.logic.left',
  down: 'org.xmind.ui.org-chart.down',
};

export function structureToKind(structureClass) {
  if (!structureClass) return 'map';
  return STRUCTURE_TO_KIND[structureClass] || 'map';
}

export function kindToStructure(kind) {
  return KIND_TO_STRUCTURE[kind] || KIND_TO_STRUCTURE.map;
}

export function kindLabel(kind) {
  return { map: '思维导图', right: '逻辑图（右）', left: '逻辑图（左）', down: '组织架构' }[kind] || kind;
}

/* ---------- small helpers ---------- */

export function cloneDoc(sheets) {
  return JSON.parse(JSON.stringify(sheets));
}
