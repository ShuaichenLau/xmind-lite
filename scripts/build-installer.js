// 生成 Windows 安装包：自动递增版本号 -> 生成图标 -> 调用 electron-builder（NSIS）
//   用法：
//     node scripts/build-installer.js             # 补丁号 +1，然后打包
//     node scripts/build-installer.js minor       # 次版本号 +1
//     node scripts/build-installer.js 0.3.0       # 指定版本
//     node scripts/build-installer.js --no-bump   # 不改版本，按当前版本重新打包
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const noBump = argv.includes('--no-bump');
const kind = argv.find((a) => !a.startsWith('--')) || 'patch';

const pkgPath = join(ROOT, 'package.json');
const readVersion = () => JSON.parse(readFileSync(pkgPath, 'utf8')).version;

const before = readVersion();

if (!noBump) {
  execFileSync(process.execPath, [join(ROOT, 'scripts', 'bump-version.js'), kind], {
    cwd: ROOT,
    stdio: 'inherit',
  });
} else {
  console.log(`[installer] --no-bump：保持 ${before}`);
}

const version = readVersion();

// 图标（保证 exe 与安装包有图标）
execFileSync(process.execPath, [join(ROOT, 'scripts', 'make-icon.js')], { cwd: ROOT, stdio: 'inherit' });

const env = {
  ...process.env,
  CSC_IDENTITY_AUTO_DISCOVERY: 'false',
  // 网络受限时走镜像（可用环境变量覆盖）
  ELECTRON_MIRROR: process.env.ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/',
  ELECTRON_BUILDER_BINARIES_MIRROR:
    process.env.ELECTRON_BUILDER_BINARIES_MIRROR ||
    'https://npmmirror.com/mirrors/electron-builder-binaries/',
};

// 直接调用 electron-builder 的 CLI 入口，避免 npx/shell 的转义问题
const cli = join(ROOT, 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js');
console.log(`[installer] 开始打包 v${version} …`);
execFileSync(process.execPath, [cli, '--win', 'nsis', '--x64'], {
  cwd: ROOT,
  stdio: 'inherit',
  env,
});

const artifact = join(ROOT, 'dist-installer', `XMind-Lite-Setup-${version}-x64.exe`);
if (existsSync(artifact)) {
  const mb = (statSync(artifact).size / 1048576).toFixed(1);
  console.log('');
  console.log(`✅ 安装包 v${version}：${artifact}（${mb} MB）`);
  if (!noBump) console.log(`   版本 ${before} -> ${version}（package.json 已更新）`);
} else {
  console.error(`[installer] 没找到安装包：${artifact}`);
  process.exit(1);
}
