import React from 'react';
import type {DataAsset, DataAssetDetail, DataRowPage} from '../../contracts/data.ts';

export const dataNumber = (value: number) => value.toLocaleString('zh-CN');
export const dataDate = (value: string | null) => value ? new Date(value).toLocaleString('zh-CN') : '尚未修改';
export const dataStatus = (value: DataAsset['status']) => value === 'active' ? '启用' : '已停用';
export const dataKind = (value: DataAsset['kind']) => value === 'table' ? '表格' : '文本资料';
const sourceStatus = (value: string) => ({completed:'已完成',complete:'已完成',parsed:'已解析',succeeded:'已完成',success:'已完成',saved:'已保存',ready:'就绪',failed:'失败',error:'失败',running:'进行中',pending:'等待中',cancelled:'已取消',partial:'部分完成'} as Record<string,string>)[value] ?? '已记录';
const typeName = (value: string) => ({string:'文本',text:'文本',number:'数值',integer:'整数',boolean:'布尔值',date:'日期',datetime:'日期时间',null:'空值',empty:'空值',unknown:'未识别'} as Record<string,string>)[value] ?? value;

function ScopeNote({scope}: {scope: DataAsset['scope']}) {
  return scope === 'saved-sample'
    ? <p className="moo-data-scope">当前仅保存抽样内容，数量和分页反映已保存的记录，不能代表原件的全部内容。</p>
    : <p className="moo-data-muted">以下结构与记录来自已保存的数据，保留原始行列位置。</p>;
}

export function DataOverview({detail,sourceKind}: {detail: DataAssetDetail;sourceKind?:'http-json'|'postgresql'}) {
  const {asset} = detail;
  return <div className="moo-data-overview">
    <p className="moo-data-description">{asset.description || '尚未填写资产说明。'}</p>
    <dl className="moo-data-facts">
      <div><dt>{detail.integration?(sourceKind==='postgresql'?'数据库来源':'HTTP 来源'):'来源文件'}</dt><dd>{asset.sourceName}</dd></div>
      <div><dt>{asset.kind === 'table' ? '工作表' : '内容类型'}</dt><dd>{asset.kind === 'table' ? asset.sheet || '未命名工作表' : '文本段落'}</dd></div>
      <div><dt>资产类型</dt><dd>{dataKind(asset.kind)}</dd></div>
      <div><dt>状态</dt><dd>{dataStatus(asset.status)}</dd></div>
      <div><dt>{asset.kind === 'table' ? '已保存数据行' : '已保存段落'}</dt><dd>{dataNumber(asset.rowCount)}</dd></div>
      <div><dt>可见字段</dt><dd>{dataNumber(detail.columns.length)}{detail.hiddenColumnCount > 0 && <small>另有 {dataNumber(detail.hiddenColumnCount)} 个字段按权限隐藏</small>}</dd></div>
      <div><dt>首次保存</dt><dd>{dataDate(asset.createdAt)}</dd></div>
      <div><dt>最近配置修改</dt><dd>{dataDate(asset.updatedAt)}</dd></div>
    </dl>
    {detail.integration?<p className="moo-data-scope">{detail.integration.mode==='live'?'按需读取的数据按每次成功查询形成有界快照，不计为同步副本。':'同步成功后形成可用副本；失败运行保留上一可用版本。'}</p>:<ScopeNote scope={asset.scope}/>}
    {asset.status === 'disabled' && <p className="moo-data-scope">该资产已停用，当前不能读取记录。有配置权限的成员可以重新启用。</p>}
  </div>;
}

export function DataSchemaView({detail}: {detail: DataAssetDetail}) {
  return <div>
    {detail.hiddenColumnCount > 0 && <p className="moo-data-scope">{dataNumber(detail.hiddenColumnCount)} 个字段按当前权限隐藏；数据页同样不返回这些字段的值。</p>}
    {detail.columns.length ? <div className="moo-data-table-scroll" tabIndex={0} aria-label="资产结构，可横向滚动"><table className="moo-data-table">
      <caption>已保存的字段结构</caption><thead><tr><th>字段名称</th><th>原始位置</th><th>已有类型统计</th></tr></thead>
      <tbody>{detail.columns.map(column => <tr key={column.id}><td><strong>{column.name || '未命名字段'}</strong></td><td>第 {column.column} 列</td><td>{Object.entries(column.types).length ? Object.entries(column.types).map(([type, amount]) => <span className="moo-data-type" key={type}>{typeName(type)} {dataNumber(amount)}</span>) : '尚无类型统计'}</td></tr>)}</tbody>
    </table></div> : <div className="moo-data-empty"><h3>没有可展示的字段</h3><p>{detail.hiddenColumnCount ? '当前字段均按权限隐藏。' : '该资产尚无已保存的字段结构。'}</p></div>}
    <p className="moo-data-muted">类型统计来自已有解析结果；空值和数据行数量分别计数。</p>
  </div>;
}

