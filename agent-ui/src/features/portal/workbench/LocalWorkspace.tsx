import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, Button, Drawer, Modal, Popover } from 'antd';
import { Check, ChevronDown, Cloud, Computer, Download, Ellipsis, Folder, FolderPlus, LoaderCircle, Monitor, Terminal, Trash2, X } from 'lucide-react';
import { fetchLocalBridgeDevices, localBridgeApi, revokeLocalBridgeDevice, type LocalBridgeDevice } from '../api';
import { usePortalI18n } from '../i18n';
import { pendingServerThreads } from '../pending-server-threads';
import { useDesktopApp } from './desktop-app';
import { LocalConnectGuide } from './LocalConnectGuide';
import './local-workspace.css';
export type LocalSelection = { id: string; thread_id?: string; root_id: string; path: string; label: string; device_id: string; device_name: string; status: 'online' | 'offline'; update_required?: boolean };
const DOWNLOAD_PREFIX = '/downloads/local-bridge/Agent-Studio-Local-Bridge-latest-';
/** Without --code, connect.sh installs the newest command-line package and reuses the saved connection. */
export const CLI_UPDATE_COMMAND = 'curl -fsSL https://bailey.baicells.com/downloads/local-bridge/connect.sh | bash';
type MacArch = 'arm64' | 'x64';
let reportedMacArch: MacArch | null = null;
// Chromium reports the real CPU; other browsers fall back to the GPU name (Intel/AMD GPUs mean an Intel Mac).
if (typeof navigator !== 'undefined') void (navigator as any).userAgentData?.getHighEntropyValues?.(['architecture'])
  .then((values: any) => { reportedMacArch = values?.architecture === 'arm' ? 'arm64' : values?.architecture === 'x86' ? 'x64' : null; }).catch(() => {});
