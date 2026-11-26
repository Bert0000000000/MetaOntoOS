import React,{useEffect,useRef,useState} from 'react';
import type {ModelDirectory,ModelKey,ModelRecord} from '../../../contracts/ontology-kernel.ts';
import {modelError} from './model-messages.ts';
import {compareModelVersions,type ChangeCounts,type ChangeKind,type ChangeSet,type EntityChange,type FieldChange,type PropertyChange,type VersionDiff} from './version-compare.ts';

type CompareItem=ModelDirectory['items'][number];

export type ModelVersionCompareProps={
 modelId:string;
 /** Versions of this ontology on the currently loaded directory page. */
 items:CompareItem[];
 directoryBusy:boolean;
 directoryError?:string;
 disabled?:boolean;
 loadVersion:(key:ModelKey)=>Promise<ModelRecord|null>;
};

const statusLabel=(status:'draft'|'published'):string=>(status==='draft'?'草稿':'已发布');

const fieldLabels:Record<string,string>={name:'显示名',key:'标识',parentId:'父对象',description:'说明',from:'起点对象',to:'终点对象',cardinality:'数量关系',direction:'方向',condition:'条件',roles:'参与角色',origin:'来源',kind:'数据类型',required:'是否必填'};
const kindLabels:Record<string,string>={string:'文本',number:'数字',boolean:'布尔值',date:'日期',enum:'枚举',reference:'对象引用'};

function fieldValue(field:string,value:string):string{
 if(field==='kind')return kindLabels[value]??value;
 if(field==='required')return value==='true'?'必填':'选填';
 return value===''?'（空）':value;
}

const countText=(counts:ChangeCounts):string=>`新增 ${counts.added} / 删除 ${counts.removed} / 修改 ${counts.modified}`;

function fieldList(fields:FieldChange[]):React.ReactNode{
 if(fields.length===0)return null;
 return <ul className="moo-version-compare-fields">
  {fields.map(field=><li key={field.field}>
   <span className="moo-object-muted">{fieldLabels[field.field]??field.field}：</span>
   <del>{fieldValue(field.field,field.before)}</del>
   <span aria-hidden="true"> → </span>
   <ins>{fieldValue(field.field,field.after)}</ins>
  </li>)}
 </ul>;
}

function entityRow(change:EntityChange):React.ReactNode{
 return <div className="moo-version-compare-entity">
  <span className="moo-version-compare-name">
   <strong>{change.name}</strong>
   {change.name!==change.id?<code>{change.id}</code>:null}
  </span>
  <span className="moo-object-muted">{change.propertyCount} 个属性</span>
  {fieldList(change.fields)}
 </div>;
}

function propertyRow(change:PropertyChange):React.ReactNode{
 return <div className="moo-version-compare-entity">
  <span className="moo-version-compare-name">
   <strong>{change.name}</strong>
   {change.name!==change.id?<code>{change.id}</code>:null}
  </span>
  <span className="moo-object-muted">{change.ownerKind==='objectType'?'对象类型':'关系类型'}「{change.ownerName}」</span>
  {fieldList(change.fields)}
 </div>;
}

function changeSection<T>(title:string,changes:ChangeSet<T>,emptyText:string,render:(change:T)=>React.ReactNode):React.ReactNode{
 const total=changes.added.length+changes.removed.length+changes.modified.length;
 const kinds:Array<{kind:ChangeKind;label:string}>=[{kind:'added',label:'新增'},{kind:'removed',label:'删除'},{kind:'modified',label:'修改'}];
 return <section className="moo-version-compare-group" aria-label={title}>
  <h3>{title}<small>{total===0?'无变化':countText({added:changes.added.length,removed:changes.removed.length,modified:changes.modified.length})}</small></h3>
  {total===0?<p className="moo-object-muted">{emptyText}</p>:kinds.map(({kind,label})=>{
   const list=changes[kind];
   if(list.length===0)return null;
   return <div className={`moo-version-compare-kind moo-version-compare-${kind}`} key={kind}>
    <h4>{label}（{list.length}）</h4>
    <ul className="moo-version-compare-list">{list.map((change,index)=><li key={`${kind}-${index}`}>{render(change)}</li>)}</ul>
   </div>;
  })}
 </section>;
}