export function DataRowsView({asset, page, onRow}: {asset: DataAsset; page: DataRowPage; onRow?:(row:{row:number;values:string[]})=>void}) {
  return <div className="moo-data-row-content"><ScopeNote scope={page.scope}/>
    {!page.rows.length ? <div className="moo-data-empty"><h3>{asset.kind === 'table' ? '这是一个空表' : '没有已保存的段落'}</h3><p>{asset.kind === 'table' ? '工作表已保存，目前没有数据行。' : '资料已登记，目前没有可读取的段落。'}</p></div>
      : !page.columns.length ? <div className="moo-data-empty"><h3>没有可展示的字段</h3><p>当前字段按权限隐藏，记录值不会显示。</p></div>
      : asset.kind === 'document' ? <ol className="moo-data-paragraphs">{page.rows.map(row => <li key={row.row}><h3>段落 {row.row}</h3>{page.columns.map((column, index) => <div key={column.id}><small>{column.name || '内容'}</small><p>{row.values[index]}</p></div>)}{onRow&&<button type="button" className="moo-dc-link" onClick={()=>onRow(row)}>查看记录</button>}</li>)}</ol>
      : <div className="moo-data-table-scroll" tabIndex={0} aria-label="数据记录，可横向滚动"><table className="moo-data-table moo-data-records">
        <caption>{asset.name} · 已保存记录</caption><thead><tr><th scope="col">原始行号</th>{page.columns.map(column => <th scope="col" key={column.id}>{column.name || `第 ${column.column} 列`}</th>)}{onRow&&<th scope="col">详情</th>}</tr></thead>
        <tbody>{page.rows.map(row => <tr key={row.row}><td>{row.row}</td>{page.columns.map((column, index) => <td key={column.id}>{row.values[index]}</td>)}{onRow&&<td><button type="button" className="moo-dc-link" onClick={()=>onRow(row)}>查看</button></td>}</tr>)}</tbody>
      </table></div>}
  </div>;
}

export function DataProvenanceView({detail,sourceKind}: {detail: DataAssetDetail;sourceKind?:'http-json'|'postgresql'}) {
  return <div className="moo-data-provenance">
    <section><h3>上传与解析来源</h3><p className="moo-data-muted">重复上传作为来源证据保留，不重复累计资产或已保存记录。</p>
      {detail.sources.length ? <ul className="moo-data-evidence">{detail.sources.map((source, index) => <li key={source.taskId + ':' + source.fileId + ':' + index}><strong>{source.name || detail.asset.sourceName}</strong><p>{source.entry === 'data-import' ? '数据中心导入' : source.entry === 'upload' ? '本体上传创建' : '对话附件'} · {dataDate(source.createdAt)}</p><p>{source.entry==='data-import'?'独立数据导入':`本体识别：${sourceStatus(source.taskStatus)}`} · 文件解析：{sourceStatus(source.fileStatus)}</p><small>{source.originalAvailable ? '原件可用' : '原件当前不可用'}；已保存内容通过数据页读取。</small></li>)}</ul> : <p>{detail.integration?(sourceKind==='postgresql'?'数据库来源的修订和读取范围见“获取与运行”。':'HTTP 来源的修订和读取范围见“获取与运行”。'):'暂无可展示的上传记录。'}</p>}
      {detail.omittedSources > 0 && <p className="moo-data-muted">另有 {dataNumber(detail.omittedSources)} 条来源记录未在本页展开。</p>}
    </section>
    <section><h3>本体消费者</h3>
      {detail.consumersRestricted ? <p className="moo-data-scope">当前账号没有完整的本体读取权限，消费者信息不可见。</p>
        : detail.consumers.length ? <ul className="moo-data-evidence">{detail.consumers.map((consumer, index) => <li key={consumer.objectId + ':' + consumer.version + ':' + index}><strong>{consumer.name || '未命名对象'}</strong><p>{consumer.version ? `本体版本 ${consumer.version}` : '本体工作草稿'} · {dataNumber(consumer.bindingCount)} 个来源绑定</p></li>)}</ul>
        : <p>尚无本体消费者，该资产仍可独立浏览。</p>}
      {!detail.consumersRestricted && detail.omittedConsumers > 0 && <p className="moo-data-muted">另有 {dataNumber(detail.omittedConsumers)} 项消费者未在本页展开。</p>}
    </section>
    <section><h3>数据集关联构建</h3><p className="moo-data-muted">以下汇总属于整个数据集的已有构建记录，数量与当前资产的数据行数分别统计。</p>
      {detail.indexBuilds.length ? <ul className="moo-data-builds">{detail.indexBuilds.map((build, index) => <li key={build.status + ':' + index}><span>{sourceStatus(build.status)}</span><strong>{dataNumber(build.count)} 次</strong></li>)}</ul> : <p>尚无关联构建记录。</p>}
    </section>
  </div>;
}
