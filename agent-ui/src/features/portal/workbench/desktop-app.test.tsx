import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchLocalBridgeDevices, localBridgeApi } from '../api';
import { DesktopFolderGuide } from '../DesktopFolderGuide';
import { PortalI18nProvider } from '../i18n';
import { LocalWorkspaceContext, LocalWorkspaceControls, useLocalWorkspace, useLocalWorkspaceReadiness } from './LocalWorkspace';
vi.mock('../api', () => ({ fetchLocalBridgeDevices: vi.fn(), localBridgeApi: vi.fn(), revokeLocalBridgeDevice: vi.fn() }));

const roots = [{ id: 'r1', path: '/work/one', label: 'one' }, { id: 'r2', path: '/work/two', label: 'two' }];
let state: any; let devices: any[]; let app: any;
const device = (list = roots) => ({ id: 'mac', name: 'Mac', status: 'online', roots: list });
beforeEach(() => {
  vi.resetAllMocks(); window.localStorage.clear();
  state = { paired: true, deviceId: 'mac', account: 'me', autoConnect: true, paused: false, authInvalid: false, connected: true };
  devices = [device()];
  app = {
    getState: vi.fn(async () => state), rememberAccount: vi.fn(async () => {}), resume: vi.fn(async () => state), forget: vi.fn(async () => state), openConnectionSettings: vi.fn(),
    connect: vi.fn(async (_code: string, account: string) => { state = { ...state, paired: true, deviceId: 'mac', account }; devices = [device([])]; return state; }),
    chooseFolder: vi.fn(async () => { devices = [device([roots[0]])]; return roots[0]; })
  };
  (window as any).baileyDesktop = app;
  window.matchMedia = vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
  vi.mocked(fetchLocalBridgeDevices).mockImplementation(async () => devices);
  vi.mocked(localBridgeApi).mockImplementation(async url => (url === '/api/local-bridge/connections' ? { id: 'c1', code: 'ABCDEF1234' } : { binding: null }) as any);
});
afterEach(() => { cleanup(); delete (window as any).baileyDesktop; });
const mount = (id = '', account = 'me') => renderHook(({ threadId }) => useLocalWorkspace(threadId, true, account), { initialProps: { threadId: id } });

