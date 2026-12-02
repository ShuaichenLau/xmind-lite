// Copies jszip's UMD bundle into vendor/ so the app can run without a bundler.
import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const src = join(root, 'node_modules', 'jszip', 'dist', 'jszip.min.js');
const destDir = join(root, 'vendor');
const dest = join(destDir, 'jszip.min.js');

if (!existsSync(src)) {
  console.warn('[vendor] jszip not installed, skipping.');
  process.exit(0);
}
mkdirSync(destDir, { recursive: true });
copyFileSync(src, dest);
console.log('[vendor] copied jszip.min.js ->', dest);
