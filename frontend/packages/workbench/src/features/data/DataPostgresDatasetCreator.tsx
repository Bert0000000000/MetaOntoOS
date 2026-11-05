import React,{useEffect,useId,useRef,useState} from 'react';
import type {DataDatasetDetail,DataIntegrationService,DataPostgresSource,DataPostgresTable} from '../../contracts/data-integration.ts';
import {Field,useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {breakingContractMessage,integrationError} from './DataIntegrationViews';
import {DataConnectorCapabilities} from './DataConnectorCapabilities';
import {DataSloEditor,buildSloConfig,sloDraftFromConfig,type DataSloDraft} from './DataSloEditor';

function tablesOf(source:DataPostgresSource):DataPostgresTable[] {
  return Array.isArray(source.check?.tables)?source.check.tables:[];
}
function defaultTable(tables:DataPostgresTable[],detail?:DataDatasetDetail|null):number {
  const pinned=detail?.dataset.postgres;
  if(pinned){const index=tables.findIndex(table=>table.schema===pinned.schema&&table.name===pinned.table);if(index>=0)return index;}
  const keyed=tables.findIndex(table=>table.primaryKey.length>0);
  return keyed>=0?keyed:tables.length?0:-1;
}
function initialColumns(table:DataPostgresTable|undefined,detail?:DataDatasetDetail|null):{selected:string[];names:Record<string,string>} {
  if(detail?.dataset.postgres&&detail.dataset.postgres.table===table?.name){
    return {selected:detail.dataset.fields.map(field=>field.path.replace(/^\//,'')).filter(name=>Boolean(name)&&Boolean(table?.columns.some(column=>column.name===name))),names:Object.fromEntries(detail.dataset.fields.map(field=>[field.path.replace(/^\//,''),field.name]))};
  }
  return {selected:(table?.columns??[]).slice(0,50).map(column=>column.name),names:{}};
}

export function DataPostgresDatasetCreator({service,source,detail,canManage,onCreated,onClose}:{service:DataIntegrationService;source:DataPostgresSource;detail?:DataDatasetDetail;canManage:boolean;onCreated:(detail:DataDatasetDetail)=>void;onClose:()=>void}) {
  const {Button,Input,Modal}=useWorkbenchUI(),formId=useId();
  const tables=tablesOf(source);
  const [index,setIndex]=useState(()=>defaultTable(tables,detail)),[pageSize,setPageSize]=useState(()=>detail?.dataset.postgres?.pageSize??200);
  const table=tables[index];
  const [draft,setDraft]=useState(()=>initialColumns(table,detail));
  const [name,setName]=useState(()=>detail?.dataset.name??source.name+' · '+(table?.name??'数据')),[description,setDescription]=useState(()=>detail?.dataset.description??'');
  const [status,setStatus]=useState<'active'|'disabled'>(()=>detail?.dataset.status??'active');
  const [qualityPolicy,setQualityPolicy]=useState<'off'|'warn'|'block'>(()=>detail?.dataset.qualityPolicy??'off');
  const [partitionColumn,setPartitionColumn]=useState(()=>{
    const columnId=detail?.dataset.partitioning?.columnId;
    if(!columnId)return '';
    const ordinal=Number(columnId.slice('column-'.length));
    return detail?.dataset.fields[ordinal-1]?.path.replace(/^\//,'')??'';
  });
  const [sloDraft,setSloDraft]=useState<DataSloDraft>(()=>sloDraftFromConfig(detail?.dataset.slo));
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [breaking,setBreaking]=useState<{message:string;reason:string}|null>(null);
  const request=useRef<AbortController|null>(null),association=useRef<{signature:string;id:string}|null>(null);
  const sourceCurrent=source.check!==null&&source.check.revision===source.revision;
  useEffect(()=>()=>request.current?.abort(),[service,source.id,detail?.dataset.id]);
  function chooseTable(value:string){
    const next=tables[Number(value)];setIndex(Number(value));setDraft(initialColumns(next));setPartitionColumn('');setError('');
    if(!detail)setName(source.name+' · '+(next?.name??'数据'));
  }
  function toggle(column:string,checked:boolean){setDraft(v=>({...v,selected:checked?[...v.selected,column]:v.selected.filter(item=>item!==column)}));if(!checked&&partitionColumn===column)setPartitionColumn('');setError('');}
  function rename(column:string,value:string){setDraft(v=>({...v,names:{...v.names,[column]:value}}));}
  async function submit(approvalReason?:string){
    if(busy||!canManage)return;
    setBreaking(null);
    if(!sourceCurrent){setError('来源尚未通过当前修订的连接检查。请先在数据接入中重新检查数据库来源。');return;}
    if(!table){setError('请选择已发现的数据库表。');return;}
    if(!table.primaryKey.length){setError('来源表没有主键，无法保证有界分页的完整性；请先在来源建立主键。');return;}
    if(!name.trim()||name.trim().length>120||description.length>2000){setError('请填写 120 字以内的数据集名称，说明最多 2000 字。');return;}
    if(!draft.selected.length||draft.selected.length>50){setError('请选择 1–50 个字段。');return;}
    const fields=draft.selected.map(column=>({name:(draft.names[column]??column).trim(),path:'/'+column}));
    if(fields.some(field=>!field.name)||new Set(fields.map(field=>field.name)).size!==fields.length||new Set(fields.map(field=>field.path)).size!==fields.length){setError('字段名称不能为空或重复。');return;}
    if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>500){setError('每页行数须为一至五百。');return;}
    const slo=buildSloConfig(sloDraft);if(typeof slo==='string'){setError(slo);return;}
    let partitioning:{columnId:string;unit:'day'}|undefined;
    if(partitionColumn){
      const position=draft.selected.indexOf(partitionColumn),column=table.columns.find(item=>item.name===partitionColumn);
      if(position<0||!column){setError('分区列必须在所选字段中。');return;}
      if(!['date','timestamp','timestamptz'].includes(column.udtName)){setError('分区列必须是 date、timestamp 或 timestamptz 类型。');return;}
      partitioning={columnId:'column-'+(position+1),unit:'day'};
    }
    const input={name:name.trim(),description,sourceId:source.id,sourceRevision:source.revision,mode:'copy' as const,fields,status,qualityRules:detail?.dataset.qualityRules??[],qualityPolicy,...(partitioning?{partitioning}:{}),...(slo?{slo}:{}),postgres:{schema:table.schema,table:table.name,keyColumns:table.primaryKey,pageSize}};
    if(typeof service.createDataset!=='function'||detail&&typeof service.saveDataset!=='function'){setError('当前工作台未接入数据集服务。');return;}
    request.current?.abort();const abort=new AbortController();request.current=abort;setBusy(true);setError('');
    try{let result:DataDatasetDetail;if(detail)result=await service.saveDataset!(detail.dataset.id,{...input,...(approvalReason?{acknowledgeBreakingContract:true,contractApprovalReason:approvalReason}:{}),revision:detail.dataset.revision},abort.signal);else{const signature=JSON.stringify(input);if(association.current?.signature!==signature)association.current={signature,id:crypto.randomUUID()};result=await service.createDataset({...input,requestId:association.current.id},abort.signal);}if(!abort.signal.aborted)onCreated(result);}
    catch(reason){if(abort.signal.aborted)return;const breakingMessage=breakingContractMessage(reason);if(breakingMessage){setBreaking({message:breakingMessage,reason:approvalReason??''});setError('');}else setError(integrationError(reason));}
    finally{if(!abort.signal.aborted)setBusy(false);}
  }
  const close=()=>{request.current?.abort();onClose();};
  return <Modal open title={detail?'编辑数据库数据集':'从数据库表创建数据集'} closeLabel="关闭数据库数据集配置" description="只读取连接检查已发现的表与列；数据通过显式同步形成本地副本。" className="moo-data-modal moo-data-integration-modal" contentClassName="moo-data-modal-content" onClose={close} footer={<div className="moo-data-editor-actions"><Button onClick={close}>取消</Button><Button type="submit" form={formId} variant="primary" disabled={busy||!canManage}>{busy?'正在保存…':detail?'保存数据集':'创建数据集'}</Button></div>}>
    <form id={formId} className="moo-data-editor" onSubmit={event=>{event.preventDefault();void submit();}}>
      {!canManage&&<p role="alert" className="moo-data-error">当前账号可以查看数据库连接；创建和编辑数据集需要完整数据读写权限。</p>}
      {error&&<p role="alert" className="moo-data-error">{error}</p>}
      {breaking&&<div role="alert" className="moo-data-error"><p>{breaking.message}</p><p>确认后本次保存会写入新契约版本，并把批准时间与原因记录在版本中。</p><label>批准原因<textarea name="contract-approval-reason" rows={2} maxLength={240} value={breaking.reason} onChange={event=>setBreaking(value=>value?{...value,reason:event.target.value}:value)}/></label><Button type="button" variant="outline" disabled={busy||!breaking.reason.trim()||breaking.reason!==breaking.reason.trim()} onClick={()=>void submit(breaking.reason)}>确认破坏性变更</Button></div>}
      {!sourceCurrent&&<p role="alert" className="moo-data-error">来源修订 {source.revision} 尚未完成连接检查。请先在数据接入中检查连接并发现结构。</p>}
      <Field label="数据集名称"><Input name="pg-dataset-name" required maxLength={120} disabled={!canManage} value={name} onChange={event=>setName(event.target.value)}/></Field>
      <Field label="说明"><textarea name="pg-dataset-description" rows={2} maxLength={2000} disabled={!canManage} value={description} onChange={event=>setDescription(event.target.value)}/></Field>
      <div className="moo-data-form-grid">
        <Field label="数据库表" hint={detail?'已创建的数据集固定来源表；更换表请新建数据集。':undefined}><NativeSelect name="pg-dataset-table" required disabled={Boolean(detail)||!canManage} value={String(index)} onChange={event=>chooseTable(event.target.value)}><option value="-1">选择已发现的表</option>{tables.map((item,position)=><option key={item.schema+'.'+item.name} value={String(position)} disabled={!item.primaryKey.length}>{item.schema}.{item.name}{item.primaryKey.length?` · 主键 ${item.primaryKey.join(', ')}`:' · 无主键（不能建集）'}</option>)}</NativeSelect></Field>
        <Field label="每页行数" hint="1–500；单页结果上限 2 MiB。"><Input name="pg-dataset-page-size" type="number" min={1} max={500} disabled={!canManage} value={String(pageSize)} onChange={event=>setPageSize(Number(event.target.value))}/></Field>
      </div>
      <Field label="按天分区列" hint="仅 date / timestamp / timestamptz 列；启用后可为每天单独运行、读取与回填。关闭时行为与旧数据集完全一致。">
        <NativeSelect name="pg-dataset-partition" disabled={!canManage||Boolean(detail?.dataset.incremental)} value={partitionColumn} onChange={event=>setPartitionColumn(event.target.value)}>
          <option value="">关闭分区</option>
          {draft.selected.map(column=>{const item=table?.columns.find(value=>value.name===column);return item&&['date','timestamp','timestamptz'].includes(item.udtName)?<option key={column} value={column}>{column} · {item.dataType}</option>:null;})}
        </NativeSelect>
      </Field>
      {detail?.dataset.incremental&&<p className="moo-data-muted">增量同步数据集不能启用分区；请关闭增量后重新保存。</p>}
      {table&&!table.primaryKey.length&&<p role="alert" className="moo-data-error">该表没有主键，无法保证有界分页不漏行；请先在来源建立主键。</p>}
      {table&&<fieldset className="moo-data-fields"><legend>所选字段（{draft.selected.length}/50）</legend><p className="moo-data-muted">字段路径固定为单个来源列；读取只覆盖这里选择的列与主键。</p>{table.columns.map(column=><div className="moo-data-field-row" key={column.name}><label className="moo-data-inline"><input type="checkbox" aria-label={'选择字段 '+column.name} checked={draft.selected.includes(column.name)} disabled={!canManage} onChange={event=>toggle(column.name,event.target.checked)}/> {column.name} · {column.dataType}{column.primaryKey?' · 主键':''}</label><Field label="显示名称"><Input name={'pg-field-name-'+column.name} maxLength={120} disabled={!canManage||!draft.selected.includes(column.name)} value={draft.names[column.name]??column.name} onChange={event=>rename(column.name,event.target.value)}/></Field></div>)}</fieldset>}
      {detail&&<Field label="数据集状态"><NativeSelect name="pg-dataset-status" disabled={!canManage} value={status} onChange={event=>setStatus(event.target.value as 'active'|'disabled')}><option value="active">启用</option><option value="disabled">停用</option></NativeSelect></Field>}
      <Field label="质量策略" hint="block 会在同步创建前要求当前规则与结构有一次通过的评估；warn 只记录意图，off 不启用门禁。旧数据集默认 off。"><NativeSelect name="pg-dataset-quality-policy" disabled={!canManage} value={qualityPolicy} onChange={event=>setQualityPolicy(event.target.value as 'off'|'warn'|'block')}><option value="off">关闭（off）</option><option value="warn">提醒（warn，不阻断）</option><option value="block">阻断同步（block）</option></NativeSelect></Field>
      <DataSloEditor draft={sloDraft} onChange={setSloDraft} disabled={!canManage||busy}/>
      <DataConnectorCapabilities capability={source.capabilities} title="数据库读取能力"/>
      <p className="moo-data-muted">创建后到“获取与运行”显式同步；失败、取消或中断不会替换上一可用副本。数据库来源当前只支持同步副本。</p>
    </form>
  </Modal>;
}