describe('desktop app workspace', () => {
  it('connects without a pairing step, then asks once for a folder and remembers it', async () => {
    state = { ...state, paired: false, deviceId: '', account: '' }; devices = [];
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.desktop.needsFolder).toBe(true));
    expect(app.connect).toHaveBeenCalledWith('ABCDEF1234', 'me');
    await act(async () => { await result.current.desktop.chooseFolder(); });
    expect(result.current.selection?.root_id).toBe('r1');
    devices = [device()];
    rerender({ threadId: 'old-task' }); await waitFor(() => expect(result.current.selection).toBeNull());
    await act(async () => { await result.current.refresh(); });
    rerender({ threadId: '' }); await waitFor(() => expect(result.current.selection?.root_id).toBe('r1'));
  });
  it('uses the last folder for a new task and leaves existing cloud tasks alone', async () => {
    window.localStorage.setItem('bailey.desktop.last-folder:me', 'r2');
    const { result, rerender } = mount();
    expect(result.current.desktop.preparing).toBe(true);
    await waitFor(() => expect(result.current.selection?.root_id).toBe('r2'));
    rerender({ threadId: 'cloud-task' }); await waitFor(() => expect(result.current.busy).toBe(false));
    expect(result.current.selection).toBeNull(); expect(result.current.desktop.needsFolder).toBe(false);
  });
  it('asks instead of guessing between several folders', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.desktop.needsFolder).toBe(true));
    expect(result.current.selection).toBeNull();
  });
  it('choosing the cloud lasts for the current new task only', async () => {
    window.localStorage.setItem('bailey.desktop.last-folder:me', 'r1');
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.selection?.root_id).toBe('r1'));
    await act(async () => { await result.current.select(null); });
    expect(result.current.selection).toBeNull(); expect(result.current.desktop.preparing).toBe(false);
    rerender({ threadId: 'task' }); await waitFor(() => expect(result.current.busy).toBe(false));
    rerender({ threadId: '' }); await waitFor(() => expect(result.current.selection?.root_id).toBe('r1'));
  });
  it('stays off after the user disconnected this computer, until they ask again', async () => {
    state = { ...state, paired: false, deviceId: '', account: '', autoConnect: false }; devices = [];
    const { result } = mount();
    await waitFor(() => expect(result.current.desktop.phase).toBe('off'));
    expect(app.connect).not.toHaveBeenCalled();
    await act(async () => { await result.current.desktop.chooseFolder(); });
    expect(app.connect).toHaveBeenCalledOnce(); expect(result.current.selection?.root_id).toBe('r1');
  });
  it('does not silently reconnect a computer that was removed from another browser', async () => {
    devices = [];
    const { result } = mount();
    await waitFor(() => expect(result.current.desktop.phase).toBe('off')); expect(app.connect).not.toHaveBeenCalled();
  });
  it('connects to the new account after an account change', async () => {
    devices = [];
    mount('', 'someone-else');
    await waitFor(() => expect(app.connect).toHaveBeenCalledWith('ABCDEF1234', 'someone-else'));
  });
  it('a browser keeps the existing behavior', async () => {
    delete (window as any).baileyDesktop;
    const { result } = mount();
    await waitFor(() => expect(result.current.devices).toHaveLength(1));
    expect(result.current.desktop.active).toBe(false); expect(result.current.desktop.needsFolder).toBe(false); expect(result.current.selection).toBeNull();
    act(() => result.current.begin()); expect(result.current.dialog).toBe(true);
  });
  it('blocks sending while connecting and offers a retry when connecting fails', async () => {
    let fail: (error: Error) => void = () => {};
    app.getState.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
    function View() { const local = useLocalWorkspace('', true, 'me'); return <LocalWorkspaceContext.Provider value={{ ...local, showEntry: true, running: false }}><Notice /><DesktopFolderGuide /></LocalWorkspaceContext.Provider>; }
    function Notice() { return <p>{useLocalWorkspaceReadiness()?.notice ?? '可以发送'}</p>; }
    render(<PortalI18nProvider defaultLocale="zh-CN" languageSwitcherEnabled={false}><View /></PortalI18nProvider>);
    expect(screen.getByText('正在连接这台电脑…')).toBeTruthy();
    await act(async () => fail(new Error('down')));
    expect(await screen.findByText('没能连接这台电脑')).toBeTruthy();
    expect(screen.getByText('可以发送')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '这次用云端' }));
    await waitFor(() => expect(screen.queryByText('没能连接这台电脑')).toBeNull());
  });
  it('keeps the connection of an upgraded client and records whose it is', async () => {
    state = { ...state, account: '' };
    const { result } = mount();
    await waitFor(() => expect(result.current.desktop.phase).toBe('ready'));
    expect(app.connect).not.toHaveBeenCalled(); expect(app.rememberAccount).toHaveBeenCalledWith('me');
  });
  it('lists this computer first under a recognizable name', async () => {
    devices = [{ id: 'other', name: 'Office-PC', status: 'online', roots: [roots[1]] }, device([])];
    function View() { const local = useLocalWorkspace('', true, 'me'); return <LocalWorkspaceContext.Provider value={{ ...local, showEntry: true, running: false }}><span>{local.desktop.phase}</span><LocalWorkspaceControls /></LocalWorkspaceContext.Provider>; }
    render(<PortalI18nProvider defaultLocale="zh-CN" languageSwitcherEnabled={false}><View /></PortalI18nProvider>);
    await screen.findByText('ready'); fireEvent.click(document.querySelector('.local-workspace-trigger')!);
    await screen.findByText('这台电脑');
    expect([...document.querySelectorAll('.local-folder-device strong')].map(node => node.textContent)).toEqual(['这台电脑', 'Office-PC']);
  });
});
