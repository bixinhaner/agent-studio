const { BrowserWindow, Menu, clipboard, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createWindowGuard } = require('./window-guard.cjs');
const { navigationTarget, popupTarget, isPermissionAllowed } = require('./portal-policy.cjs');
const PARTITION = 'persist:portal';
const SERVER_PATHS = /^\/(api|public-api|openai|downloads|healthz|internal)(\/|$)/;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm', '.mp4': 'video/mp4' };

/**
 * Trial builds show the interface packed in the app while all data still comes from the server.
 * Only page files of the portal are answered here. A session-wide protocol handler would re-send every
 * request, including DingTalk's, without its original headers, and DingTalk then refuses to show a QR code.
 */
async function serveLocalInterface(contents, portalOrigin, uiDir) {
  const { debugger: devtools } = contents;
  devtools.attach('1.3');
  const send = (method, params) => devtools.sendCommand(method, params).catch(() => {});
  devtools.on('message', async (_event, method, { requestId, request }) => {
    if (method !== 'Fetch.requestPaused') return;
    try {
      const url = new URL(request.url);
      if (request.method !== 'GET' || SERVER_PATHS.test(url.pathname)) return void send('Fetch.continueRequest', { requestId });
      const wanted = path.normalize(path.join(uiDir, decodeURIComponent(url.pathname)));
      const found = wanted.startsWith(uiDir + path.sep) && fs.existsSync(wanted) && fs.statSync(wanted).isFile();
      if (!found && path.extname(url.pathname)) return void send('Fetch.continueRequest', { requestId });
      const file = found ? wanted : path.join(uiDir, 'index.html');
      const body = await fs.promises.readFile(file);
      void send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: TYPES[path.extname(file)] || 'application/octet-stream' }, { name: 'Cache-Control', value: 'no-store' }], body: body.toString('base64') });
    } catch { void send('Fetch.continueRequest', { requestId }); }
  });
  await send('Fetch.enable', { patterns: [{ urlPattern: `${portalOrigin}/*` }] });
}

function createPortalWindow({ size, portalUrl, uiDir, icon, title, log, onFailed }) {
  const portalOrigin = new URL(portalUrl).origin;
  const portalSession = session.fromPartition(PARTITION);
  portalSession.setPermissionRequestHandler((_page, permission, done, details) => done(isPermissionAllowed(permission, details.requestingUrl, portalOrigin)));
  portalSession.setPermissionCheckHandler((_page, permission, requestingOrigin) => isPermissionAllowed(permission, requestingOrigin, portalOrigin));

  const secure = { session: portalSession, contextIsolation: true, sandbox: true, nodeIntegration: false };
  const window = new BrowserWindow({
    width: size?.width || 1280, height: size?.height || 840, minWidth: 720, minHeight: 560, show: false, title, icon, autoHideMenuBar: true, backgroundColor: '#f6f6f7',
    webPreferences: { ...secure, preload: path.join(__dirname, 'portal-preload.cjs'), additionalArguments: [`--portal-origin=${portalOrigin}`] }
  });
  const ready = uiDir ? serveLocalInterface(window.webContents, portalOrigin, path.resolve(uiDir)) : Promise.resolve();
  const openExternal = url => void shell.openExternal(url).catch(() => {});
  const page = window.webContents;
  page.on('page-title-updated', event => event.preventDefault());
  for (const name of ['will-navigate', 'will-redirect']) page.on(name, event => {
    if (!event.isMainFrame) return;
    const target = navigationTarget(event.url, portalOrigin);
    if (target === 'inside') return;
    event.preventDefault();
    if (target === 'external') openExternal(event.url);
  });
  /** Electron has no right-click menu of its own. */
  function editMenu(contents) {
    contents.on('context-menu', (_event, { editFlags, isEditable, selectionText, linkURL }) => {
      const items = [
        ...(isEditable ? [{ label: '剪切', role: 'cut', enabled: editFlags.canCut }] : []),
        ...(isEditable || selectionText.trim() ? [{ label: '复制', role: 'copy', enabled: editFlags.canCopy }] : []),
        ...(isEditable ? [{ label: '粘贴', role: 'paste', enabled: editFlags.canPaste }, { label: '全选', role: 'selectAll' }] : []),
        ...(/^https?:/.test(linkURL) ? [{ label: '复制链接', click: () => clipboard.writeText(linkURL) }] : [])
      ];
      if (items.length) Menu.buildFromTemplate(items).popup();
    });
  }
  function guardPopups(contents) {
    editMenu(contents);
    contents.setWindowOpenHandler(({ url }) => {
      const target = popupTarget(url, portalOrigin);
      if (target === 'external') openExternal(url);
      // Separate pages get the signed-in session but never the native actions.
      return target === 'inside' ? { action: 'allow', overrideBrowserWindowOptions: { width: 1000, height: 760, icon, autoHideMenuBar: true, webPreferences: { ...secure, preload: undefined, additionalArguments: [] } } } : { action: 'deny' };
    });
    contents.on('did-create-window', child => {
      guardPopups(child.webContents);
      child.webContents.on('will-navigate', event => {
        const target = popupTarget(event.url, portalOrigin);
        if (target === 'inside') return;
        event.preventDefault();
        if (target === 'external') openExternal(event.url);
      });
    });
  }
  guardPopups(page);

  // Without a network the portal cannot load; a local page explains it and retries by itself.
  let offline = false; let retry = null;
  const load = () => ready.then(() => window.loadURL(portalUrl));
  page.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    if (!isMainFrame || code === -3 || window.isDestroyed()) return;
    log(`portal load failed (${code} ${description})`);
    offline = true;
    void window.loadFile(path.join(__dirname, '../renderer/offline.html')).catch(() => {});
    clearTimeout(retry); retry = setTimeout(() => { if (!window.isDestroyed()) void load().catch(() => {}); }, 8000);
  });
  page.on('did-navigate', (_event, url) => { if (!url.startsWith('file:')) offline = false; });
  window.on('closed', () => clearTimeout(retry));
  const guard = createWindowGuard({ window, load: () => offline ? Promise.resolve() : load(), log, onFailed, watchLoad: false, hasContent: 'Boolean(document.body?.childElementCount && document.body.innerText.trim() || document.querySelector("#root *"))' });
  return { window, guard, portalOrigin, load };
}
module.exports = { createPortalWindow };
