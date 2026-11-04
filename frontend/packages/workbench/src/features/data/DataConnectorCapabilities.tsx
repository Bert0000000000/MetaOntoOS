import React from 'react';
import type {DataConnectorCapability,DataConnectorOperation} from '../../contracts/data-integration.ts';
import {DcTag} from './DataCenterUI';

const operationLabels:Record<DataConnectorOperation,string>={spec:'校验配置',check:'连接检查',discover:'结构发现',read:'读取数据',incremental:'增量同步',delete:'删除记录',upsert:'更新插入',write:'写入数据'};
const operationOrder:DataConnectorOperation[]=['spec','check','discover','read','incremental','delete','upsert','write'];
const paginationLabels={none:'不分页','configurable':'可配置分页',keyset:'主键游标分页'};
const limitLabels:[string,string][] = [['maxPages','每次运行页数'],['maxRows','每次运行行数'],['pageSizeMax','单页行数'],['maxKeyColumns','主键列数']];

/** Availability comes only from the persisted declaration; an absent operation is never implied. */
export function DataConnectorCapabilities({capability,title='连接器能力'}:{capability:DataConnectorCapability;title?:string}) {
  const limits=limitLabels.filter(([key])=>typeof capability.limits[key]==='number');
  return <section className="moo-dc-capabilities" aria-label={title}>
    <h3>{title}</h3>
    <ul className="moo-dc-capability-grid">{operationOrder.map(operation=>{const available=capability.operations[operation]===true;return <li key={operation}><DcTag tone={available?'good':'neutral'}>{available?'可用':'不可用'}</DcTag><strong>{operationLabels[operation]}</strong><small>{operation}</small></li>;})}</ul>
    <p className="moo-data-muted">分页：{paginationLabels[capability.pagination]}{limits.length?` · ${limits.map(([key,label])=>`${label} ${capability.limits[key]}`).join(' · ')}`:''}</p>
    <p className="moo-data-muted">未声明的写入、增量、删除或更新能力不会出现在操作入口中。</p>
  </section>;
}
