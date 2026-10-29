import React,{useRef,useState} from 'react';
import type {DataService,RegisterParsedFilesInput} from '../../contracts/data.ts';
import type {RecognitionService,RecognitionTask} from '../../contracts/recognition.ts';
import type {OntologyService,OntologySnapshot} from '../../contracts/ontology.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {validateUpload} from '../ontology/recognition/review-state.ts';
import {dataNumber} from './DataAssetViews';

type Purpose='save'|'associate';
const steps=['选择文件','预览内容','数据用途','核对保存'];
const message=(error:unknown)=>error instanceof Error?error.message:'数据服务暂不可用。';

/** Upload a spreadsheet as saved data, preview it, then choose whether to associate it. */
export function DataAddWizard({service,recognition,ontology,onClose,onCompleted}:{service:DataService;recognition:RecognitionService;ontology:OntologyService;recoveryKey?:string;onClose:()=>void;onCompleted:(result:{assetIds:string[];purpose:Purpose})=>void}){
 const {Button,Modal}=useWorkbenchUI();
 const [step,setStep]=useState(0),[files,setFiles]=useState<File[]>([]),[task,setTask]=useState<RecognitionTask|null>(null),[model,setModel]=useState<OntologySnapshot|null>(null);
 const [selected,setSelected]=useState<RegisterParsedFilesInput['files']>([]),[purpose,setPurpose]=useState<Purpose>('save'),[preview,setPreview]=useState<{fileId:string;sheet:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[unknown,setUnknown]=useState(false),[result,setResult]=useState<string[]|null>(null);
 const uploadRequest=useRef<string|null>(null),registerRequest=useRef<string|null>(null),abort=useRef(new AbortController());
 const active=(task?.files??[]).filter(file=>file.status==='parsed');
 const chosen=selected.filter(file=>file.sheets.length||file.includeDocument);
 const totalRows=active.reduce((total,file)=>total+file.tables.filter(table=>selected.find(item=>item.fileId===file.id)?.sheets.includes(table.sheet)).reduce((sum,table)=>sum+(table.dataRowCount??table.rows.length),0),0);
 const previewFile=preview?active.find(file=>file.id===preview.fileId):active[0],previewTable=previewFile?previewFile.tables.find(table=>table.sheet===(preview?.sheet??previewFile.tables[0]?.sheet)):undefined;

 async function run(action:()=>Promise<void>){
  if(busy)return;setBusy(true);setError('');
  try{await action();}catch(reason){const failure=reason as {status?:number};setUnknown(Boolean(registerRequest.current)&&(!failure.status||failure.status>=500));setError(message(reason));}finally{setBusy(false);}
 }
 async function upload(){
  validateUpload(files);
  const signal=abort.current.signal;
  if(!uploadRequest.current)uploadRequest.current=crypto.randomUUID();
  const encoded=await Promise.all(files.map(async file=>{const bytes=new Uint8Array(await file.arrayBuffer());let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));return {name:file.name,base64:btoa(text)};}));
  const value=await recognition.create({entry:'upload',files:encoded,requestId:uploadRequest.current},signal);
  const snapshot=await ontology.load(signal);
  setTask(value);setModel(snapshot);uploadRequest.current=null;
  setSelected(value.files.filter(file=>file.status==='parsed').map(file=>({fileId:file.id,sheets:file.tables.map(table=>table.sheet),includeDocument:file.blocks.length>0})).filter(file=>file.sheets.length||file.includeDocument));
  const first=value.files.find(file=>file.tables.length);
  setPreview(first?{fileId:first.id,sheet:first.tables[0]!.sheet}:null);
  setStep(1);
 }
 async function register(){
  if(!task||!model)throw Error('请先上传并预览文件。');
  if(!chosen.length)throw Error('请至少选择一个工作表。');
  const signal=abort.current.signal;
  if(!registerRequest.current)registerRequest.current=crypto.randomUUID();
  const input:RegisterParsedFilesInput={requestId:registerRequest.current,taskId:task.id,taskRevision:task.revision,modelRevision:model.revision,files:chosen};
  const receipt=await service.register(input,signal);
  const assetIds=receipt.registered.flatMap(file=>file.assetIds);
  for(const id of assetIds){const detail=await service.get(id,signal);if(detail.asset.status!=='active')throw Error('数据资产读回不一致，无法确认保存结果。');}
  registerRequest.current=null;setResult(assetIds);setStep(4);
 }
 function toggle(fileId:string,sheet:string){
  setSelected(previous=>previous.map(file=>file.fileId===fileId?{...file,sheets:file.sheets.includes(sheet)?file.sheets.filter(value=>value!==sheet):[...file.sheets,sheet]}:file));
  setPreview({fileId,sheet});
 }
 function finish(kind:Purpose){if(result)onCompleted({assetIds:result,purpose:kind});}
 const footer=step===4?<><Button onClick={()=>finish('save')}>查看数据</Button>{purpose==='associate'&&<Button variant="primary" onClick={()=>finish('associate')}>继续关联业务对象</Button>}</>
  :<><Button onClick={onClose} disabled={busy}>{step===0?'取消':'稍后继续'}</Button><div className="moo-dc-wizard-actions">{step>0&&<Button variant="ghost" disabled={busy} onClick={()=>{setError('');setStep(step-1);}}>上一步</Button>}
   {step===0&&<Button variant="primary" disabled={busy||!files.length} onClick={()=>void run(upload)}>{busy?'正在读取并解析…':'预览内容'}</Button>}
   {step===1&&<Button variant="primary" disabled={busy||!chosen.length} onClick={()=>setStep(2)}>选择用途</Button>}
   {step===2&&<Button variant="primary" onClick={()=>setStep(3)}>核对保存</Button>}
   {step===3&&<Button variant="primary" disabled={busy} onClick={()=>void run(register)}>{busy?'正在保存…':unknown?'重试原保存请求':'确认保存'}</Button>}
  </div></>;

 return <Modal open title={step===4?'数据已保存':'添加数据'} closeLabel="关闭添加数据" description={step===4?'来源内容已可查看。':purpose==='associate'?'先看清数据，再决定是否关联业务对象。':'上传 Excel、CSV 或带文字的文档，先预览再保存。'} className="moo-data-modal moo-dc-wizard-modal" contentClassName="moo-data-modal-content" onClose={onClose}><section className="moo-dc-wizard" aria-label="添加数据">
  {step<4&&<ol className="moo-dc-stepper" aria-label="添加数据步骤">{steps.map((label,index)=><li key={label} className={index===step?'current':index<step?'done':''} aria-current={index===step?'step':undefined}><span>{index<step?'✓':index+1}</span><strong>{label}</strong></li>)}</ol>}
  {step===0&&<div className="moo-dc-wizard-body"><label className="moo-dc-upload"><strong>选择 Excel 或 CSV 文件</strong><span>支持 .xlsx、.csv、.docx 和可提取文字的 .pdf；最多 4 个文件，单个不超过 8 MiB</span><input type="file" aria-label="选择数据文件" accept=".xlsx,.csv,.docx,.pdf" multiple disabled={busy} onChange={event=>{setFiles(Array.from(event.target.files??[]));setError('');}}/></label>{files.length>0&&<p className="moo-data-muted">已选择 {files.length} 个文件：{files.map(file=>file.name).join('、')}</p>}</div>}
  {step===1&&<div className="moo-dc-wizard-body"><p className="moo-data-muted">逐个文件核对工作表与内容；未选的工作表不会保存。</p>{active.map(file=><fieldset key={file.id} className="moo-dc-sheet-picker"><legend>{file.name} · {file.status==='parsed'?'已解析':'未解析'}</legend>{file.tables.map(table=>{const item=selected.find(value=>value.fileId===file.id),on=Boolean(item?.sheets.includes(table.sheet));return <label key={table.sheet} className={on?'selected':''}><input type="checkbox" checked={on} onChange={()=>toggle(file.id,table.sheet)}/><span><strong>{table.sheet}</strong><small>{dataNumber(table.dataRowCount??table.rows.length)} 行 · {dataNumber(table.columns.length)} 个字段</small></span><button type="button" className="moo-dc-link" onClick={event=>{event.preventDefault();event.stopPropagation();setPreview({fileId:file.id,sheet:table.sheet});}}>预览</button></label>;})}{file.blocks.length>0&&<label><input type="checkbox" checked={Boolean(selected.find(value=>value.fileId===file.id)?.includeDocument)} onChange={event=>setSelected(previous=>previous.map(value=>value.fileId===file.id?{...value,includeDocument:event.target.checked}:value))}/><span><strong>文本资料</strong><small>已提取的段落可作为参考资料保存</small></span></label>}</fieldset>)}
   {previewTable&&<div className="moo-dc-preview"><header><strong>{previewTable.sheet}</strong><small>预览前 {Math.min(5,previewTable.rows.length)} 行 · 保存时使用全部 {dataNumber(previewTable.dataRowCount??previewTable.rows.length)} 行</small></header><div className="moo-data-table-scroll" tabIndex={0} aria-label="工作表内容预览"><table className="moo-data-table"><thead><tr>{previewTable.columns.map(column=><th key={column.column}>{column.name||('第 '+column.column+' 列')}</th>)}</tr></thead><tbody>{previewTable.rows.slice(0,5).map(row=><tr key={row.row}>{row.values.map((value,index)=><td key={index}>{value}</td>)}</tr>)}</tbody></table></div></div>}
  </div>}
  {step===2&&<div className="moo-dc-wizard-body"><fieldset className="moo-dc-purpose"><legend>这次准备如何使用？</legend><label className={purpose==='save'?'selected':''}><input type="radio" name="add-purpose" checked={purpose==='save'} onChange={()=>setPurpose('save')}/><span><strong>先保存并查看数据</strong><small>数据进入目录，业务对象保持原样；稍后可继续关联。</small></span></label><label className={purpose==='associate'?'selected':''}><input type="radio" name="add-purpose" checked={purpose==='associate'} onChange={()=>setPurpose('associate')}/><span><strong>保存后关联业务对象</strong><small>保存完成后继续选择已发布的业务类型，核对字段并明确确认。</small></span></label></fieldset><p className="moo-data-muted">业务含义与对象定义由本体中心管理；仅保存表格不要求先创建模型。</p></div>}
  {step===3&&<div className="moo-dc-wizard-body"><div className="moo-dc-summary"><strong>{files.map(file=>file.name).join('、')}</strong><span>{chosen.length} 个工作表 · 预计 {dataNumber(totalRows)} 条记录</span></div><dl className="moo-data-facts"><div><dt>本次结果</dt><dd>保存所选工作表，保留来源与原始记录</dd></div><div><dt>业务对象</dt><dd>{purpose==='associate'?'保存后继续核对字段并明确确认':'本次不变，可稍后关联'}</dd></div><div><dt>检查说明</dt><dd>保存后可在对象映射预检中核对业务字段与编号</dd></div></dl><p className="moo-data-muted">原始文件与解析证据保留；保存不会覆盖已有关联。</p></div>}
  {step===4&&<div className="moo-dc-wizard-body moo-dc-wizard-result"><h3>已保存 {dataNumber(result?.length??0)} 份数据</h3><p>{purpose==='associate'?'下一步核对字段并明确确认后生成业务对象。':'数据已进入目录，可随时查看或继续关联。'}</p></div>}
  {error&&<p role="alert" className="moo-data-error">{error}{unknown&&' 保存结果未知，请重试原请求并读回确认。'}</p>}
  {busy&&step<4&&<p role="status" className="moo-data-loading">正在读取或保存，请稍候…</p>}
  <div className="moo-dc-wizard-footer">{footer}</div>
 </section></Modal>;
}
