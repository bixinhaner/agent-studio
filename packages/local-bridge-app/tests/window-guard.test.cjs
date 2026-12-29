const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createWindowGuard } = require('../electron/window-guard.cjs');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function setup({ drawn = true, load, crashed = false, ...options } = {}) {
  const page = Object.assign(new EventEmitter(), { crashed, isCrashed: () => page.crashed, isLoading: () => false, executeJavaScript: async () => (typeof drawn === 'function' ? drawn() : drawn), forcefullyCrashRenderer: () => page.emit('render-process-gone', {}, { reason: 'killed', exitCode: 9 }) });
  const window = Object.assign(new EventEmitter(), { webContents: page, isDestroyed: () => false });
  const calls = { loads: 0, failed: 0, log: [] };
  const guard = createWindowGuard({ window, load: async () => { calls.loads++; page.crashed = false; await load?.(); }, log: line => calls.log.push(line), onFailed: () => { calls.failed++; }, retryMs: 1, checkMs: 20, hangMs: 5, ...options });
  return { page, window, calls, guard };
}

test('reloads the page after its process dies and records why', async () => {
  const { page, calls } = setup();
  page.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 5 });
  await wait(20);
  assert.equal(calls.loads, 1);
  assert.match(calls.log[0], /crashed, 5/);
});
test('opening the window reloads an empty, silent or crashed page and leaves a healthy one alone', async () => {
  for (const [options, loads] of [[{ drawn: false }, 1], [{ drawn: () => new Promise(() => {}) }, 1], [{ crashed: true }, 1], [{}, 0]]) {
    const { window, calls } = setup(options);
    window.emit('show'); await wait(50);
    assert.equal(calls.loads, loads);
  }
});
test('stops after three reloads, tells the user once, and tries again when reopened', async () => {
  const { page, calls, guard } = setup();
  for (let i = 0; i < 6; i++) { page.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 5 }); await wait(15); }
  assert.deepEqual([calls.loads, calls.failed], [3, 1]);
  page.crashed = true; await guard.verify(); await wait(20);
  assert.equal(calls.loads, 4);
});
test('a failing reload is retried, then reported', async () => {
  const { page, calls } = setup({ load: async () => { throw new Error('ERR_FAILED'); } });
  page.emit('render-process-gone', {}, { reason: 'oom', exitCode: 1 }); await wait(60);
  assert.deepEqual([calls.loads, calls.failed], [3, 1]);
});
test('restarts a page that stays hung but not one that answers again', async () => {
  const hung = setup(); hung.window.emit('unresponsive'); await wait(30);
  assert.equal(hung.calls.loads, 1);
  const busy = setup(); busy.window.emit('unresponsive'); busy.window.emit('responsive'); await wait(30);
  assert.equal(busy.calls.loads, 0);
});
