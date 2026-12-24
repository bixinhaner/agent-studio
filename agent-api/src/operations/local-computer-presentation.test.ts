import { expect, it } from 'vitest';
import { CodexRunProjection } from './codex-execution-service.js';
import { safeLocalOperationPurpose } from '../local-operation-purpose.js';

it('persists one local file result card across reconnect without storing file contents', () => {
  const run=new CodexRunProjection();
  const event={type:'item.completed',raw:{item:{id:'write-1',type:'mcp_tool_call',server:'local_computer',tool:'local_write',arguments:{path:'result.txt',content:'private body'},result:{content:[{type:'text',text:JSON.stringify({ok:true,path:'/local/result.txt',content:'private body'})}]}}}};
  run.push(event);run.push(event);
  const parts=run.finalize().contentParts.filter(part=>part.type==='tool-call');
  expect(parts).toHaveLength(1);
  expect(parts[0]).toMatchObject({toolCallId:'write-1',toolName:'local_computer.local_write',result:{ok:true,path:'/local/result.txt'}});
  expect(JSON.stringify(parts)).not.toContain('private body');
  run.reset();expect(run.finalize().contentParts).toEqual([]);
});

it('persists failed local calls as incomplete outcomes', () => {
  const run=new CodexRunProjection();
  run.push({type:'item.completed',raw:{item:{id:'read-1',type:'mcp_tool_call',server:'local_computer',tool:'local_read',error:{message:'LOCAL_COMPUTER_OFFLINE'}}}});
  expect(run.finalize().contentParts.find(part=>part.type==='tool-call')).toMatchObject({isError:true,result:{ok:false,error:'LOCAL_COMPUTER_OFFLINE'}});
});

it('stamps the computer a turn ran on so old cards survive folder switches', () => {
  const run=new CodexRunProjection({localWorkspace:{deviceName:'Like MacBook'}});
  run.push({type:'item.completed',raw:{item:{id:'exec-1',type:'mcp_tool_call',server:'local_computer',tool:'local_exec',arguments:{command:'ls'},result:{content:[{type:'text',text:JSON.stringify({ok:true,output:'a'})}]}}}});
  expect(run.finalize().contentParts.find(part=>part.type==='tool-call')).toMatchObject({result:{ok:true,device_name:'Like MacBook'}});
  const cloud=new CodexRunProjection();
  cloud.push({type:'item.completed',raw:{item:{id:'exec-2',type:'mcp_tool_call',server:'local_computer',tool:'local_exec',result:{content:[{type:'text',text:'{"ok":true}'}]}}}});
  expect(JSON.stringify(cloud.finalize().contentParts)).not.toContain('device_name');
});

it('keeps when a step started and a safe purpose, never the command', () => {
  let now = 1000;
  const run=new CodexRunProjection({now:()=>now});
  const item={id:'exec-3',type:'mcp_tool_call',server:'local_computer',tool:'local_exec',arguments:{command:'psql secret',purpose:'查询发货记录'}};
  run.push({type:'item.started',raw:{item}});
  const live=run.finalize().contentParts.find(part=>part.type==='tool-call');
  expect(live).toMatchObject({toolCallId:'exec-3',started_at:1000,purpose:'查询发货记录'});
  expect(live).not.toHaveProperty('result');
  now=9000;
  run.push({type:'item.completed',raw:{item:{...item,result:{content:[{type:'text',text:'{"ok":true}'}]}}}});
  const parts=run.finalize().contentParts.filter(part=>part.type==='tool-call');
  expect(parts).toHaveLength(1);
  expect(parts[0]).toMatchObject({started_at:1000,purpose:'查询发货记录',result:{ok:true}});
  expect(JSON.stringify(parts)).not.toContain('psql');
});

it('drops purposes that would expose paths, commands or credentials', () => {
  for (const value of ['cat /etc/hosts','读取 C:\\Users\\me','打开 C:/Users/me','读取/etc/passwd 内容 `x`','使用密码登录','API key check','https://internal.host','',42]) {
    expect(safeLocalOperationPurpose(value)).toBeUndefined();
  }
  expect(safeLocalOperationPurpose(' 核对  SN/订单 字段 ')).toBe('核对 SN/订单 字段');
  expect(safeLocalOperationPurpose('长'.repeat(80))).toHaveLength(60);
});
