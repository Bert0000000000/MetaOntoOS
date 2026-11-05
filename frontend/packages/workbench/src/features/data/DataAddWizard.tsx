import React,{useEffect,useRef,useState} from 'react';
import type {DataService,RegisterParsedFilesInput} from '../../contracts/data.ts';
import type {DataHttpSource,DataIntegrationService,DataSourceInspection} from '../../contracts/data-integration.ts';
import type {RecognitionService,RecognitionTask} from '../../contracts/recognition.ts';
import type {OntologyKernelService} from '../../contracts/ontology-kernel.ts';
import {loadActiveKernelModel} from '../../services/ontology-kernel-active.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {validateUpload} from '../ontology/recognition/review-state.ts';
import {dataNumber} from './DataAssetViews';
import {IntegrationRows} from './DataIntegrationViews';

type Purpose='save'|'associate';
type Result={assetIds:string[];datasetIds:string[]};
const steps=['选择来源','预览内容','数据用途','核对保存'];
const message=(error:unknown)=>error instanceof Error?error.message:'数据服务暂不可用。';

/** Add saved data from files or an authorized connection, preview it, then choose its purpose. */
export function DataAddWizard({service,integration,recognition,kernel,initialSource='file',initialSourceId='',previousAssetId,onClose,onCompleted}:{service:DataService;integration?:DataIntegrationService;recognition:RecognitionService;kernel:OntologyKernelService;recoveryKey?:string;initialSource?:'file'|'http';initialSourceId?:string;previousAssetId?:string;onClose:()=>void;onCompleted:(result:Result&{purpose:Purpose})=>void}){
 const {Button,Modal}=useWorkbenchUI();
 const [source,setSource]=useState<'file'|'http'>(previousAssetId?'file':initialSource),[step,setStep]=useState(0),[files,setFiles]=useState<File[]>([]);
 const [task,setTask]=useState<RecognitionTask|null>(null),[modelRevision,setModelRevision]=useState<number|null>(null),[selected,setSelected]=useState<RegisterParsedFilesInput['files']>([],),[preview,setPreview]=useState<{fileId:string;sheet:string}|null>(null);
 const [sources,setSources]=useState<DataHttpSource[]>([]),[httpSourceId,setHttpSourceId]=useState(initialSourceId),[httpName,setHttpName]=useState(''),[httpMode,setHttpMode]=useState<'copy'|'live'>('copy'),[inspection,setInspection]=useState<{value?:DataSourceInspection;error?:string;busy:boolean}|null>(null);
 const [purpose,setPurpose]=useState<Purpose>('save'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[unknown,setUnknown]=useState(false),[result,setResult]=useState<Result|null>(null);
 const uploadRequest=useRef<string|null>(null),registerRequest=useRef<string|null>(null),datasetRequest=useRef<string|null>(null),abort=useRef(new AbortController());
 const active=(task?.files??[]).filter(file=>file.status==='parsed');
 const chosen=selected.filter(file=>file.sheets.length||file.includeDocument);
 const fileRows=active.reduce((total,file)=>total+file.tables.filter(table=>selected.find(item=>item.fileId===file.id)?.sheets.includes(table.sheet)).reduce((sum,table)=>sum+(table.dataRowCount??table.rows.length),0),0);
 const previewFile=preview?active.find(file=>file.id===preview.fileId):active[0],previewTable=previewFile?previewFile.tables.find(table=>table.sheet===(preview?.sheet??previewFile.tables[0]?.sheet)):undefined;
 const httpSource=sources.find(item=>item.id===httpSourceId);
 const ready=source==='file'?chosen.length>0:Boolean(inspection?.value&&httpName.trim());

 useEffect(()=>{if(!integration)return;const controller=new AbortController();void integration.sources(controller.signal).then(value=>{if(!controller.signal.aborted)setSources(value.items.filter(item=>item.status==='active'));},()=>{});return()=>controller.abort();},[integration]);
 useEffect(()=>()=>abort.current.abort(),[]);

 async function run(action:()=>Promise<void>){
  if(busy)return;setBusy(true);setError('');
  try{await action();}catch(reason){const failure=reason as {status?:number};const pending=Boolean(registerRequest.current||datasetRequest.current);setUnknown(pending&&(!failure.status||failure.status>=500));setError(message(reason));}finally{setBusy(false);}
 }
 async function upload(){
  validateUpload(files);
  const signal=abort.current.signal;
  if(!uploadRequest.current)uploadRequest.current=crypto.randomUUID();
  const encoded=await Promise.all(files.map(async file=>{const bytes=new Uint8Array(await file.arrayBuffer());let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));return {name:file.name,base64:btoa(text)};}));
  const value=await recognition.create({entry:'upload',files:encoded,requestId:uploadRequest.current},signal);
  // Phase 4: the wizard reads the kernel's active published model instead of the frozen legacy
  // snapshot. The registration CAS revision is the revision this recognition task was analysed
  // against; the backend still rejects it if the current model advanced meanwhile.
  await loadActiveKernelModel(kernel,signal);
  setTask(value);setModelRevision(value.targetModelRevision);uploadRequest.current=null;
  setSelected(value.files.filter(file=>file.status==='parsed').map(file=>({fileId:file.id,sheets:file.tables.map(table=>table.sheet),includeDocument:file.blocks.length>0})).filter(file=>file.sheets.length||file.includeDocument));
  const first=value.files.find(file=>file.tables.length);
  setPreview(first?{fileId:first.id,sheet:first.tables[0]!.sheet}:null);
  setStep(1);
 }
 async function inspect(){
  if(!integration||!httpSource)return;
  const value=await integration.inspectSource(httpSource.id,{revision:httpSource.revision},abort.current.signal);
  setInspection({value,busy:false});if(!httpName)setHttpName(httpSource.name);setStep(1);
 }
 async function register(){
  const signal=abort.current.signal;
  if(source==='file'){
   if(!task||modelRevision===null)throw Error('请先上传并预览文件。');
   if(!chosen.length)throw Error('请至少选择一个工作表。');
   if(!registerRequest.current)registerRequest.current=crypto.randomUUID();
   const receipt=await service.register({requestId:registerRequest.current,taskId:task.id,taskRevision:task.revision,modelRevision,files:chosen,...(previousAssetId?{previousAssetId}:{})},signal);
   const assetIds=receipt.registered.flatMap(file=>file.assetIds);
   for(const id of assetIds){const detail=await service.get(id,signal);if(detail.asset.status!=='active')throw Error('数据资产读回不一致，无法确认保存结果。');}
   registerRequest.current=null;setResult({assetIds,datasetIds:[]});setStep(4);return;
  }
  if(!integration||!httpSource||!inspection?.value)throw Error('请先检查并预览接口数据。');
  if(!datasetRequest.current)datasetRequest.current=crypto.randomUUID();
  const input={requestId:datasetRequest.current,name:httpName.trim(),description:'',sourceId:httpSource.id,sourceRevision:inspection.value.revision,mode:httpMode,fields:inspection.value.fields,status:'active' as const};
  const created=await integration.createDataset(input,signal);
  const readback=await integration.getDataset(created.dataset.id,signal);
  if(readback.dataset.name!==input.name||readback.dataset.status!=='active'||readback.dataset.sourceId!==httpSource.id)throw Error('数据集读回不一致，无法确认保存结果。');
  datasetRequest.current=null;setResult({assetIds:[],datasetIds:[created.dataset.id]});setStep(4);
 }
 function toggle(fileId:string,sheet:string){
  setSelected(previous=>previous.map(file=>file.fileId===fileId?{...file,sheets:file.sheets.includes(sheet)?file.sheets.filter(value=>value!==sheet):[...file.sheets,sheet]}:file));
  setPreview({fileId,sheet});
 }
 function finish(kind:Purpose){if(result)onCompleted({...result,purpose:kind});}
 const footer=step===4?<><Button onClick={()=>finish('save')}>查看数据</Button>{purpose==='associate'&&<Button variant="primary" onClick={()=>finish('associate')}>继续关联业务对象</Button>}</>
  :<><Button onClick={onClose} disabled={busy}>{step===0?'取消':'稍后继续'}</Button><div className="moo-dc-wizard-actions">{step>0&&<Button variant="ghost" disabled={busy} onClick={()=>{setError('');setStep(step-1);}}>上一步</Button>}
   {step===0&&source==='file'&&<Button variant="primary" disabled={busy||!files.length} onClick={()=>void run(upload)}>{busy?'正在读取并解析…':'预览内容'}</Button>}
   {step===0&&source==='http'&&<Button variant="primary" disabled={busy||!httpSource||inspection?.busy} onClick={()=>void run(inspect)}>{inspection?.busy?'正在检查…':'检查并预览'}</Button>}
   {step===1&&<Button variant="primary" disabled={busy||!ready} onClick={()=>setStep(2)}>选择用途</Button>}
   {step===2&&<Button variant="primary" onClick={()=>setStep(3)}>核对保存</Button>}
   {step===3&&<Button variant="primary" disabled={busy} onClick={()=>void run(register)}>{busy?'正在保存…':unknown?'重试原保存请求':'确认保存'}</Button>}
  </div></>;

 return <Modal open title={step===4?'数据已保存':'添加数据'} closeLabel="关闭添加数据" description={step===4?'来源内容已可查看。':previousAssetId?'保存为新内容版本，原版本与来源记录保留。':purpose==='associate'?'先看清数据，再决定是否关联业务对象。':'从文件或已授权连接添加数据，先预览再保存。'} className="moo-data-modal moo-dc-wizard-modal" contentClassName="moo-data-modal-content" onClose={onClose}><section className="moo-dc-wizard" aria-label="添加数据">
  {step<4&&<ol className="moo-dc-stepper" aria-label="添加数据步骤">{steps.map((label,index)=><li key={label} className={index===step?'current':index<step?'done':''} aria-current={index===step?'step':undefined}><span>{index<step?'✓':index+1}</span><strong>{label}</strong></li>)}</ol>}
  {step===0&&<div className="moo-dc-wizard-body">{previousAssetId&&<p className="moo-dc-version-note">正在为原数据保存新版本：请选择包含原工作表的新文件，旧版本会保留在更新记录中。</p>}
   <div className="moo-dc-source-choice">{[{id:'file' as const,title:'Excel / CSV 文件',text:'设备台账、业务清单等表格数据'},...(integration?[{id:'http' as const,title:'已授权的业务接口',text:'使用维护者配置好的读取范围'}]:[])].map(item=><button key={item.id} type="button" className={source===item.id?'selected':''} onClick={()=>{setSource(item.id);setError('');setInspection(null);}}><strong>{item.title}</strong><small>{item.text}</small></button>)}</div>
   {source==='file'?<><label className="moo-dc-upload"><strong>选择 Excel 或 CSV 文件</strong><span>支持 .xlsx、.csv、.docx 和可提取文字的 .pdf；最多 4 个文件，单个不超过 8 MiB</span><input type="file" aria-label="选择数据文件" accept=".xlsx,.csv,.docx,.pdf" multiple disabled={busy} onChange={event=>{setFiles(Array.from(event.target.files??[]));setError('');}}/></label>{files.length>0&&<p className="moo-data-muted">已选择 {files.length} 个文件：{files.map(file=>file.name).join('、')}</p>}</>
    :<><label className="moo-dc-http-source">业务连接<select name="add-source" value={httpSourceId} onChange={event=>{setHttpSourceId(event.target.value);setInspection(null);}}><option value="">选择已批准的连接</option>{sources.map(item=><option key={item.id} value={item.id}>{item.name} · {item.config.method}</option>)}</select></label>{!sources.length&&<p className="moo-data-muted">还没有启用的接口连接。请先在数据接入中登记并检查连接。</p>}<p className="moo-data-muted">检查会读取有限样本，不创建数据集；保存时按本次检查范围建立数据集。</p></>}
   {inspection?.error&&<p role="alert" className="moo-data-error">{inspection.error}</p>}
   {inspection?.value&&<p role="status" className="moo-data-notice">检查成功 · 修订 {inspection.value.revision} · 样本 {inspection.value.sampleCount} 条 · {inspection.value.fields.length} 个字段</p>}
   {source==='http'&&inspection?.value&&inspection.value.sampleCount>0&&<IntegrationRows columns={inspection.value.columns} rows={inspection.value.rows} caption="接口样本" empty="接口检查成功；范围内没有记录。"/>}
  </div>}
  {step===1&&<div className="moo-dc-wizard-body">
   {source==='file'?<><p className="moo-data-muted">逐个文件核对工作表与内容；未选的工作表不会保存。</p>{active.map(file=><fieldset key={file.id} className="moo-dc-sheet-picker"><legend>{file.name} · {file.status==='parsed'?'已解析':'未解析'}</legend>{file.tables.map(table=>{const item=selected.find(value=>value.fileId===file.id),on=Boolean(item?.sheets.includes(table.sheet));return <label key={table.sheet} className={on?'selected':''}><input type="checkbox" checked={on} onChange={()=>toggle(file.id,table.sheet)}/><span><strong>{table.sheet}</strong><small>{dataNumber(table.dataRowCount??table.rows.length)} 行 · {dataNumber(table.columns.length)} 个字段</small></span><button type="button" className="moo-dc-link" onClick={event=>{event.preventDefault();event.stopPropagation();setPreview({fileId:file.id,sheet:table.sheet});}}>预览</button></label>;})}{file.blocks.length>0&&<label><input type="checkbox" checked={Boolean(selected.find(value=>value.fileId===file.id)?.includeDocument)} onChange={event=>setSelected(previous=>previous.map(value=>value.fileId===file.id?{...value,includeDocument:event.target.checked}:value))}/><span><strong>文本资料</strong><small>已提取的段落可作为参考资料保存</small></span></label>}</fieldset>)}
    {previewTable&&<div className="moo-dc-preview"><header><strong>{previewTable.sheet}</strong><small>预览前 {Math.min(5,previewTable.rows.length)} 行 · 保存时使用全部 {dataNumber(previewTable.dataRowCount??previewTable.rows.length)} 行</small></header><div className="moo-data-table-scroll" tabIndex={0} aria-label="工作表内容预览"><table className="moo-data-table"><thead><tr>{previewTable.columns.map(column=><th key={column.column}>{column.name||('第 '+column.column+' 列')}</th>)}</tr></thead><tbody>{previewTable.rows.slice(0,5).map(row=><tr key={row.row}>{row.values.map((value,index)=><td key={index}>{value}</td>)}</tr>)}</tbody></table></div></div>}</>
    :<>{inspection?.value?<><div className="moo-dc-preview"><header><strong>{httpSource?.name}</strong><small>样本 {inspection.value.sampleCount} 条 · {inspection.value.fields.length} 个字段 · 检查修订 {inspection.value.revision}</small></header><IntegrationRows columns={inspection.value.columns} rows={inspection.value.rows} caption="接口样本" empty="接口检查成功；配置范围内没有记录，仍可保存空数据集。"/></div><label>数据名称<input name="add-dataset-name" maxLength={120} value={httpName} onChange={event=>setHttpName(event.target.value)} placeholder="例如：采购订单明细"/></label><label>读取方式<select name="add-mode" value={httpMode} onChange={event=>setHttpMode(event.target.value as 'copy'|'live')}><option value="copy">同步副本 · 每次取得完整快照</option><option value="live">按需读取 · 查询时读取快照</option></select></label></>:<p role="status">请先在上一步检查连接。</p>}</>}
  </div>}
  {step===2&&<div className="moo-dc-wizard-body"><fieldset className="moo-dc-purpose"><legend>这次准备如何使用？</legend><label className={purpose==='save'?'selected':''}><input type="radio" name="add-purpose" checked={purpose==='save'} onChange={()=>setPurpose('save')}/><span><strong>先保存并查看数据</strong><small>数据进入目录，业务对象保持原样；稍后可继续关联。</small></span></label><label className={purpose==='associate'?'selected':''}><input type="radio" name="add-purpose" checked={purpose==='associate'} onChange={()=>setPurpose('associate')}/><span><strong>保存后关联业务对象</strong><small>保存完成后继续选择已发布的业务类型，核对字段并明确确认。</small></span></label></fieldset><p className="moo-data-muted">业务含义与对象定义由本体中心管理；仅保存数据不要求先创建模型。</p></div>}
  {step===3&&<div className="moo-dc-wizard-body"><div className="moo-dc-summary"><strong>{source==='file'?files.map(file=>file.name).join('、'):`${httpName||'未命名数据集'} · ${httpSource?.name??''}`}</strong><span>{source==='file'?`${chosen.length} 个工作表 · 预计 ${dataNumber(fileRows)} 条记录`:`${httpMode==='copy'?'同步副本':'按需读取'} · 本次检查样本 ${dataNumber(inspection?.value?.sampleCount??0)} 条`}</span></div><dl className="moo-data-facts"><div><dt>本次结果</dt><dd>{source==='file'?'保存所选工作表，保留来源与原始记录':'建立数据集，按来源读取范围保存'}</dd></div><div><dt>业务对象</dt><dd>{purpose==='associate'?'保存后继续核对字段并明确确认':'本次不变，可稍后关联'}</dd></div><div><dt>检查说明</dt><dd>保存后可在对象映射预检中核对业务字段与编号</dd></div></dl><p className="moo-data-muted">原始文件或接口证据保留；保存不会覆盖已有关联。</p></div>}
  {step===4&&<div className="moo-dc-wizard-body moo-dc-wizard-result"><h3>已保存 {dataNumber(result?.assetIds.length||result?.datasetIds.length||0)} 份数据</h3><p>{purpose==='associate'?'下一步核对字段并明确确认后生成业务对象。':'数据已进入目录，可随时查看或继续关联。'}</p></div>}
  {error&&<p role="alert" className="moo-data-error">{error}{unknown&&' 保存结果未知，请重试原请求并读回确认。'}</p>}
  {busy&&step<4&&<p role="status" className="moo-data-loading">正在读取或保存，请稍候…</p>}
  <div className="moo-dc-wizard-footer">{footer}</div>
 </section></Modal>;
}
