// 版本号自增：node scripts/bump-version.js [patch|minor|major|x.y.z] [--quiet]
// 只改 package.json 的 version，并同步文档里出现的安装包文件名 / 版本字样。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PKG = join(ROOT, 'package.json');

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const quiet = process.argv.includes('--quiet');
const kind = args[0] || 'patch';

const pkg = JSON.parse(readFileSync(PKG, 'utf8'));
const current = String(pkg.version || '0.0.0');

function parse(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
}

function nextVersion(kind) {
  if (/^\d+\.\d+\.\d+/.test(kind)) return kind;
  const [major, minor, patch] = parse(current);
  if (kind === 'major') return `${major + 1}.0.0`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  if (kind === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(`未知的版本类型：${kind}（可用 patch / minor / major / x.y.z）`);
}

const next = nextVersion(kind);
if (next === current) {
  if (!quiet) console.log(`[version] 已是 ${current}，无变化`);
  process.exit(0);
}

pkg.version = next;
writeFileSync(PKG, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

// 同步文档/脚本里硬编码的版本与安装包文件名
const touched = [];
const docTargets = ['README.md'];
for (const rel of docTargets) {
  const file = join(ROOT, rel);
  if (!existsSync(file)) continue;
  const before = readFileSync(file, 'utf8');
  const after = before
    .split(`XMind-Lite-Setup-${current}-x64.exe`).join(`XMind-Lite-Setup-${next}-x64.exe`)
    .split(`版本 ${current}`).join(`版本 ${next}`);
  if (after !== before) {
    writeFileSync(file, after, 'utf8');
    touched.push(rel);
  }
}

if (!quiet) {
  console.log(`[version] ${current} -> ${next}` + (touched.length ? `（同步更新：${touched.join(', ')}）` : ''));
}

// 供脚本读取
if (process.env.XMIND_BUMP_OUTPUT) {
  writeFileSync(process.env.XMIND_BUMP_OUTPUT, next, 'utf8');
}
