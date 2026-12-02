// Builds a portable Windows app folder: dist/XMind Lite/XMind Lite.exe
// No packager / installer download needed — reuses the locally installed Electron.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST = join(ROOT, 'dist', 'XMind Lite');
const EXE = join(DIST, 'XMind Lite.exe');
const ELECTRON_DIST = join(ROOT, 'node_modules', 'electron', 'dist');

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

if (!existsSync(ELECTRON_DIST)) {
  console.error('没有找到 Electron 运行时，请先执行：ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js');
  process.exit(1);
}

console.log('[build] 复制 Electron 运行时…');
mkdirSync(DIST, { recursive: true });
cpSync(ELECTRON_DIST, DIST, { recursive: true, force: true });

// electron.exe -> XMind Lite.exe （重复构建时先清掉旧的目标，避免两份 172MB 的可执行文件）
if (existsSync(join(DIST, 'electron.exe'))) {
  if (existsSync(EXE)) unlinkSync(EXE);
  renameSync(join(DIST, 'electron.exe'), EXE);
}

console.log('[build] 写入应用文件…');
const APP = join(DIST, 'resources', 'app');
mkdirSync(APP, { recursive: true });
for (const dir of ['src', 'vendor', 'assets', 'electron']) {
  cpSync(join(ROOT, dir), join(APP, dir), { recursive: true, force: true });
}
cpSync(join(ROOT, 'index.html'), join(APP, 'index.html'), { force: true });
cpSync(join(ROOT, 'README.md'), join(APP, 'README.md'), { force: true });
writeFileSync(
  join(APP, 'package.json'),
  JSON.stringify(
    {
      name: 'xmind-lite',
      productName: 'XMind Lite',
      version: pkg.version,
      description: '轻量思维导图编辑器，可直接打开 .xmind 文件',
      main: 'electron/main.cjs',
      type: 'commonjs',
      author: 'XMind Lite',
    },
    null,
    2,
  ),
);

// 图标 + 版本信息（纯 JS 改写 PE 资源）
console.log('[build] 写入图标与版本信息…');
try {
  const exe = NtExecutable.from(readFileSync(EXE), { ignoreCert: true });
  const res = NtExecutableResource.from(exe);
  const iconFile = Data.IconFile.from(readFileSync(join(ROOT, 'assets', 'icon.ico')));
  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    1,
    1033,
    iconFile.icons.map((i) => i.data),
  );
  const versionList = Resource.VersionInfo.fromEntries(res.entries);
  const vi = versionList[0] || Resource.VersionInfo.createEmpty();
  const [maj, min, pat] = String(pkg.version).split('.').map((n) => Number(n) || 0);
  vi.setFileVersion(maj, min, pat, 0);
  vi.setProductVersion(maj, min, pat, 0);
  vi.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      ProductName: 'XMind Lite',
      FileDescription: 'XMind Lite · 思维导图',
      CompanyName: 'XMind Lite',
      LegalCopyright: '© 2026 XMind Lite',
      OriginalFilename: 'XMind Lite.exe',
      InternalName: 'XMindLite',
      FileVersion: pkg.version,
      ProductVersion: pkg.version,
    },
  );
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  const out = Buffer.from(exe.generate());
  // 覆盖前先删掉旧文件，避免占用/权限问题
  unlinkSync(EXE);
  writeFileSync(EXE, out);
  console.log('[build] 图标已写入');
} catch (err) {
  console.warn('[build] 图标写入失败（应用仍可运行）：' + err.message);
}

console.log('\n✅ 完成：' + EXE);
console.log('   双击即可运行（整个 “XMind Lite” 文件夹可拷贝到任意位置，无需安装）。');
