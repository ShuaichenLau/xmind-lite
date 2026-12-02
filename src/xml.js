// Minimal, dependency-free XML parser (enough for XMind 8's content.xml).

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    const entity = ENTITIES[body];
    return entity === undefined ? match : entity;
  });
}

function findTagEnd(src, start) {
  let quote = null;
  for (let i = start + 1; i < src.length; i += 1) {
    const ch = src[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return src.length;
}

export function localName(name) {
  const i = name.indexOf(':');
  return i >= 0 ? name.slice(i + 1) : name;
}

/**
 * Parse XML text into a lightweight tree:
 * { name, attrs, children, text }
 */
export function parseXML(src) {
  const root = { name: '#document', attrs: {}, children: [], text: '' };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  let i = 0;

  const pushText = (raw, isCdata = false) => {
    if (!raw) return;
    const value = isCdata ? raw : decodeEntities(raw);
    top().text += value;
  };

  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      pushText(src.slice(i));
      break;
    }
    if (lt > i) pushText(src.slice(i, lt));

    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt);
      i = end < 0 ? src.length : end + 3;
      continue;
    }
    if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt);
      pushText(src.slice(lt + 9, end < 0 ? src.length : end), true);
      i = end < 0 ? src.length : end + 3;
      continue;
    }
    if (src.startsWith('<?', lt)) {
      const end = src.indexOf('?>', lt);
      i = end < 0 ? src.length : end + 2;
      continue;
    }
    if (src.startsWith('<!', lt)) {
      const end = src.indexOf('>', lt);
      i = end < 0 ? src.length : end + 1;
      continue;
    }

    const gt = findTagEnd(src, lt);
    const raw = src.slice(lt + 1, gt);
    i = gt + 1;

    if (raw[0] === '/') {
      if (stack.length > 1) stack.pop();
      continue;
    }

    const selfClosing = raw.endsWith('/');
    const body = selfClosing ? raw.slice(0, -1) : raw;
    const nameMatch = /^\s*([^\s/>]+)/.exec(body);
    if (!nameMatch) continue;

    const el = { name: nameMatch[1], attrs: {}, children: [], text: '' };
    const attrSource = body.slice(nameMatch[0].length);
    const attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = attrRe.exec(attrSource))) {
      el.attrs[m[1]] = decodeEntities(m[2] !== undefined ? m[2] : m[3]);
    }

    top().children.push(el);
    if (!selfClosing) stack.push(el);
  }
  return root;
}

export function childElements(node, name) {
  const wanted = name ? localName(name) : null;
  return (node.children || []).filter((c) => !wanted || localName(c.name) === wanted);
}

export function firstChild(node, name) {
  return childElements(node, name)[0] || null;
}

export function findAll(node, name, out = []) {
  const wanted = localName(name);
  for (const child of node.children || []) {
    if (localName(child.name) === wanted) out.push(child);
    findAll(child, name, out);
  }
  return out;
}

export function textOf(node) {
  if (!node) return '';
  let out = node.text || '';
  for (const child of node.children || []) out += textOf(child);
  return out;
}
