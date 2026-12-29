/** Trial build: installs beside the released client. BAILEY_UI_DIR is a built agent-ui (same-origin API). */
const { protocols, ...base } = require('./package.json').build;
if (!process.env.BAILEY_UI_DIR) throw new Error('Set BAILEY_UI_DIR to a built agent-ui directory');
module.exports = {
  ...base,
  appId: 'com.baicells.bailey.beta',
  productName: 'Bailey Beta',
  executableName: 'Bailey Beta',
  extraMetadata: { version: '0.4.0', name: 'bailey-beta', productName: 'Bailey Beta', trial: true, desktopName: 'bailey-beta.desktop' },
  directories: { output: 'dist/trial' },
  extraResources: [...base.extraResources, { from: process.env.BAILEY_UI_DIR, to: 'portal-ui' }],
  mac: { ...base.mac, artifactName: 'Bailey-Beta-mac-${arch}.${ext}' },
  win: { ...base.win, artifactName: 'Bailey-Beta-Windows-${arch}.${ext}' },
  linux: { ...base.linux, artifactName: 'Bailey-Beta-Linux-${arch}.${ext}' }
};
