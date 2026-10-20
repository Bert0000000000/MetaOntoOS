import React from 'react';
import type {DataColumn} from '../../contracts/data.ts';
export function integrationError(reason: unknown): string {
  const failure=reason as {status?:number;code?:string};
  if(failure?.code==='DATA_ORIGIN_NOT_APPROVED')return '该 HTTP 目标尚未获准。请由管理员在数据网络配置中批准目标后重试。';
  if(failure?.status===401)return '登录已失效，请重新登录。当前输入仍保留。';
  if(failure?.status===403)return '当前账号没有此操作需要的数据权限，或来源凭据与网络目标未获准。';
  return reason instanceof Error ? reason.message : '数据集成服务暂不可用，请重试。';
}
export function IntegrationRows({columns,rows,caption,empty='本次读取成功，结果没有记录。'}:{columns:DataColumn[];rows:{row:number;values:string[]}[];caption:string;empty?:string}) {
  if(!rows.length)return <div className="moo-data-empty"><h3>本次结果为空</h3><p>{empty}</p></div>;
  if(!columns.length)return <p className="moo-data-scope">当前字段按权限隐藏，记录值不可见。</p>;
  return <div className="moo-data-table-scroll" tabIndex={0} aria-label="接口记录，可横向滚动"><table className="moo-data-table moo-data-records"><caption>{caption}</caption><thead><tr><th scope="col">记录序号</th>{columns.map(c=><th scope="col" key={c.id}>{c.name}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.row}><td>{r.row}</td>{r.values.map((v,i)=><td key={columns[i].id}>{v}</td>)}</tr>)}</tbody></table></div>;
}
export const integrationRunStatus=(value:string)=>({pending:'等待运行',running:'正在读取',succeeded:'已成功',failed:'失败',cancelled:'已取消',interrupted:'已中断'} as Record<string,string>)[value]??value;
export const activeRun=(value:string)=>value==='pending'||value==='running';
export const validPointer=(value:string)=>(value===''||value.startsWith('/'))&&!/~(?![01])/.test(value);
