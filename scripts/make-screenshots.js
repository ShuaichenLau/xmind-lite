// 生成 README 用的演示截图：node scripts/make-screenshots.js
// 依赖本地安装的 electron（devDependency），不需要打包。
import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const OUT = join(ROOT, 'docs', 'screenshots');
const DEMO = join(ROOT, 'test', 'fixtures', 'demo.xmind');
const SECOND = join(ROOT, 'test', 'fixtures', '路线图.xmind');

if (!existsSync(ELECTRON)) {
  console.error('没找到 electron，可先执行：npm install');
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });

const run = (args) =>
  execFileSync(ELECTRON, ['.', ...args], { cwd: ROOT, stdio: 'ignore', timeout: 60000 });

const captures = [
  { name: 'main', view: 'default', files: [DEMO] },
  { name: 'eyecare', view: 'eyecare', clean: true, files: [DEMO] },
  { name: 'dark', view: 'dark', clean: true, files: [DEMO] },
  { name: 'tabs', view: 'default', clean: true, files: [DEMO, SECOND] },
  { name: 'focus', view: 'default', clean: true, action: 'focus', files: [DEMO] },
  { name: 'collapsed', view: 'default', clean: true, action: 'collapse', files: [DEMO] },
];

// 先清掉本地会话，保证每次截图都是干净状态（单标签页、默认外观）
run(['--clear-storage']);

for (const shot of captures) {
  const args = [`--capture=${join(OUT, `${shot.name}.jpg`)}`, `--capture-view=${shot.view}`];
  if (shot.clean) args.push('--capture-clean');
  if (shot.action) args.push(`--capture-action=${shot.action}`);
  args.push(...shot.files);
  run(args);
  console.log(`[shots] ${shot.name}.jpg`);
}

console.log(`\n✅ 截图已输出到 ${OUT}`);