function diffView(diff:VersionDiff):React.ReactNode{
 const digestDiffers=diff.base.digest!==diff.target.digest;
 return <div className="moo-version-compare-result">
  <div className="moo-version-compare-meta">
   <div className="moo-version-compare-side">
    <span className="moo-object-muted">基准版本</span>
    <strong>版本 {diff.base.version} · 修订 {diff.base.revision} · {statusLabel(diff.base.status)}</strong>
    <code className="moo-version-compare-digest">digest {diff.base.digest}</code>
   </div>
   <span className="moo-version-compare-arrow" aria-hidden="true">→</span>
   <div className="moo-version-compare-side">
    <span className="moo-object-muted">目标版本</span>
    <strong>版本 {diff.target.version} · 修订 {diff.target.revision} · {statusLabel(diff.target.status)}</strong>
    <code className="moo-version-compare-digest">digest {diff.target.digest}</code>
   </div>
  </div>
  <p className="moo-object-muted">本体 {diff.base.modelId} · 对比只读，不保存、不发布、不回滚任何版本。</p>
  <p className={`moo-version-compare-summary${diff.identical?' moo-version-compare-summary-same':''}`} role="status">
   {diff.identical
    ?(digestDiffers
      ?'按标识逐项比较，两个版本的对象类型、属性与关系没有差异；但两版本 digest 不同，差异可能位于本对比未覆盖的建模分区（动作、流程、绑定、规则等），不能据此认定两版本完全相同。'
      :'两个版本的对象类型、属性与关系完全一致，未发现新增、删除或修改（两版本 digest 相同）。')
    :`共 ${diff.summary.total} 项差异：对象类型 ${countText(diff.summary.objectTypes)}；属性 ${countText(diff.summary.properties)}；关系 ${countText(diff.summary.relations)}。`}
  </p>
  {diff.base.digest===diff.target.digest&&!diff.identical?<p className="model-error" role="alert">两版本 digest 相同但逐项比较存在差异，读取结果可能不一致，请重新读取后再采信。</p>:null}
  {diff.identical?null:<div className="moo-version-compare-groups">
   {changeSection('对象类型',diff.objectTypes,'对象类型无变化。',entityRow)}
   {changeSection('属性',diff.properties,'属性无变化。',propertyRow)}
   {changeSection('关系',diff.relations,'关系无变化。',entityRow)}
  </div>}
 </div>;
}

/**
 * Read-only two-version comparison. It never mutates the model: both definitions are fetched
 * through the kernel read API and the diff is computed locally. Every failure path renders an
 * explicit error instead of an empty/identical result.
 */
