import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { localToolAttention, localToolFiles, localToolResultObject, safeLocalOperationPurpose, upsertLocalToolParts } from './local-tool-parts';
import { LocalToolFileCard } from './LocalToolResults';
import { LocalWorkspaceContext } from './LocalWorkspace';
import { localBridgeApi } from '../api';
import { PortalI18nProvider } from '../i18n';
vi.mock('../api', () => ({ localBridgeApi: vi.fn(), fetchLocalBridgeDevices: vi.fn() }));
afterEach(cleanup);
beforeEach(() => { window.localStorage.clear(); vi.clearAllMocks(); });

const call = (id: string, op: string, result?: unknown, extra = {}) => ({ type:'tool-call', toolCallId:id, toolName:`local_computer.local_${op}`, args:{}, ...(result === undefined ? {} : { result }), ...extra });

it('keeps one part through start, completion and late replay, and opens the actual local file', async () => {
  const content: any[] = [];
  const started = { ...call('write-1','write'), started_at: 1000 };
  upsertLocalToolParts(content,[started]);
  upsertLocalToolParts(content,[{...started,started_at:9000,result:{content:[{type:'text',text:JSON.stringify({ok:true,path:'/local/result.txt'})}]}}]);
  upsertLocalToolParts(content,[started]);
  expect(content).toHaveLength(1);
  expect(content[0].started_at).toBe(1000);
  vi.mocked(localBridgeApi).mockResolvedValue({ok:true});
  render(<LocalWorkspaceContext.Provider value={{selection:{thread_id:'task',device_name:'测试电脑'},offline:false} as any}><LocalToolFileCard file={localToolFiles(content)[0]} /></LocalWorkspaceContext.Provider>);
  expect(screen.getByText('result.txt')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Open on Computer'}));
  await waitFor(()=>expect(localBridgeApi).toHaveBeenCalledWith('/api/local-bridge/threads/task/open',{method:'POST',json:{path:'/local/result.txt'}}));
});

it('ignores ordinary cloud tools', () => {
  const content:any[]=[];
  expect(upsertLocalToolParts(content,[{type:'tool-call',toolCallId:'web',toolName:'web.search'}])).toBe(false);
  expect(content).toEqual([]);
});

it('lists each saved file once and leaves out reads, failures and deleted files', () => {
  expect(localToolFiles([
    call('1','write',{ok:true,path:'/w/a.txt'}), call('2','edit',{ok:true,path:'/w/a.txt',device_name:'Mac'}),
    call('3','read',{ok:true,path:'/w/b.txt'}), call('4','write',{ok:false,path:'/w/c.txt'}),
    call('5','write',{ok:true,path:'/w/d.txt'}), call('6','delete',{ok:true,path:'/w/d.txt'}), call('7','write')
  ])).toEqual([{ toolCallId:'2', path:'/w/a.txt', deviceName:'Mac' }]);
});

it('asks for attention only while the latest operation is held up by the computer', () => {
  const offline = call('1','exec',{ok:false,error:'LOCAL_COMPUTER_OFFLINE'});
  expect(localToolAttention([offline])).toBe('failed');
  expect(localToolAttention([offline, call('2','exec',{ok:true})])).toBeNull();
  expect(localToolAttention([call('1','exec',{ok:false,pending:true})])).toBe('waiting');
  expect(localToolAttention([call('1','read',{ok:false,error:'ENOENT'})])).toBeNull();
  expect(localToolAttention([call('1','exec')])).toBeNull();
});

it('shows only purposes without paths, commands or credentials', () => {
  for (const value of ['cat /etc/hosts','C:/Users/me','a | b','数据库密码','',undefined]) expect(safeLocalOperationPurpose(value)).toBeUndefined();
  expect(safeLocalOperationPurpose(' 查询  发货记录 ')).toBe('查询 发货记录');
});

it('copies headless Linux result paths without requesting a desktop open', async () => {
  const copy = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } });
  render(<LocalWorkspaceContext.Provider value={{selection:{thread_id:'task',device_id:'linux',device_name:'Linux'},devices:[{id:'linux',platform:'linux-cli'}],offline:true} as any}><LocalToolFileCard file={{toolCallId:'1',path:'/work/result.txt'}} /></LocalWorkspaceContext.Provider>);
  fireEvent.click(screen.getByRole('button',{name:'Copy Path'}));
  await waitFor(() => expect(copy).toHaveBeenCalledWith('/work/result.txt'));
  await screen.findByRole('button', { name: 'Copied' });
  expect(localBridgeApi).not.toHaveBeenCalled();
});

it.each(['en', 'zh-CN'] as const)('localizes the pending open feedback in %s', async locale => {
  vi.mocked(localBridgeApi).mockResolvedValue({ ok: false, pending: true });
  render(<PortalI18nProvider defaultLocale={locale} languageSwitcherEnabled={false}><LocalWorkspaceContext.Provider value={{selection:{thread_id:'task',device_name:'Laptop'},offline:false} as any}><LocalToolFileCard file={{toolCallId:'1',path:'C:\\work\\result.txt'}} /></LocalWorkspaceContext.Provider></PortalI18nProvider>);
  const en = locale === 'en';
  expect(screen.getByText('result.txt')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: en ? 'Open on Computer' : '在电脑上打开' }));
  expect((await screen.findByRole('status')).textContent).toBe(en ? 'Your computer has not returned a result. Reconnect to check it.' : '电脑尚未返回结果，恢复连接后查看。');
});

it('unwraps live local tool results so the stream can stamp the computer name', () => {
  expect(localToolResultObject({ content: [{ type: 'text', text: '{"ok":true,"path":"/x"}' }] })).toEqual({ ok: true, path: '/x' });
  expect(localToolResultObject('{"ok":false,"error":"E"}')).toEqual({ ok: false, error: 'E' });
  expect(localToolResultObject({ content: [{ type: 'text', text: 'not json' }] })).toEqual({});
  expect(localToolResultObject(undefined)).toEqual({});
});
