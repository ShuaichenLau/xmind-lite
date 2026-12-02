// JSZip loader that works both in the browser (UMD global) and in Node (for tests).
let cached = null;

export async function getZipLib() {
  if (cached) return cached;
  if (typeof globalThis !== 'undefined' && globalThis.JSZip) {
    cached = globalThis.JSZip;
    return cached;
  }
  const mod = await import('jszip');
  cached = mod.default || mod;
  return cached;
}

export async function openZip(data) {
  const JSZip = await getZipLib();
  return JSZip.loadAsync(data);
}

export async function createZip() {
  const JSZip = await getZipLib();
  return new JSZip();
}