export function ModelVersionCompare({modelId,items,directoryBusy,directoryError,disabled=false,loadVersion}:ModelVersionCompareProps){
 const [baseVersion,setBaseVersion]=useState('');
 const [targetVersion,setTargetVersion]=useState('');
 const [diff,setDiff]=useState<VersionDiff|undefined>(undefined);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [loading,setLoading]=useState(false);
 const alive=useRef(true),run=useRef(0);
 useEffect(()=>()=>{alive.current=false;},[]);

 const ordered=[...items].sort((left,right)=>right.revision-left.revision||right.version.localeCompare(left.version,'zh-Hans'));
 const exists=(value:string):boolean=>items.some(item=>item.version===value);
 const base=exists(baseVersion)?baseVersion:(ordered[1]?.version??'');
 const target=exists(targetVersion)?targetVersion:(ordered[0]?.version??'');
 const canCompare=!loading&&!disabled&&items.length>=2&&base!==''&&target!=='';
 const busy=loading||disabled;

 const pick=(side:'base'|'target',value:string):void=>{
  if(side==='base')setBaseVersion(value);else setTargetVersion(value);
  setDiff(undefined);setError('');setNotice('');
 };

 const swap=():void=>{
  setBaseVersion(target);setTargetVersion(base);
  setDiff(undefined);setError('');setNotice('已交换对比方向，请重新开始对比。');
 };

 const failedRead=(version:string,reason:unknown):string=>{
  const status=(reason as {status?:unknown}|null)?.status;
  const code=(reason as {code?:unknown}|null)?.code;
  if(status===404||code==='MODEL_NOT_FOUND')return `版本「${version}」不存在或已被移除（404，MODEL_NOT_FOUND），无法对比。请刷新上方版本目录后重试。`;
  return `版本「${version}」读取失败：${modelError(reason)} 对比已中止，未生成差异结论。`;
 };

 const mismatch=(selected:string,record:ModelRecord):string|undefined=>{
  if(record.definition.modelId===modelId&&record.definition.version===selected)return undefined;
  return `版本「${selected}」读取到的定义标识为「${record.definition.modelId}@${record.definition.version}」，与所选版本不一致，已拒绝对比。请刷新目录后重试。`;
 };

 async function compare():Promise<void>{
  if(loading||disabled)return;
  if(modelId===''){setError('本体标识尚未确定，无法读取版本定义。');return;}
  if(items.length<2){setError(`当前版本目录只有 ${items.length} 个可对比版本，无法选择两个不同版本。`);return;}
  if(base===''||target===''){setError('请先选择基准版本与目标版本。');return;}
  if(base===target){setDiff(undefined);setError('基准版本与目标版本相同，请选择两个不同版本进行对比。');return;}
  const token=run.current+1;
  run.current=token;
  setLoading(true);setError('');setNotice('');setDiff(undefined);
  const results=await Promise.allSettled([loadVersion({modelId,version:base}),loadVersion({modelId,version:target})]);
  if(!alive.current||token!==run.current)return;
  setLoading(false);
  const left=results[0],right=results[1];
  if(left.status==='rejected'){setError(failedRead(base,left.reason));return;}
  if(right.status==='rejected'){setError(failedRead(target,right.reason));return;}
  const baseRecord=left.value,targetRecord=right.value;
  if(!baseRecord){setError(`版本「${base}」的读取结果为空（空版本或接口返回 null），无法对比。请确认该版本仍存在后重试。`);return;}
  if(!targetRecord){setError(`版本「${target}」的读取结果为空（空版本或接口返回 null），无法对比。请确认该版本仍存在后重试。`);return;}
  const baseMismatch=mismatch(base,baseRecord),targetMismatch=mismatch(target,targetRecord);
  if(baseMismatch){setError(baseMismatch);return;}
  if(targetMismatch){setError(targetMismatch);return;}
  let computed:VersionDiff;
  try{computed=compareModelVersions(baseRecord,targetRecord);}
  catch(caught){setError(`无法对比版本：${modelError(caught)}`);return;}
  if(!alive.current||token!==run.current)return;
  setDiff(computed);
  setNotice(`对比完成：已读取基准版本 ${base} 与目标版本 ${target} 的定义。`);
 }

 return <section className="moo-modeling-panel moo-version-compare" aria-label="版本对比" aria-busy={loading}>
  <div className="moo-version-compare-heading">
   <div>
    <h2>版本对比</h2>
    <p className="moo-object-muted">选择同一本体的两个已保存版本，只读读取各自定义并计算对象类型、属性与关系的差异。对比不会修改模型，也不提供保存、发布或回滚操作。</p>
   </div>
   <span className="moo-version-compare-readonly">只读</span>
  </div>

  {directoryError?<div role="alert" className="model-error">版本目录读取失败：{directoryError} 无法选择可对比的版本，请先在上方版本记录中刷新目录。</div>
   :directoryBusy&&items.length===0?<p className="moo-object-muted" role="status">正在读取版本目录，加载后即可选择两个版本。</p>
   :items.length===0?<p className="moo-object-muted" role="status">当前页没有本体「{modelId||'（未确定）'}」的版本记录，无法选择两个版本进行对比。请在上方版本目录刷新或翻页后重试。</p>
   :items.length<2?<p className="moo-object-muted" role="status">当前页只有 1 个可对比版本（版本 {ordered[0].version}），至少需要两个版本才能对比。版本目录按本体与版本分页，请在上方目录翻页或刷新以加载另一个版本。</p>
   :<div className="moo-version-compare-body">
    <div className="moo-version-compare-controls">
     <label>基准版本
      <select name="version-compare-base" value={base} disabled={busy} onChange={event=>pick('base',event.target.value)}>
       <option value="">选择版本</option>
       {ordered.map(item=><option key={item.version} value={item.version}>版本 {item.version} · 修订 {item.revision} · {statusLabel(item.status)}{item.active?' · 当前生效':''}</option>)}
      </select>
     </label>
     <button type="button" onClick={swap} disabled={busy||base===''||target===''}>交换方向</button>
     <label>目标版本
      <select name="version-compare-target" value={target} disabled={busy} onChange={event=>pick('target',event.target.value)}>
       <option value="">选择版本</option>
       {ordered.map(item=><option key={item.version} value={item.version}>版本 {item.version} · 修订 {item.revision} · {statusLabel(item.status)}{item.active?' · 当前生效':''}</option>)}
      </select>
     </label>
     <button type="button" className="moo-version-compare-run" onClick={()=>{void compare();}} disabled={!canCompare}>{loading?'读取中…':'开始对比'}</button>
    </div>
    <p className="moo-object-muted">基准版本 → 目标版本：新增表示目标版本引入的定义，删除表示目标版本移除的定义。读取失败会明确报错，不会显示为空差异。</p>
    {loading?<p role="status" className="moo-object-muted">正在读取版本 {base} 与版本 {target} 的定义并计算差异…</p>:null}
    {error?<div role="alert" className="model-error">{error}</div>:null}
    {notice&&!error?<p role="status" className="moo-object-muted">{notice}</p>:null}
    {diff?diffView(diff):loading||error?null:<p className="moo-object-muted">选择两个不同版本后点击“开始对比”。</p>}
   </div>}
 </section>;
}
