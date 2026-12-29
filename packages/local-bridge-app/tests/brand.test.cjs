const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readBranding, fetchBranding } = require('../electron/brand.cjs');

test('reads the name and icon of the portal brand, and ignores incomplete answers', async () => {
  const body = { brand: { key: 'ranley' }, branding: { platformName: ' Ranley\n', iconUrl: '/public-api/branding/assets/a.png' } };
  assert.deepEqual(readBranding(body), { key: 'ranley', name: 'Ranley', iconUrl: '/public-api/branding/assets/a.png' });
  assert.equal(readBranding({ brand: { key: 'x' }, branding: {} }), null);
  assert.equal(readBranding(null), null);
  assert.equal(await fetchBranding('https://portal.test', async () => ({ ok: false })), null);
});
test('the connection page carries no fixed brand name', () => {
  const source = fs.readFileSync(path.join(__dirname, '../renderer/app.js'), 'utf8').replace(/const branded = .*/, '');
  assert.doesNotMatch(source, /Bailey/);
});
