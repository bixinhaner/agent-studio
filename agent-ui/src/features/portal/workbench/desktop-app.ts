import { useCallback, useEffect, useRef, useState } from 'react';
import { localBridgeApi, type LocalBridgeDevice } from '../api';
import { pendingServerThreads } from '../pending-server-threads';
import type { LocalSelection } from './LocalWorkspace';

export type DesktopState = { version: string; platform: string; paired: boolean; deviceId: string; account: string; autoConnect: boolean; paused: boolean; authInvalid: boolean; connected: boolean };
export type DesktopFolder = { id: string; path: string; label: string };
/** Native actions the desktop app offers to this page; absent in a browser. */
export type DesktopApp = {
  getState(): Promise<DesktopState>;
  connect(code: string, account: string): Promise<DesktopState>;
  rememberAccount(account: string): Promise<void>;
  chooseFolder(): Promise<DesktopFolder | null>;
  resume(): Promise<DesktopState>;
  forget(): Promise<DesktopState>;
  openConnectionSettings(): Promise<void>;
};
export const desktopApp = (): DesktopApp | null => (window as unknown as { baileyDesktop?: DesktopApp }).baileyDesktop ?? null;

/** connecting: this computer is being connected · off: the user disconnected it · failed: could not connect */
export type DesktopPhase = 'browser' | 'connecting' | 'ready' | 'off' | 'failed';
const folderKey = (account: string) => `bailey.desktop.last-folder:${account}`;
function readLastFolder(account: string) { try { return window.localStorage.getItem(folderKey(account)); } catch { return null; } }
function writeLastFolder(account: string, rootId: string) { try { window.localStorage.setItem(folderKey(account), rootId); } catch { /* the default is only a convenience */ } }
const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));

export function folderSelection(device: { id: string; name: string }, root: { id: string; path: string; label?: string | null }, status: LocalSelection['status']): LocalSelection {
  return { id: `selection-${root.id}`, root_id: root.id, path: root.path, label: root.label || root.path.split(/[\\/]/).pop() || root.path, device_id: device.id, device_name: device.name, status };
}

type Options = {
  threadId: string; enabled: boolean; account: string; devices: LocalBridgeDevice[]; selection: LocalSelection | null;
  refresh(): Promise<LocalBridgeDevice[]>; select(root: LocalSelection | null): Promise<void>;
};
export function useDesktopApp({ threadId, enabled, account, devices, selection, refresh, select }: Options) {
  const app = desktopApp();
  const active = !!app && enabled && !!account;
  const [phase, setPhase] = useState<DesktopPhase>(app ? 'connecting' : 'browser');
  const [deviceId, setDeviceId] = useState('');
  // Picking the cloud applies to the task being written, not to every later one.
  const [cloudChosen, setCloudChosen] = useState(false);
  const accountRef = useRef(account); accountRef.current = account;
  const newTask = !threadId || pendingServerThreads.has(threadId);
  useEffect(() => { if (!threadId) setCloudChosen(false); }, [threadId]);

  const connect = useCallback(async (requested: boolean): Promise<LocalBridgeDevice | null> => {
    if (!app || !account) return null;
    setPhase('connecting');
    try {
      let state = await app.getState();
      let list = await refresh();
      let mine = list.find(device => device.id === state.deviceId);
      if (!state.paired || state.authInvalid || !mine) {
        // Disconnected in the app, or removed from another browser: stays off until asked for.
        const removed = state.account === account && !!state.deviceId && !mine;
        if (!requested && (!state.autoConnect || removed)) { setPhase('off'); return null; }
        const pairing = await localBridgeApi<{ id: string; code: string }>('/api/local-bridge/connections', { method: 'POST', json: {} });
        try { state = await app.connect(pairing.code, account); }
        finally { void localBridgeApi(`/api/local-bridge/connections/${pairing.id}`, { method: 'DELETE' }).catch(() => {}); }
        list = await refresh();
      } else if (requested && (state.paused || !state.connected)) state = await app.resume();
      for (let i = 0; i < 12 && !state.connected && !state.paused; i++) { await wait(400); state = await app.getState(); }
      if (accountRef.current !== account) return null;
      list = await refresh();
      mine = list.find(device => device.id === state.deviceId);
      if (!mine) throw new Error('This computer is not connected');
      if (state.account !== account) await app.rememberAccount(account);
      setDeviceId(mine.id); setPhase('ready');
      return mine;
    } catch {
      if (accountRef.current === account) setPhase('failed');
      return null;
    }
  }, [app, account, refresh]);
  useEffect(() => { if (active) void connect(false); }, [active, connect]);

  const mine = devices.find(device => device.id === deviceId);
  const remembered = active ? readLastFolder(account) : null;
  // With several folders and none remembered, guessing could start work in the wrong place.
  const defaultRoot = mine?.roots.find(root => root.id === remembered) ?? (mine?.roots.length === 1 ? mine.roots[0] : undefined);
  const wantsDefault = active && newTask && !selection && !cloudChosen;
  useEffect(() => {
    if (wantsDefault && phase === 'ready' && mine && defaultRoot) void select(folderSelection(mine, defaultRoot, mine.status)).catch(() => {});
  }, [wantsDefault, phase, mine, defaultRoot, select]);

  /** Records what the user picked in the folder menu. */
  const noteChoice = useCallback((root: LocalSelection | null) => {
    if (!active) return;
    setCloudChosen(!root);
    if (root && root.device_id === deviceId) writeLastFolder(account, root.root_id);
  }, [active, account, deviceId]);
  /** Opens the system folder picker and uses the chosen folder; connects first when needed. */
  const chooseFolder = useCallback(async () => {
    if (!app) return;
    const device = phase === 'ready' && mine ? mine : await connect(true);
    if (!device) return;
    const root = await app.chooseFolder();
    if (!root) return;
    await refresh();
    await select(folderSelection(device, root, 'online'));
    setCloudChosen(false); writeLastFolder(account, root.id);
  }, [app, phase, mine, connect, refresh, select, account]);
  const forget = useCallback(async () => { if (app) { await app.forget(); setDeviceId(''); setPhase('off'); } }, [app]);

  return {
    active, phase, deviceId, chooseFolder, noteChoice, forget,
    reconnect: useCallback(async () => { await connect(true); }, [connect]),
    openSettings: () => void app?.openConnectionSettings(),
    /** Sending waits for the default folder, so a new task never lands in the cloud by accident. */
    preparing: wantsDefault && (phase === 'connecting' || (phase === 'ready' && !!defaultRoot)),
    /** Nothing can be chosen automatically: ask for a folder once, in the composer. */
    needsFolder: wantsDefault && phase !== 'connecting' && !(phase === 'ready' && defaultRoot)
  };
}
