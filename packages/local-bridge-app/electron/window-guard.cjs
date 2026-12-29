/**
 * Keeps the window from staying blank. The page runs in its own process: when that process
 * dies, hangs or never draws, the window frame stays up with nothing in it while the
 * connection keeps working. This reloads the page, and tells the user if that keeps failing.
 */
const HAS_CONTENT = 'Boolean(document.querySelector("#app")?.childElementCount)';

function createWindowGuard({ window, load, log = () => {}, onFailed = () => {}, hasContent = HAS_CONTENT, watchLoad = true, maxReloads = 3, periodMs = 60000, retryMs = 500, checkMs = 5000, hangMs = 10000 }) {
  const page = window.webContents;
  let reloads = []; let pending = null; let hangTimer = null; let checking = false; let failed = false;

  function recover(reason) {
    if (window.isDestroyed() || pending || failed) return;
    const now = Date.now();
    reloads = reloads.filter(at => now - at < periodMs);
    log(`blank window: ${reason}; reloads in the last minute: ${reloads.length}`);
    if (reloads.length >= maxReloads) { failed = true; onFailed(reason); return; }
    reloads.push(now);
    pending = setTimeout(async () => {
      pending = null;
      if (window.isDestroyed()) return;
      try { await load(); log('page reloaded'); } catch (error) { recover(`reload failed (${error?.code || error?.message || error})`); }
    }, retryMs * reloads.length);
  }

  page.on('render-process-gone', (_event, details) => { clearTimeout(hangTimer); hangTimer = null; recover(`page process gone (${details.reason}, ${details.exitCode})`); });
  if (watchLoad) page.on('did-fail-load', (_event, code, description, _url, isMainFrame) => { if (isMainFrame && code !== -3) recover(`load failed (${code} ${description})`); });
  page.on('preload-error', (_event, _path, error) => log(`preload error: ${error?.message || error}`));
  window.on('unresponsive', () => {
    if (hangTimer) return;
    // Ending the hung process raises render-process-gone, which reloads the page.
    hangTimer = setTimeout(() => { hangTimer = null; if (!window.isDestroyed()) { log('page not responding'); page.forcefullyCrashRenderer(); } }, hangMs);
  });
  window.on('responsive', () => { clearTimeout(hangTimer); hangTimer = null; });

  /** Checks that something is drawn; called whenever the user opens the window. */
  async function verify() {
    if (checking || pending || window.isDestroyed()) return;
    // Opening the window again is a fresh attempt, also after earlier reloads gave up.
    if (failed) { failed = false; reloads = []; }
    if (page.isCrashed()) return recover('page process gone');
    if (page.isLoading()) return;
    checking = true;
    let timer;
    try {
      const drawn = await Promise.race([page.executeJavaScript(hasContent), new Promise(resolve => { timer = setTimeout(() => resolve(null), checkMs); })]);
      if (!drawn) recover(drawn === null ? 'page did not answer' : 'page is empty');
    } catch (error) { recover(`page check failed (${error?.message || error})`); }
    finally { clearTimeout(timer); checking = false; }
  }
  window.on('show', () => void verify());
  return { verify };
}
module.exports = { createWindowGuard };
