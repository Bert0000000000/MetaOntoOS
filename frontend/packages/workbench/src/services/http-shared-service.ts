import {dshFeatures,type SharedService,type SharedSnapshot,type SharedCommand,type AccessRequest,type DshRuntimeStatus,type DshVersionStatus,type DshUpdateStatus,type DshUpdateResult,type DshUpdateTarget} from '../contracts/shared.ts';
export class SharedServiceError extends Error {
  readonly status:number;readonly code:string;
  constructor(message:string,status=503,code='UNAVAILABLE'){super(message);this.name='SharedServiceError';this.status=status;this.code=code;}
}
export function createHttpSharedService(options:{fetch?:typeof fetch}={}):SharedService {
  const transport=options.fetch??globalThis.fetch.bind(globalThis),base='/metaontoos-platform/shared-api';
  async function request<T>(path:string,input?:unknown,signal?:AbortSignal,root=base):Promise<T> {
    let response:Response;
    try{response=await transport(root+path,{method:input===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',signal,headers:input===undefined?{Accept:'application/json'}:{Accept:'application/json','Content-Type':'application/json'},...(input===undefined?{}:{body:JSON.stringify(input)})});}
    catch(error){if(signal?.aborted)throw error;throw new SharedServiceError('无法连接共享配置服务，当前输入仍保留。');}
    let value:unknown;try{value=await response.json();}catch{throw new SharedServiceError('共享配置服务响应无效，当前输入仍保留。',502);}
    if(!response.ok){const error=value as {message?:string;code?:string};throw new SharedServiceError(typeof error?.message==='string'?error.message:'配置操作失败，当前输入仍保留。',response.status,error?.code??'REQUEST_FAILED');}
    return value as T;
  }
  async function snapshot(path:string,command?:SharedCommand,signal?:AbortSignal):Promise<SharedSnapshot> {
    const result=await request<SharedSnapshot>(path,command,signal);
    const brand=result?.state?.brand;
    const brandSettings=(value:unknown)=>{const item=value as Record<string,unknown>|null;return Boolean(item&&typeof item.platformName==='string'&&item.platformName.trim().length>0&&typeof item.headline==='string'&&item.headline.trim().length>0&&typeof item.badge==='string'&&typeof item.iconSvg==='string'&&typeof item.wordmarkSvg==='string');};
    if(!result?.state||result.state.schemaVersion!==1||!Number.isSafeInteger(result.state.revision)||!Array.isArray(result.state.members)||typeof result.canManage!=='boolean')throw new SharedServiceError('共享配置服务响应无效。',502);
    if(!brand||!Number.isSafeInteger(brand.version)||brand.version<0||!brandSettings(brand.draft)||!(brand.effective===null||brandSettings(brand.effective)))throw new SharedServiceError('共享配置品牌响应无效。',502);
    return result;
  }
  async function dshRuntime(signal?:AbortSignal):Promise<DshRuntimeStatus> {
    const value=await request<DshRuntimeStatus>('/dsh-runtime',undefined,signal,'/metaontoos-platform');
    const version=(v:unknown)=>v===null||(Number.isSafeInteger(v)&&Number(v)>=0);
    const time=(v:unknown)=>v===null||(typeof v==='string'&&Number.isFinite(Date.parse(v)));
    if(!value||!['not-connected','applying','applied','error'].includes(value.status)||value.scope!=='new-sessions'
      ||!version(value.publishedVersion)||!version(value.appliedVersion)||!time(value.checkedAt)||!time(value.appliedAt)||typeof value.message!=='string'
      ||(value.flags!==null&&(!value.flags||!dshFeatures.every(f=>typeof value.flags?.[f.id]==='boolean')))
      ||!Array.isArray(value.features)||!value.features.every(f=>f&&dshFeatures.some(x=>x.id===f.id)&&value.features.filter(x=>x?.id===f.id).length===1&&Array.isArray(f.availableIn)&&f.availableIn.every(id=>typeof id==='string')&&typeof f.detail==='string')
      ||(value.status==='applied'&&(value.flags===null||value.appliedVersion===null||value.appliedVersion!==value.publishedVersion||value.features.length!==dshFeatures.length)))throw new SharedServiceError('dsh 运行状态响应无效，草稿仍保留。',502);
    return value;
  }
  function dshVersion(value:unknown):DshVersionStatus {
    const item=value as DshVersionStatus|null;
    const versionText=(v:unknown)=>typeof v==='string'&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(v);
    const time=(v:unknown)=>v===null||(typeof v==='string'&&Number.isFinite(Date.parse(v)));
    const tag=(v:unknown)=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,31}$/.test(v);
    if(!item||typeof item.current!=='string'||!item.current.trim()||item.packageName!=='@deepseek-ai/dsh'||item.registry!=='npm'
      ||!['unchecked','checking','current','update-available','error'].includes(item.status)
      ||!['saved','pending','failed','unavailable'].includes(item.persistence)
      ||!(item.updatedAt===null||time(item.updatedAt))||item.persistence==='saved'&&item.updatedAt===null
      ||!time(item.checkedAt)||typeof item.message!=='string'||item.message.length>500
      ||!(item.error===null||typeof item.error==='string'&&item.error.length<=500)
      ||typeof item.updateAvailable!=='boolean'
      ||!item.autoCheck||typeof item.autoCheck.enabled!=='boolean'||!Number.isSafeInteger(item.autoCheck.intervalMinutes)||item.autoCheck.intervalMinutes<1||item.autoCheck.intervalMinutes>10080||!time(item.autoCheck.nextCheckAt)
      ||!Array.isArray(item.official)||item.official.length>10
      ||!(item.recommended===null||Boolean(item.recommended&&tag(item.recommended.tag)&&versionText(item.recommended.version)))
      ||item.status==='update-available'&&!item.updateAvailable||item.status==='current'&&item.updateAvailable)throw new SharedServiceError('dsh 版本状态响应无效。',502);
    const tags=new Set<string>();
    for(const channel of item.official){
      if(!channel||!tag(channel.tag)||tags.has(channel.tag)||!versionText(channel.version))throw new SharedServiceError('dsh 版本状态响应无效。',502);
      tags.add(channel.tag);
    }
    return item;
  }
  async function versionStatus(path:string,signal?:AbortSignal):Promise<DshVersionStatus> {
    return dshVersion(await request(path,undefined,signal,'/metaontoos-platform'));
  }
  async function setDshAutoCheck(input:{autoCheck:boolean}):Promise<DshVersionStatus> {
    if(!input||typeof input.autoCheck!=='boolean')throw new SharedServiceError('自动检查设置无效。',422,'INVALID_INPUT');
    return dshVersion(await request('/dsh-version',input,undefined,'/metaontoos-platform'));
  }
  function updateTarget(value:unknown):DshUpdateTarget {
    const item=value as Partial<DshUpdateTarget>|null;
    const versionText=(v:unknown)=>typeof v==='string'&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(v);
    if(!item||!versionText(item.version)||typeof item.tag!=='string'||!item.tag.length||item.tag.length>120||typeof item.imageId!=='string'||!/^sha256:[a-f0-9]{64}$/.test(item.imageId))throw new SharedServiceError('dsh 更新镜像响应无效。',502);
    return item as DshUpdateTarget;
  }
  function dshUpdateStatus(value:unknown):DshUpdateStatus {
    const item=value as Partial<DshUpdateStatus>|null,target=item?.target===null?null:updateTarget(item?.target);
    if(!item||typeof item.currentImage!=='string'||!/^sha256:[a-f0-9]{64}$/.test(item.currentImage)||typeof item.available!=='boolean'||typeof item.current!=='boolean'||typeof item.message!=='string'||item.message.length>300
      ||item.current&&(!target||target.imageId!==item.currentImage)||item.available&&(!target||target.imageId===item.currentImage)||Boolean(target)&&!item.available&&!item.current||!target&&(item.available||item.current))throw new SharedServiceError('dsh 更新状态响应无效。',502);
    return {currentImage:item.currentImage as string,target,available:item.available as boolean,current:item.current as boolean,message:item.message as string};
  }
  function dshUpdateResult(value:unknown):DshUpdateResult {
    const item=value as Partial<DshUpdateResult>|null,target=updateTarget(item);
    if(!item||!['updated','current'].includes(String(item.status)))throw new SharedServiceError('dsh 更新结果响应无效。',502);
    return {...target,status:item.status as 'updated'|'current'};
  }
  return {
    dshRuntime,
    dshVersion:signal=>versionStatus('/dsh-version',signal),
    checkDshVersion:signal=>versionStatus('/dsh-version?check=1',signal),
    setDshAutoCheck,
    dshUpdateStatus:(version,signal)=>request('/dsh-update?version='+encodeURIComponent(version),undefined,signal,'/metaontoos-platform').then(dshUpdateStatus),
    applyDshUpdate:version=>request('/dsh-update',{version},undefined,'/metaontoos-platform').then(dshUpdateResult),
    load:signal=>snapshot('/state',undefined,signal),
    command:command=>snapshot('/commands',command),
    evaluate:(input:AccessRequest)=>request('/evaluate',input),
    credentialCheck:input=>request('/credentials/check',input),
    history:signal=>request('/history',undefined,signal),
  };
}
