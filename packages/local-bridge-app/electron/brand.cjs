const { nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
/** The app takes its name and icon from the brand of the portal it opens, as the portal itself does. */
const BUNDLED = { key: 'bailey', name: 'Bailey' };
const MAX_ICON_BYTES = 2 * 1024 * 1024;

function readBranding(body) {
  const key = String(body?.brand?.key || '').trim();
  const name = String(body?.branding?.platformName || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 40);
  return key && name ? { key, name, iconUrl: String(body.branding.iconUrl || '') } : null;
}
async function fetchBranding(origin, fetchImpl = fetch) {
  const response = await fetchImpl(`${origin}/public-api/branding`, { signal: AbortSignal.timeout(15000) });
  return response.ok ? readBranding(await response.json()) : null;
}
/** Brand marks are often taller than wide; system icons must be square. */
function squareIcon(buffer) {
  const image = nativeImage.createFromBuffer(buffer);
  const { width, height } = image.getSize();
  if (!width || !height || width === height) return image;
  const side = Math.max(width, height); const source = image.toBitmap({ scaleFactor: 1 }); const target = Buffer.alloc(side * side * 4);
  const left = Math.floor((side - width) / 2); const top = Math.floor((side - height) / 2);
  for (let y = 0; y < height; y++) source.copy(target, ((y + top) * side + left) * 4, y * width * 4, (y + 1) * width * 4);
  return nativeImage.createFromBitmap(target, { width: side, height: side });
}
/** Starts from the last known brand, so the window never opens under another name; refreshes in the background. */
function createBrand({ origin, dir, bundledIcon, onChange }) {
  const infoFile = path.join(dir, 'brand.json'); const iconFile = path.join(dir, 'brand-icon.png');
  const bundled = () => ({ ...BUNDLED, icon: nativeImage.createFromPath(bundledIcon), bundled: true });
  let current = bundled();
  try {
    const saved = JSON.parse(fs.readFileSync(infoFile, 'utf8'));
    if (saved.origin === origin && saved.key !== BUNDLED.key) current = { key: saved.key, name: saved.name, icon: squareIcon(fs.readFileSync(iconFile)), bundled: false };
  } catch { /* nothing saved yet */ }
  async function refresh() {
    const next = await fetchBranding(origin).catch(() => null);
    if (!next) return;
    if (next.key === BUNDLED.key) { current = { ...bundled(), name: next.name }; fs.rmSync(infoFile, { force: true }); onChange(); return; }
    const url = new URL(next.iconUrl, origin);
    if (url.origin !== origin) return;
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) }).catch(() => null);
    if (!response?.ok) return;
    const bytes = Buffer.from(await response.arrayBuffer());
    const icon = bytes.length <= MAX_ICON_BYTES ? squareIcon(bytes) : null;
    if (!icon || icon.isEmpty()) return;
    fs.writeFileSync(iconFile, bytes); fs.writeFileSync(infoFile, JSON.stringify({ origin, key: next.key, name: next.name }));
    current = { key: next.key, name: next.name, icon, bundled: false }; onChange();
  }
  return { get current() { return current; }, refresh };
}
module.exports = { createBrand, fetchBranding, readBranding };
