// Starts a packaged build with an empty profile, checks that the portal draws in a large window with the
// native actions, ends the page process, checks that it comes back, and opens the connection page. Usage: node tests/packaged-smoke.mjs <executable>
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const executable = process.argv[2];
const profile = await mkdtemp(path.join(tmpdir(), 'bridge-smoke-'));
const port = 9333;
const child = spawn(executable, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, ...process.argv.slice(3)], { stdio: 'inherit' });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const PORTAL = item => item.url.startsWith('https://bailey.baicells.com/');
const CONNECTION_PAGE = item => item.url.includes('index.html');
let target = PORTAL;
async function connect() {
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = pages.find(item => item.type === 'page' && target(item));
  if (!page) throw new Error('no page yet');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('no debugger')); });
  return socket;
}
async function call(method, params = {}) {
  const socket = await connect();
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no answer')), 3000);
      socket.onmessage = event => { const data = JSON.parse(event.data); if (data.id === 1) { clearTimeout(timer); resolve(data.result); } };
      socket.send(JSON.stringify({ id: 1, method, params }));
    });
  } finally { socket.close(); }
}
const evaluate = async expression => (await call('Runtime.evaluate', { expression, returnByValue: true })).result.value;
async function until(label, check, seconds = 40) {
  let last; for (let i = 0; i < seconds * 2; i++) { try { const value = await check(); if (value) { console.log('ok:', label, value); return value; } } catch (error) { last = error; } await wait(500); }
  throw new Error(`${label} failed: ${last?.message || 'empty window'}`);
}
try {
  const drawn = 'document.querySelector("#root input, #root button") && document.body.innerText.trim().slice(0, 60)';
  await until('portal draws', () => evaluate(drawn), 60);
  await until('native actions are available', () => evaluate('typeof window.baileyDesktop?.connect === "function"'));
  await until('window opens large', () => evaluate('innerWidth >= screen.availWidth * 0.9 && `${innerWidth}x${innerHeight}`'));
  await evaluate('window.smokeMarker = true');
  await call('Page.crash').catch(() => {});
  await until('window recovers', () => evaluate(`!window.smokeMarker && ${drawn}`), 60);
  // The page may still be busy right after reloading, so ask again instead of failing on one slow answer.
  await until('connection page opens', () => evaluate('window.baileyDesktop.openConnectionSettings(), true'));
  target = CONNECTION_PAGE;
  await until('connection page draws', () => evaluate('document.querySelector("#app h1")?.textContent'));
  console.log(await readFile(path.join(profile, 'window.log'), 'utf8'));
} catch (error) { console.error(error.message); console.error(await readFile(path.join(profile, 'window.log'), 'utf8').catch(() => 'no window.log')); process.exitCode = 1; }
finally { child.kill(); await wait(1500); process.exit(); }