export function guessMacArch(): MacArch {
  if (reportedMacArch) return reportedMacArch;
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    if (gl && info && /Intel|AMD|Radeon|NVIDIA/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)))) return 'x64';
  } catch {}
  return 'arm64';
}
/** The installer for the computer that needs it: its recorded platform, else the browser's OS. */
export function clientInstallerUrl(platform?: string | null, arch?: MacArch): string | null {
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const os = platform && platform !== 'linux-cli' ? platform : /Windows/i.test(agent) ? 'win32' : /Mac/i.test(agent) ? 'darwin' : /Linux/i.test(agent) ? 'linux' : '';
  if (os === 'win32') return `${DOWNLOAD_PREFIX}Windows-x64.exe`;
  if (os === 'darwin') return `${DOWNLOAD_PREFIX}mac-${arch ?? guessMacArch()}.dmg`;
  if (os === 'linux') return `${DOWNLOAD_PREFIX}Linux-x86_64.AppImage`;
  return null;
}
/** What the user was trying to hand over, so the guide can name it. */
export type ConnectTarget = { name: string; folder: boolean };
export function startDownload(href: string) { const link = document.createElement('a'); link.href = href; link.download = ''; document.body.appendChild(link); link.click(); link.remove(); }
type Connection = { id: string; code: string; launch_url: string; expires_at: string };
export function useLocalWorkspace(threadId: string, enabled: boolean, account = '') {
  const { t } = usePortalI18n();
  const translate = useRef(t); translate.current = t;
  const [selection, setSelection] = useState<LocalSelection | null>(null);
  const selectionRef = useRef(selection); selectionRef.current = selection;
  const [devices, setDevices] = useState<LocalBridgeDevice[]>([]);
  const [busy, setBusy] = useState(false);
  const [bindingLoadFailed, setBindingLoadFailed] = useState(false);
  const [loadRevision, setLoadRevision] = useState(0);
  const connectionAttempt = useRef(0);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(false);
  const [connectTarget, setConnectTarget] = useState<ConnectTarget | null>(null);
  const [connection, setConnection] = useState<Connection | null>(null);
  const connectionRef = useRef(connection); connectionRef.current = connection;
  const threadRef = useRef(threadId); threadRef.current = threadId;
  const generation = useRef(0);
  const selectionRevision = useRef(0);
  const removedDevices = useRef(new Set<string>());
  const removing = useRef(false);
  const [removingDeviceId, setRemovingDeviceId] = useState<string | null>(null);
  const [updateStep, setUpdateStep] = useState<'idle' | 'downloaded' | 'copied'>('idle');
  const [pairUpdateRequired, setPairUpdateRequired] = useState(false);
  const applyDevices = useCallback((next: LocalBridgeDevice[]) => {
    const visible = next.filter(device => !removedDevices.current.has(device.id));
    setDevices(visible);
    setSelection(old => { if (!old) return old; const device = visible.find(item => item.id === old.device_id); return { ...old, status: device?.status || 'offline', update_required: device ? !!device.update_required : old.update_required }; });
  }, []);
  const refresh = useCallback(async () => { const next = await fetchLocalBridgeDevices(); applyDevices(next); return next; }, [applyDevices]);
  const removeDevice = useCallback(async (deviceId: string) => {
    if (removing.current) return;
    removing.current = true;
    setRemovingDeviceId(deviceId); setError('');
    try {
      await revokeLocalBridgeDevice(deviceId);
      removedDevices.current.add(deviceId);
      setDevices(old => old.filter(device => device.id !== deviceId));
      // Preserve the current location as unavailable until the user explicitly chooses another workspace.
      setSelection(old => old?.device_id === deviceId ? { ...old, status: 'offline' } : old);
    } catch (error) { setError(translate.current('localWorkspace.removeFailed')); throw error; }
    finally { removing.current = false; setRemovingDeviceId(null); }
  }, []);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const update = async () => {
      try { const next = await fetchLocalBridgeDevices(); if (!alive) return; applyDevices(next); }
      catch { if (alive) setSelection(old => old ? { ...old, status: 'offline' } : old); }
    };
    void update(); const timer = selection?.device_id || dialog ? window.setInterval(() => void update(), 5000) : undefined;
    return () => { alive = false; window.clearInterval(timer); };
  }, [enabled, selection?.device_id, dialog, applyDevices]);
  useEffect(() => {
    const ticket = ++generation.current;
    const selectionVersion = selectionRevision.current;
    connectionAttempt.current++;
    setBindingLoadFailed(false);
    setDialog(false); setError(''); setConnection(null);
    if (connectionRef.current) void localBridgeApi(`/api/local-bridge/connections/${connectionRef.current.id}`, { method: 'DELETE' }).catch(() => {});
    if (!threadId || !enabled) { setSelection(null); setBusy(false); return; }
    // A new task keeps the location picked before it existed; its first send creates it with that binding.
    if (pendingServerThreads.has(threadId)) { pendingServerThreads.setLocalRootId(threadId, selectionRef.current?.root_id); setBusy(false); return; }
    setBusy(true);
    void localBridgeApi<{ binding: LocalSelection | null }>(`/api/local-bridge/threads/${threadId}/binding`).then(out => { if (generation.current === ticket && selectionVersion === selectionRevision.current) setSelection(out.binding); }).catch(e => { if (generation.current === ticket && selectionVersion === selectionRevision.current) { setError(translate.current("localWorkspace.bindingFailed")); setBindingLoadFailed(true); setSelection(null); } }).finally(() => { if (generation.current === ticket && selectionVersion === selectionRevision.current) setBusy(false); });
  }, [threadId, enabled, loadRevision]);
  const select = useCallback(async (root: LocalSelection | null) => {
    const target = threadRef.current; const ticket = generation.current;
    selectionRevision.current++;
    setBusy(true); setError('');
    try {
      const next = target && !pendingServerThreads.setLocalRootId(target, root?.root_id || undefined) ? (await localBridgeApi<{ binding: LocalSelection | null }>(`/api/local-bridge/threads/${target}/binding`, { method: 'PUT', json: { root_id: root?.root_id || null } })).binding : root;
      if (ticket === generation.current) { selectionRef.current = next; setSelection(next); }
    } catch (e) { if (ticket === generation.current) setError(translate.current("localWorkspace.selectFailed")); throw e; }
    finally { if (ticket === generation.current) setBusy(false); }
  }, []);
  useEffect(() => {
    const connectionId = new URL(window.location.href).searchParams.get('local_connection');
    if (!connectionId || !enabled) return;
    let alive = true;
    void localBridgeApi<{ status: string; thread_id?: string; selection: LocalSelection | null }>(`/api/local-bridge/connections/${encodeURIComponent(connectionId)}`).then(async out => {
      if (!alive || out.status !== 'completed' || !out.selection || (out.thread_id && out.thread_id !== threadRef.current)) return;
      await select(out.selection);
      if (alive) { const url = new URL(window.location.href); url.searchParams.delete('local_connection'); window.history.replaceState(window.history.state, '', url); }
    }).catch(e => { if (alive) setError(translate.current("localWorkspace.retrying")); });
    return () => { alive = false; };
  }, [threadId, enabled, select]);
  const close = useCallback(() => { connectionAttempt.current++; setDialog(false); const c = connectionRef.current; setConnection(null); if (c) void localBridgeApi(`/api/local-bridge/connections/${c.id}`, { method: 'DELETE' }).catch(() => {}); }, []);
  const desktop = useDesktopApp({ threadId, enabled, account, devices, selection, refresh, select });
  const { active: inDesktopApp, noteChoice, chooseFolder: chooseDesktopFolder, deviceId: desktopDeviceId, forget: forgetDesktop } = desktop;
  /** The user's own choice, as opposed to a restored or default one. */
  const choose = useCallback(async (root: LocalSelection | null) => { await select(root); noteChoice(root); }, [select, noteChoice]);
  const begin = useCallback((target?: ConnectTarget | null) => {
    // The desktop app opens the system folder picker directly: nothing to install or pair.
    if (inDesktopApp) { setError(''); void chooseDesktopFolder().catch(() => setError(translate.current('localWorkspace.selectFailed'))); return; }
    setConnectTarget(target ?? null); setError(''); setPairUpdateRequired(false); setDialog(true); }, [inDesktopApp, chooseDesktopFolder]);
  const removeConnection = useCallback(async (deviceId: string) => { await removeDevice(deviceId); if (deviceId && deviceId === desktopDeviceId) await forgetDesktop(); }, [removeDevice, desktopDeviceId, forgetDesktop]);
  const updateDevice = selection ? devices.find(device => device.id === selection.device_id) : undefined;
  const updateRequired = !!(updateDevice ? updateDevice.update_required : selection?.update_required);
  useEffect(() => { if (!updateRequired) setUpdateStep('idle'); }, [updateRequired]);
  /** One click: download the right installer, or copy the command-line update command. */
  const updateClient = useCallback(async (device: { platform?: string | null }, arch?: MacArch) => {
    if (device.platform === 'linux-cli') {
      try { await navigator.clipboard.writeText(CLI_UPDATE_COMMAND); setUpdateStep('copied'); } catch { setError(CLI_UPDATE_COMMAND); }
      return;
    }
    const url = clientInstallerUrl(device.platform, arch);
    if (!url) { begin(); return; }
    startDownload(url); setUpdateStep('downloaded');
  }, [begin]);
  const launch = useCallback(async (withCode = false) => {
    setBusy(true); setError(''); setPairUpdateRequired(false); const ticket = generation.current; const attempt = ++connectionAttempt.current;
    try {
      if (connectionRef.current) await localBridgeApi(`/api/local-bridge/connections/${connectionRef.current.id}`, { method: 'DELETE' });
      const next = await localBridgeApi<Connection>('/api/local-bridge/connections', { method: 'POST', json: { return_url: window.location.hostname === '127.0.0.1' ? undefined : window.location.href, thread_id: threadRef.current || undefined } });
      if (ticket !== generation.current || attempt !== connectionAttempt.current) { await localBridgeApi(`/api/local-bridge/connections/${next.id}`, { method: 'DELETE' }); return; }
      setConnection(next);
      if (!withCode) window.location.href = next.launch_url;
    } catch (e) { setError(translate.current("localWorkspace.launchFailed")); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => {
    if (!connection || !dialog) return;
    let alive = true, pending = false;
    const update = async () => {
      if (pending) return; pending = true;
      try {
        const out = await localBridgeApi<{ status: string; selection: LocalSelection | null }>(`/api/local-bridge/connections/${connection.id}`);
        if (!alive) return;
        if (out.status === 'completed' && out.selection) { alive = false; await select(out.selection); setConnection(null); setDialog(false); await refresh(); }
        else if (out.status === 'update_required') { setConnection(null); setPairUpdateRequired(true); setError(translate.current('localWorkspace.pairUpdateRequired')); }
        else if (out.status === 'expired' || out.status === 'cancelled') { setConnection(null); setError(out.status === 'expired' ? translate.current("localWorkspace.expired") : translate.current("localWorkspace.cancelled")); }
      } catch (e) { if (alive) setError(translate.current("localWorkspace.retrying")); }
      finally { pending = false; }
    };
    void update(); const timer = window.setInterval(() => void update(), 1200);
    return () => { alive = false; window.clearInterval(timer); };
  }, [connection, dialog, refresh, select]);
  return { bindingLoadFailed, reloadBinding: () => setLoadRevision(v => v + 1), selection, selectionRef, devices, busy: busy || removingDeviceId !== null, removingDeviceId, removeDevice: removeConnection, desktop, removedSelection: !!selection && removedDevices.current.has(selection.device_id), error, dialog, connectTarget, connection, select: choose, refresh, begin, launch, close, enabled, offline: selection?.status === 'offline', updateRequired, updatePlatform: updateDevice?.platform ?? null, updateStep, updateClient, pairUpdateRequired };
}
/** Opens the folder menu from elsewhere in the composer. */
export const OPEN_LOCAL_FOLDERS_EVENT = 'bailey-open-local-folders';
type WorkspaceContext = ReturnType<typeof useLocalWorkspace> & { showEntry: boolean; running: boolean };
export const LocalWorkspaceContext = createContext<WorkspaceContext | null>(null);
export function useLocalWorkspaceReadiness(): { status: 'loading' | 'error'; notice: string; actionLabel?: string; retry(): Promise<void> } | null {
  const { t } = usePortalI18n();
  const local = useContext(LocalWorkspaceContext);
  if (!local?.enabled) return null;
  if (local.bindingLoadFailed) return { status: 'error' as const, notice: t("localWorkspace.bindingFailed"), retry: async () => local.reloadBinding() };
  if (local.busy) return { status: 'loading' as const, notice: t("localWorkspace.updating"), retry: async () => {} };
  if (local.desktop.preparing) return { status: 'loading' as const, notice: t("desktopApp.connecting"), retry: async () => {} };
  if (local.removedSelection) return { status: 'error' as const, notice: t('localWorkspace.removedSelection'), actionLabel: t('localWorkspace.addFolder'), retry: async () => local.begin() };
  if (local.updateRequired) {
    const platform = local.updatePlatform;
    if (platform === 'linux-cli') return { status: 'error' as const, notice: t(local.updateStep === 'copied' ? 'localWorkspace.cliUpdateCopied' : 'localWorkspace.cliUpdateRequired'), actionLabel: t(local.updateStep === 'copied' ? 'localWorkspace.copyAgain' : 'localWorkspace.copyUpdateCommand'), retry: () => local.updateClient({ platform }) };
    // After the download starts, a Mac whose chip was guessed as Apple silicon gets the Intel build one click away.
    if (local.updateStep === 'downloaded' && platform === 'darwin' && guessMacArch() === 'arm64') return { status: 'error' as const, notice: t('localWorkspace.updateDownloading'), actionLabel: t('localWorkspace.downloadIntel'), retry: () => local.updateClient({ platform }, 'x64') };
    return { status: 'error' as const, notice: t(local.updateStep === 'downloaded' ? 'localWorkspace.updateDownloading' : 'localWorkspace.updateRequired'), actionLabel: t('localWorkspace.downloadUpdate'), retry: () => local.updateClient({ platform }) };
  }
  if (local.offline && local.devices.find(device => device.id === local.selection?.device_id)?.platform === 'linux-cli') return { status: 'error' as const, notice: t("localWorkspace.linuxOffline"), actionLabel: t("localWorkspace.connectionHelp"), retry: async () => local.begin() };
  if (local.offline && local.desktop.active && local.selection?.device_id === local.desktop.deviceId) return { status: 'error' as const, notice: t('desktopApp.offline'), actionLabel: t('desktopApp.retry'), retry: () => local.desktop.reconnect() };
  if (local.offline) return { status: 'error' as const, notice: t("localWorkspace.desktopOffline"), actionLabel: t("localWorkspace.openApp"), retry: async () => { window.location.href = 'agent-studio://connect'; } };
  return null;
}
export function LocalWorkspaceControls() {
  const { t } = usePortalI18n();
  const local = useContext(LocalWorkspaceContext);
  const [open, setOpen] = useState(false);
  const [moreDeviceId, setMoreDeviceId] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const deviceTriggers = useRef<Record<string, HTMLButtonElement | null>>({});
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 768px)').matches);
  useEffect(() => { const query = window.matchMedia('(max-width: 768px)'); const listener = () => setMobile(query.matches); query.addEventListener('change', listener); return () => query.removeEventListener('change', listener); }, []);
  useEffect(() => { if (!local?.showEntry) { setOpen(false); setMoreDeviceId(null); } }, [local?.showEntry]);
  useEffect(() => {
    const openMenu = () => setOpen(true);
    window.addEventListener(OPEN_LOCAL_FOLDERS_EVENT, openMenu);
    return () => window.removeEventListener(OPEN_LOCAL_FOLDERS_EVENT, openMenu);
  }, []);
  if (!local?.enabled || !local.showEntry) return null;
  const changeOpen = (next: boolean) => { setOpen(next); if (!next) setMoreDeviceId(null); };
  const close = () => { changeOpen(false); triggerRef.current?.focus(); };
  const choose = async (value: LocalSelection | null) => { try { await local.select(value); close(); } catch {} };
  const disabled = local.running || local.busy;
  // In the desktop app the computer in front of the user always comes first, under a name they recognize.
  const thisComputer = (id?: string) => local.desktop.active && !!id && id === local.desktop.deviceId;
  const deviceName = (device: { id: string; name: string }) => thisComputer(device.id) ? t('desktopApp.thisComputer') : device.name;
  const rank = (id: string) => (thisComputer(id) ? 2 : 0) + Number(id === local.selection?.device_id);
  const devices = [...local.devices].sort((a, b) => rank(b.id) - rank(a.id));
  const content = <div className="local-folder-menu" onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); close(); }
  }}>
    <div className="local-folder-menu-heading"><strong>{t('localWorkspace.menuTitle')}</strong>{mobile ? <button type="button" className="local-menu-close" onClick={close} aria-label={t('common.close')}><X size={19} /></button> : null}</div>
    <button type="button" className={`local-folder-row local-cloud-row${!local.selection ? ' selected' : ''}`} disabled={disabled} aria-pressed={!local.selection} onClick={() => void choose(null)}><Cloud size={21} /><span>{t('localWorkspace.cloud')}</span>{!local.selection ? <Check size={17} /> : null}</button>
    <div className="local-folder-list">
      {devices.map(device => <section className="local-folder-device" key={device.id} aria-label={deviceName(device)}>
        <div className="local-folder-device-heading">
          {device.platform === 'linux-cli' ? <Terminal size={21} /> : <Computer size={21} />}
          <strong title={device.name}>{deviceName(device)}</strong>
          {device.update_required ? <span className="local-folder-device-status is-update">{t('localWorkspace.updateBadge')}</span> : <span className="local-folder-device-status"><i className={`local-status-dot ${device.status}`} />{device.status === 'online' ? t('localWorkspace.connected') : t('localWorkspace.offline')}</span>}
          <Popover trigger="click" destroyOnHidden placement={mobile ? 'topRight' : 'rightTop'} open={open && moreDeviceId === device.id} onOpenChange={next => setMoreDeviceId(next && open ? device.id : null)} overlayClassName="local-device-action-popover" content={
            <div className="local-device-action-menu" role="menu" aria-label={t('localWorkspace.deviceActions', { name: deviceName(device) })} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setMoreDeviceId(null); deviceTriggers.current[device.id]?.focus(); } }}>
              <button type="button" role="menuitem" autoFocus disabled={disabled} onClick={async () => { try { await local.removeDevice(device.id); setMoreDeviceId(null); triggerRef.current?.focus(); } catch {} }}>
                {local.removingDeviceId === device.id ? <LoaderCircle size={17} className="local-spinner" /> : <Trash2 size={17} />}<span>{t('localWorkspace.removeConnection')}</span>
              </button>
              <p>{t('localWorkspace.removeConnectionHint')}</p>
            </div>
          }><button ref={node => { deviceTriggers.current[device.id] = node; }} type="button" className="local-device-more" aria-label={t('localWorkspace.deviceActions', { name: deviceName(device) })} aria-haspopup="menu" aria-expanded={moreDeviceId === device.id} disabled={disabled} title={local.running ? t('localWorkspace.runningHint') : undefined} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setMoreDeviceId(device.id); } }}><Ellipsis size={20} /></button></Popover>
        </div>
        {device.update_required ? <button type="button" className="local-device-update" onClick={() => void local.updateClient(device)}><Download size={17} /><span>{device.platform === 'linux-cli' ? t('localWorkspace.copyUpdateCommand') : t('localWorkspace.downloadUpdate')}</span></button> : null}
        <div className="local-folder-device-roots">{device.roots.map(root => <button type="button" className={`local-folder-row${local.selection?.root_id === root.id ? ' selected' : ''}`} key={root.id} disabled={disabled || !!device.update_required} title={root.path} aria-pressed={local.selection?.root_id === root.id} onClick={() => void choose({ id: `selection-${root.id}`, root_id: root.id, path: root.path, label: root.label || root.path.split(/[\\/]/).pop() || root.path, device_id: device.id, device_name: device.name, status: device.status })}><Folder size={21} /><span>{root.label || root.path.split(/[\\/]/).pop() || root.path}</span>{local.selection?.root_id === root.id ? <Check size={17} /> : null}</button>)}{!device.roots.length ? <p className="local-no-device-folders">{t('localWorkspace.noDeviceFolders')}</p> : null}</div>
      </section>)}
      {!devices.length ? <p className="local-no-folders">{t('localWorkspace.emptyFolders')}</p> : null}
    </div>
    <div className="local-folder-menu-actions"><button type="button" disabled={disabled} onClick={() => { changeOpen(false); local.begin(); }}><FolderPlus size={21} /><span>{t('localWorkspace.addFolder')}</span></button>{local.desktop.active ? <button type="button" onClick={() => { changeOpen(false); local.desktop.openSettings(); }}><Computer size={21} /><span>{t('desktopApp.settings')}</span></button> : null}</div>
    {local.running ? <p className="local-menu-hint">{t('localWorkspace.runningHint')}</p> : null}
  </div>;
  const trigger = <button ref={triggerRef} type="button" className={`local-workspace-trigger${local.selection ? ' has-selection' : ''}${local.offline ? ' is-offline' : ''}`} aria-label={t('localWorkspace.title')} aria-expanded={open} title={local.selection ? `${local.selection.device_name}\n${local.selection.path}${local.offline ? `\n${t('local.reconnectHint')}` : ''}` : t('localWorkspace.cloudHint')} onClick={() => changeOpen(!open)}>{local.selection ? <i className={`local-connection-dot${local.offline ? ' is-offline' : ' is-online'}`} role="img" aria-label={local.offline ? t('local.disconnected') : t('local.connected')} /> : null}{local.selection ? <Folder size={16} /> : <Cloud size={16} />}<span key={local.selection?.root_id ?? 'cloud'} className="local-workspace-trigger-label">{local.selection ? t('localWorkspace.localLabel', { name: local.selection.label }) : t('localWorkspace.cloud')}</span>{local.offline ? <small>{t('localWorkspace.offline')}</small> : null}<ChevronDown size={13} /></button>;
  // Update closing content before unmounting it: Popover's default cache can keep the nested portal open.
  return <div className="local-workspace-controls">{mobile ? <>{trigger}<Drawer title={null} closable={false} placement="bottom" open={open} height="auto" onClose={close} destroyOnHidden rootClassName="local-folder-sheet" styles={{ body: { padding: 0 } }}>{content}</Drawer></> : <Popover trigger="click" placement="topLeft" content={content} open={open} onOpenChange={changeOpen} fresh destroyOnHidden overlayClassName="local-folder-popover">{trigger}</Popover>}{local.error && !local.dialog ? <div className="local-workspace-error" role="alert">{local.error}</div> : null}</div>;
}
export function LocalWorkspaceDialogs() {
  const { t } = usePortalI18n();
  const local = useContext(LocalWorkspaceContext);
  const [codeVisible, setCodeVisible] = useState(false);
  const [linux, setLinux] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  useEffect(() => { setCopied(false); setCopyError(''); }, [local?.connection?.id, local?.dialog]);
  const command = local?.connection ? `curl -fsSL https://bailey.baicells.com/downloads/local-bridge/connect.sh | bash -s -- --code ${local.connection.code}` : '';
  const copy = async () => { try { await navigator.clipboard.writeText(command); setCopied(true); setCopyError(''); } catch { setCopyError(t("localWorkspace.copyFailed")); } };
  if (!local?.showEntry) return null;
  return <Modal open={local.dialog} onCancel={local.close} footer={null} width={520} title={t("localWorkspace.title")} className="local-connect-modal" destroyOnClose>
    <div className="local-connect-mode" role="group" aria-label={t("localWorkspace.connectionMode")}>
      <Button type={linux ? 'text' : 'default'} onClick={() => { setLinux(false); local.close(); local.begin(local.connectTarget); }}><Monitor size={16} />{t("localWorkspace.desktopApp")}</Button>
      <Button type={linux ? 'default' : 'text'} onClick={() => { setLinux(true); setCodeVisible(false); void local.launch(true); }} loading={linux && local.busy}><Terminal size={16} />{t("localWorkspace.linuxCli")}</Button>
    </div>
    <div className="local-connect-body">
      {linux ? <>
        <div className="local-connect-icon">{local.connection ? <LoaderCircle className="local-spinner" size={32} /> : <Terminal size={32} />}</div>
        <h3>{t("localWorkspace.linuxTitle")}</h3>
        <p>{t("localWorkspace.linuxHelp")}</p>
      </> : null}
      {local.error ? <Alert type="warning" message={local.error} showIcon /> : null}
      {local.pairUpdateRequired && !linux ? <Button block type="primary" size="large" icon={<Download size={16} />} onClick={() => void local.updateClient({ platform: null })}>{t('localWorkspace.downloadUpdate')}</Button> : null}
      {linux ? <>
        {command ? <><pre className="local-linux-command" tabIndex={0} aria-label={t("localWorkspace.linuxCommand")}>{command}</pre><Button block type="primary" size="large" onClick={() => void copy()}>{copied ? t("localWorkspace.copiedCommand") : t("localWorkspace.copyCommand")}</Button><small className="local-linux-help">{t("localWorkspace.commandLifetime")}<br />{t("localWorkspace.keepTerminal")}</small>{copyError ? <Alert type="info" message={copyError} /> : null}</> : null}
        <Button block type={command ? 'text' : 'primary'} loading={local.busy} onClick={() => void local.launch(true)}>{command ? t("localWorkspace.regenerate") : t("localWorkspace.generate")}</Button>
      </> : <>
        <LocalConnectGuide target={local.connectTarget} waiting={!!local.connection} busy={local.busy}
          installed={local.devices.some(device => device.platform !== 'linux-cli')}
          onOpen={() => { setCodeVisible(false); void local.launch(); }}
          onPairingCode={() => { setCodeVisible(true); if (!local.connection) void local.launch(true); }} />
        {codeVisible && local.connection ? <div className="local-pair-code"><strong>{local.connection.code}</strong><Button onClick={() => void navigator.clipboard.writeText(local.connection!.code)}>{t("common.copy")}</Button><small>{t("localWorkspace.pairingHelp")}</small></div> : null}
      </>}
    </div>
  </Modal>;
}
export function LocalBridgeDownloads({ compact = false }: { compact?: boolean }) {
  const { t } = usePortalI18n();
  const [expanded, setExpanded] = useState(!compact);
  return <div className="local-downloads">{compact ? <button type="button" className="local-text-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{t("connectGuide.otherSystems")}</button> : null}{expanded ? <div className="local-download-options">{[[t("localWorkspace.appleSilicon"), 'mac-arm64.dmg'], ['macOS · Intel', 'mac-x64.dmg'], ['Windows', 'Windows-x64.exe'], [t("localWorkspace.linuxDesktop"), 'Linux-x86_64.AppImage']].map(([label, file]) => <a key={file} href={`/downloads/local-bridge/Agent-Studio-Local-Bridge-latest-${file}`} download><Download size={15} />{label}</a>)}<small>{t("localWorkspace.version", { version: "0.4.0" })}</small></div> : null}</div>;
}
