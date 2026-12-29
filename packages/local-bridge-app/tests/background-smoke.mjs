// The app window appears only when the user opens the app: not after the silent update from the published
// 0.3 client, and not when the website asks for a folder. Usage: node tests/background-smoke.mjs <executable>
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const [executable, ...extra] = process.argv.slice(2);
const profile = await mkdtemp(path.join(tmpdir(), 'bridge-background-'));
const port = 9334;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// Stands in for the server, so no real account is needed.
const calls = [];
const relay = createServer((request, response) => {
  calls.push(request.url); response.setHeader('content-type', 'application/json');
  const send = () => response.end(JSON.stringify(request.url.endsWith('/pair') ? { token: 'test', device_id: 'd1', connection_id: 'c1', return_url: null } : { command: null, commands: [] }));
  setTimeout(send, request.url.endsWith('/pair') ? 0 : 1000);
}).listen(0, '127.0.0.1');
await new Promise(resolve => relay.once('listening', resolve));
const env = { ...process.env, AGENT_STUDIO_RELAY_URL: `http://127.0.0.1:${relay.address().port}` };
const launch = (...args) => spawn(executable, [...extra, `--user-data-dir=${profile}`, ...args], { stdio: 'ignore', env });
// What 0.3 leaves behind: a saved connection without a version, and the updater's trace.
await writeFile(path.join(profile, 'bridge.json'), JSON.stringify({ relayUrl: env.AGENT_STUDIO_RELAY_URL, token: 'test', deviceId: 'd1', deviceName: 'KEEP-ME', roots: [{ id: 'r1', path: profile, label: 'work' }], autoStartSet: true }));
if (process.platform === 'darwin') { await mkdir(path.join(profile, 'updates')); await writeFile(path.join(profile, 'updates', 'install-update.sh'), '#!/bin/sh\n'); }
if (process.platform === 'linux') { env.APPIMAGE = path.join(profile, 'app.AppImage'); await writeFile(env.APPIMAGE, ''); }
const windows = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(item => item.type === 'page');
const portalOpen = async () => (await windows()).some(item => item.url.startsWith('https://bailey.baicells.com/'));
async function until(label, check, seconds = 30) {
  let last; for (let i = 0; i < seconds * 2; i++) { try { const value = await check(); if (value) { console.log('ok:', label, value); return; } } catch (error) { last = error; } await wait(500); }
  throw new Error(`${label} failed: ${last?.message || 'did not happen'}`);
}
async function staysClosed(label, seconds) {
  for (let i = 0; i < seconds * 2; i++) { if (await portalOpen()) throw new Error(`${label}: the app window opened by itself`); await wait(500); }
  console.log('ok:', label, 'no app window');
}
const foreground = () => execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $b=New-Object Text.StringBuilder 200; [void][W.U]::GetWindowText([W.U]::GetForegroundWindow(),$b,200); $b.ToString()`], { encoding: 'utf8' }).trim();
const child = launch(`--remote-debugging-port=${port}`, ...(process.platform === 'win32' ? ['--updated'] : []));
try {
  await until('connects in the background after the update', () => calls.length);
  await staysClosed('after the update', 8);
  const saved = JSON.parse(await readFile(path.join(profile, 'bridge.json'), 'utf8'));
  if (saved.deviceName !== 'KEEP-ME' || saved.roots.length !== 1 || !(saved.token || saved.encryptedToken)) throw new Error('the saved connection was lost');
  console.log('ok: connection kept', saved.version);
  launch('agent-studio://connect');
  await staysClosed('website reconnects', 4);
  launch('agent-studio://connect?code=ABCDEF1234');
  await until('website asks for a folder', () => calls.some(url => url.endsWith('/pair')));
  if (process.platform === 'win32') await until('folder dialog is in front', () => { const title = foreground(); console.log('front window:', title); return title.includes('选择要让') && title; }, 10);
  await staysClosed('while choosing a folder', 4);
  // Opening the app again, as from the desktop icon.
  launch();
  await until('app opens when the user opens it', portalOpen, 40);
} catch (error) { console.error(error.message, calls.slice(0, 10)); process.exitCode = 1; }
finally { child.kill(); await wait(1500); process.exit(); }
