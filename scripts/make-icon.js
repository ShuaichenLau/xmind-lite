// Generates assets/icon.png + assets/icon.ico without any third-party deps.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, 'assets');

/* ------------------------------ tiny raster ------------------------------ */

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i += 1) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* --------------------------------- drawing -------------------------------- */

const BG = [47, 111, 235];
const FG = [255, 255, 255];

function drawIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const r = size * 0.22; // rounded corner radius
  const cx = size / 2;
  const cy = size / 2;
  const nodeR = size * 0.085;
  const dot = size * 0.052;

  // mind-map node positions (relative to icon box)
  const nodes = [
    [0.5, 0.5],
    [0.755, 0.29],
    [0.755, 0.71],
    [0.245, 0.29],
    [0.245, 0.71],
  ].map(([x, y]) => [x * size, y * size]);

  const inRoundRect = (x, y) => {
    const pad = size * 0.02;
    const x0 = pad;
    const y0 = pad;
    const x1 = size - pad;
    const y1 = size - pad;
    if (x < x0 || x > x1 || y < y0 || y > y1) return 0;
    const dx = Math.max(x0 + r - x, 0, x - (x1 - r));
    const dy = Math.max(y0 + r - y, 0, y - (y1 - r));
    const d = Math.hypot(dx, dy);
    return d <= r ? 1 : 0;
  };

  // distance from point to segment
  const distToSeg = (px, py, ax, ay, bx, by) => {
    const vx = bx - ax;
    const vy = by - ay;
    const wx = px - ax;
    const wy = py - ay;
    const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (vx * vx + vy * vy || 1)));
    return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
  };

  const lineW = Math.max(1, size * 0.028);
  const center = nodes[0];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const inside = inRoundRect(px, py);
      let color = null;

      if (inside) color = BG;

      // connecting lines
      if (inside) {
        for (let i = 1; i < nodes.length; i += 1) {
          if (distToSeg(px, py, center[0], center[1], nodes[i][0], nodes[i][1]) <= lineW / 2) color = FG;
        }
      }
      // nodes
      if (inside) {
        const dCenter = Math.hypot(px - center[0], py - center[1]);
        if (dCenter <= nodeR) color = FG;
        else {
          for (let i = 1; i < nodes.length; i += 1) {
            if (Math.hypot(px - nodes[i][0], py - nodes[i][1]) <= dot) color = FG;
          }
        }
      }

      const o = (y * size + x) * 4;
      if (!inside) {
        buf[o + 3] = 0;
      } else {
        buf[o] = color[0];
        buf[o + 1] = color[1];
        buf[o + 2] = color[2];
        // subtle anti-aliasing on the rounded corners
        buf[o + 3] = 255;
      }
    }
  }
  return buf;
}

/* ---------------------------------- ico ---------------------------------- */

function encodeIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + images.length * 16;
  for (const img of images) {
    const e = Buffer.alloc(16);
    e[0] = img.size >= 256 ? 0 : img.size;
    e[1] = img.size >= 256 ? 0 : img.size;
    e[2] = 0;
    e[3] = 0;
    e.writeUInt16LE(1, 4); // planes
    e.writeUInt16LE(32, 6); // bpp
    e.writeUInt32BE(0, 8);
    e.writeUInt32LE(img.png.length, 8);
    e.writeUInt32LE(offset, 12);
    entries.push(e);
    offset += img.png.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

/* ---------------------------------- main --------------------------------- */

mkdirSync(OUT, { recursive: true });
const sizes = [256, 128, 64, 48, 32, 16];
const images = sizes.map((size) => ({ size, png: encodePng(size, size, drawIcon(size)) }));
writeFileSync(join(OUT, 'icon.png'), encodePng(256, 256, drawIcon(256)));
writeFileSync(join(OUT, 'icon.ico'), encodeIco(images));
console.log('[icon] assets/icon.png + assets/icon.ico 已生成');
