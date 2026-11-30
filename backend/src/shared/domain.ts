import {randomUUID} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import {brandDefaults,dshFeatures,type BrandSettings,type SharedState,type SharedCommand,type SharedAction,type Principal,type AccessRequest,type AccessDecision,type Grant,type PublicSettings,type Centre,type Versioned,type DshVersionRecord} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
const actions:SharedAction[]=['read','write','publish','manage'];
const centres:Centre[]=['SHARED','ONTO','DATA','AI','APP'];
function fail(message:string):never {throw new DomainError(message);}
const denied=(message='当前身份没有共享配置管理权限。'):never=>{throw new DomainError(message,403,'FORBIDDEN');};
const conflict=():never=>{throw new DomainError('修订已变化，请重新读取并核对当前输入。',409,'REVISION_CONFLICT');};
const text=(v:unknown,label:string,max=100):string=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max?v.trim():fail(`${label}必填且不超过${max}字。`);
const idValue=(v:unknown):string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v)?v:fail('标识仅允许字母、数字、下划线和短横线，最多100位。');
const number=(v:unknown,min:number,max:number,label:string,integer=true):number=>typeof v==='number'&&Number.isFinite(v)&&(!integer||Number.isSafeInteger(v))&&v>=min&&v<=max?v:fail(`${label}必须在${min}至${max}范围内。`);
const status=(v:unknown):'active'|'disabled'=>v==='active'||v==='disabled'?v:fail('状态无效。');
function object(v:unknown):Record<string,unknown> {if(!v||typeof v!=='object'||Array.isArray(v))fail('配置内容无效。');return v as Record<string,unknown>;}
const versionText=(v:unknown):v is string=>typeof v==='string'&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(v);
const dateText=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const versionTag=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,31}$/.test(v);
function channelValue(v:unknown):{tag:string;version:string}|null {
  if(!v||typeof v!=='object'||Array.isArray(v))return null;
  const item=v as Record<string,unknown>;
  return versionTag(item.tag)&&versionText(item.version)?{tag:item.tag,version:item.version}:null;
}
/** Trusted host writes only; reject malformed or impossible persisted version records. */
export function dshVersionRecord(value:unknown):DshVersionRecord {
  const input=object(value),allowed=['current','status','checkedAt','official','recommended','updateAvailable','message','error','autoCheck','updatedAt'];
  if(Object.keys(input).some(key=>!allowed.includes(key)))fail('dsh 版本记录格式无效。');
  const current=text(input.current,'dsh 运行版本',100);
  if(!['unchecked','checking','current','update-available','error'].includes(String(input.status)))fail('dsh 版本状态无效。');
  if(!(input.checkedAt===null||dateText(input.checkedAt)))fail('dsh 检查时间无效。');
  if(!Array.isArray(input.official)||input.official.length>10)fail('dsh 官方版本列表无效。');
  const official:{tag:string;version:string}[]=[];
  for(const item of input.official){const parsed=channelValue(item);if(!parsed)fail('dsh 官方版本条目无效。');official.push(parsed);}
  if(new Set(official.map(item=>item.tag)).size!==official.length)fail('dsh 官方版本通道重复。');
  const recommended=input.recommended===null?null:channelValue(input.recommended);
  if(input.recommended!==null&&!recommended)fail('dsh 建议版本无效。');
  if(typeof input.updateAvailable!=='boolean'||typeof input.message!=='string'||input.message.length>500||!(input.error===null||typeof input.error==='string'&&input.error.length<=500))fail('dsh 版本说明无效。');
  const auto=object(input.autoCheck);
  if(Object.keys(auto).some(key=>!['enabled','intervalMinutes','nextCheckAt'].includes(key))||typeof auto.enabled!=='boolean'||!Number.isSafeInteger(auto.intervalMinutes)||(auto.intervalMinutes as number)<1||(auto.intervalMinutes as number)>10080||!(auto.nextCheckAt===null||dateText(auto.nextCheckAt)))fail('dsh 自动检查设置无效。');
  if(!dateText(input.updatedAt))fail('dsh 版本保存时间无效。');
  const status=input.status as DshVersionRecord['status'];
  if(status==='update-available'&&!input.updateAvailable||status==='current'&&input.updateAvailable)fail('dsh 版本状态与更新结果不一致。');
  return {current,status,checkedAt:input.checkedAt as string|null,official,recommended,updateAvailable:input.updateAvailable,message:input.message,error:input.error as string|null,autoCheck:{enabled:auto.enabled,intervalMinutes:auto.intervalMinutes as number,nextCheckAt:auto.nextCheckAt as string|null},updatedAt:input.updatedAt};
}
function refs(v:unknown,items:{id:string}[],label='引用'):string[] {if(!Array.isArray(v)||v.length>500||v.some(id=>typeof id!=='string'||!items.some(item=>item.id===id)))fail(`${label}不存在，请重新核对。`);return [...new Set(v)] as string[];}
function find<T extends {id:string}>(items:T[],id:unknown):T {return items.find(item=>item.id===id)??fail('记录不存在，请重新读取。');}
function upsert<T extends {id:string}>(items:T[],value:T):void {const i=items.findIndex(item=>item.id===value.id);if(i<0){if(items.length>=1000)fail('配置数量超过允许范围。');items.push(value);}else items[i]=value;}
function remove<T extends {id:string}>(items:T[],id:unknown):void {items.splice(items.indexOf(find(items,id)),1);}
function versioned<T>(value:T):Versioned<T> {return {draft:structuredClone(value),effective:structuredClone(value),version:1};}
function publish<T>(item:Versioned<T>):void {item.effective=structuredClone(item.draft);item.version++;}
function normalizedBrand(value:unknown):Versioned<BrandSettings> {
  const item=value&&typeof value==='object'&&!Array.isArray(value)?value as Partial<Versioned<BrandSettings>>:null;
  const setting=(candidate:unknown):BrandSettings=>{const input=candidate&&typeof candidate==='object'&&!Array.isArray(candidate)?candidate as Partial<BrandSettings>:{};return {
    platformName:typeof input.platformName==='string'&&input.platformName.trim()?input.platformName.trim():brandDefaults.platformName,
    headline:typeof input.headline==='string'&&input.headline.trim()?input.headline.trim():brandDefaults.headline,
    badge:typeof input.badge==='string'?input.badge.trim():brandDefaults.badge,
    iconSvg:typeof input.iconSvg==='string'?input.iconSvg:brandDefaults.iconSvg,
    wordmarkSvg:typeof input.wordmarkSvg==='string'?input.wordmarkSvg:brandDefaults.wordmarkSvg};};
  if(!item)return versioned(brandDefaults);
  return {draft:setting(item.draft),effective:item.effective===null?null:setting(item.effective),version:Number.isSafeInteger(item.version)&&Number(item.version)>=0?Number(item.version):1};
}
/** Read old workspaces without rewriting them; the next command persists the normalized block. */
export function normalizeSharedState(state:SharedState):SharedState {
  const next=state.brand?state:{...state,brand:normalizedBrand(undefined)};
  return {...next,resources:[...next.resources,...(!next.resources.some(resource=>resource.id==='data')?[{id:'data',name:'数据资产',centre:'DATA' as const,kind:'configuration' as const}]:[]),...(!next.resources.some(resource=>resource.id==='application')?[{id:'application',name:'应用业务执行',centre:'APP' as const,kind:'business' as const}]:[]),...(!next.resources.some(resource=>resource.id==='knowledge')?[{id:'knowledge',name:'知识库',centre:'AI' as const,kind:'configuration' as const}]:[])]};
}
export function initialSharedState(operatorId:string):SharedState {
  const flags=Object.fromEntries(dshFeatures.map(f=>[f.id,!['agentTeams','mcp','sessionLog'].includes(f.id)])) as SharedState['dsh']['draft'];
  return {schemaVersion:1,revision:0,updatedAt:new Date().toISOString(),
    members:[{id:operatorId,name:'工作台操作员',kind:'human',email:'',status:'active',roleIds:['administrator'],delegateId:''}],groups:[],
    resources:[{id:'shared',name:'共享配置',centre:'SHARED',kind:'configuration'},{id:'ontology',name:'本体定义',centre:'ONTO',kind:'configuration'},{id:'ai',name:'AI资源',centre:'AI',kind:'configuration'},{id:'data',name:'数据资产',centre:'DATA',kind:'configuration'},{id:'application',name:'应用业务执行',centre:'APP',kind:'business'},{id:'knowledge',name:'知识库',centre:'AI',kind:'configuration'}],
    roles:[{id:'administrator',name:'平台管理员',status:'active',builtin:true,...versioned({grants:[{resourceId:'*',actions,effect:'allow' as const,recordScope:'all' as const,hiddenFields:[]}]})}],policies:[],credentials:[],retiredCredentialIds:[],
    identity:versioned({sessionMinutes:120}),settings:{...versioned({platformName:'MetaOntoOS',timezone:'Asia/Shanghai',language:'zh-CN' as const,concurrency:5,notification:'in-app' as const}),overrides:[],draftOverrides:[]},brand:normalizedBrand(undefined),dsh:versioned(flags)};
}
function activeRoles(s:SharedState,p:Principal) {const ids=new Set([...p.roleIds,...s.groups.filter(g=>g.memberIds.includes(p.id)).flatMap(g=>g.roleIds)]);return s.roles.filter(role=>role.status==='active'&&ids.has(role.id));}
function objectResourceId(id:string){return /^object:[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/.test(id);}
/** Whether a role grant explicitly targets one semantic object instead of the whole centre. */
export function hasObjectGrant(s:SharedState,subjectId:string,objectId:string):boolean {
 const principal=s.members.find(x=>x.id===subjectId&&x.status==='active');
 if(!principal)return false;
 const resourceId=`object:${objectId}`;
 return activeRoles(s,principal).some(role=>(role.effective?.grants??[]).some(grant=>
  grant.resourceId===resourceId&&(grant.actions.includes('read')||grant.actions.includes('write'))));
}
/** A relation is readable when the caller is object-scoped; its participants are re-checked individually. */
export function hasAnyObjectGrant(s:SharedState,subjectId:string):boolean {
 const principal=s.members.find(x=>x.id===subjectId&&x.status==='active');
 if(!principal)return false;
 return activeRoles(s,principal).some(role=>(role.effective?.grants??[]).some(grant=>
  grant.resourceId.startsWith('object:')&&(grant.actions.includes('read')||grant.actions.includes('write'))));
}
function access(s:SharedState,p:Principal,r:AccessRequest,ownerId:string):AccessDecision {
  const roles=activeRoles(s,p),grants=roles.flatMap(role=>role.effective?.grants??[]).filter(g=>(g.resourceId==='*'||g.resourceId===r.resourceId)&&g.actions.includes(r.action as SharedAction));
  const base={roles:roles.map(x=>x.name),scope:'none' as const,hiddenFields:[]};
  if(grants.some(g=>g.effect==='deny'&&(g.recordScope==='all'||r.ownerId===ownerId)))return {...base,decision:'deny',access:false,reason:'匹配显式拒绝规则。'};
  const allowed=grants.filter(g=>g.effect==='allow'&&(g.recordScope==='all'||r.ownerId===ownerId));
  if(!allowed.length)return {...base,decision:'deny',access:false,reason:'资源、动作或记录范围没有有效授权。'};
  return {decision:'allow',access:true,reason:'访问授权通过。',roles:base.roles,scope:allowed.some(g=>g.recordScope==='all')?'all':'own',hiddenFields:[...new Set(allowed.flatMap(g=>g.hiddenFields))]};
}
export function evaluateAccess(s:SharedState,r:AccessRequest,execution=true):AccessDecision {
  const deny=(reason:string):AccessDecision=>({decision:'deny',access:false,reason,roles:[],scope:'none',hiddenFields:[]});
  if(!r||!actions.includes(r.action as SharedAction)||!(s.resources.some(x=>x.id===r.resourceId)||objectResourceId(r.resourceId)))return deny('资源或动作未登记。');
  const principal=s.members.find(x=>x.id===r.subjectId&&x.status==='active');if(!principal)return deny('身份不存在或已停用。');
  const age=r.sessionAgeMinutes??0;if(typeof age!=='number'||!Number.isFinite(age)||age<0||age>=(s.identity.effective?.sessionMinutes??0))return deny('身份会话已失效。');
  const delegate=principal.kind==='human'?undefined:s.members.find(x=>x.id===principal.delegateId&&x.kind==='human'&&x.status==='active');
  if(principal.kind!=='human'&&(!delegate||(r.delegateId!==undefined&&r.delegateId!==delegate.id)))return deny('执行身份需要有效且已绑定的人员委托人。');
  let result=access(s,principal,r,delegate?.id??principal.id);if(!result.access)return result;
  if(delegate){const other=access(s,delegate,r,delegate.id);if(!other.access)return {...other,reason:'委托人：'+other.reason};result={...result,roles:[...new Set([...result.roles,...other.roles])],scope:result.scope==='all'&&other.scope==='all'?'all':'own',hiddenFields:[...new Set([...result.hiddenFields,...other.hiddenFields])]};}
  if(!execution||r.action!=='write'||s.resources.find(x=>x.id===r.resourceId)?.kind!=='business')return result;
  if(typeof r.amount!=='number'||!Number.isFinite(r.amount)||r.amount<0)return {...result,decision:'deny',access:false,reason:'业务动作金额必须是非负有效数值。'};
  const matches=s.policies.filter(p=>p.status==='active'&&p.effective?.resourceId===r.resourceId);
  if(matches.length!==1)return {...result,decision:'deny',reason:'业务写操作需要唯一有效的执行策略。'};
  const policy=matches[0]!,p=policy.effective!;
  if(p.mode==='auto'&&r.amount<=p.maxAmount)return {...result,policyVersion:policy.version,reason:'满足预授权条件，实际执行仍由应用组织。'};
  const group=s.groups.find(x=>x.id===p.confirmGroupId),reviewers=s.members.filter(x=>x.kind==='human'&&x.status==='active'&&group?.memberIds.includes(x.id));
  if(!reviewers.length)return {...result,decision:'deny',policyVersion:policy.version,reason:'确认组没有有效人员。'};
  return {...result,decision:'confirm',policyVersion:policy.version,reviewers:reviewers.map(x=>x.name),validMinutes:p.validMinutes,reason:'需要应用组织本次人工确认。'};
}
export function assertSharedAccess(s:SharedState,subjectId:string,resourceId:string,action:SharedAction):void {const decision=evaluateAccess(s,{subjectId,resourceId,action},false);if(decision.decision!=='allow'||decision.scope!=='all'||decision.hiddenFields.length)denied('当前身份没有此操作的完整权限。');}
function settings(p:Record<string,unknown>):PublicSettings {
  const timezone=text(p.timezone,'时区');try{new Intl.DateTimeFormat('en-US',{timeZone:timezone});}catch{fail('时区无效。');}
  if(p.language!=='zh-CN'&&p.language!=='en-US')fail('语言无效。');if(p.notification!=='in-app'&&p.notification!=='none')fail('通知方式无效。');
  return {platformName:text(p.platformName,'平台名称'),timezone,language:p.language,notification:p.notification,concurrency:number(p.concurrency,1,100,'并发限额')};
}
function optionalText(v:unknown,label:string,max:number):string {
  if(v===undefined||v===null)return '';
  if(typeof v!=='string'||v.trim().length>max)fail(`${label}不超过${max}字。`);
  return v.trim();
}
function svgText(v:unknown,label:string):string {
  if(v===undefined||v===null||v==='')return '';
  if(typeof v!=='string'||v.length>512*1024)fail(`${label}必须是SVG且不超过512KB。`);
  const value=v.trim();
  if(!/^<svg(?:\s|>)/i.test(value))fail(`${label}必须是SVG。`);
  if(/<script\b|<foreignObject\b|\son[a-z]+\s*=|(?:xlink:)?href\s*=\s*["']https?:|url\(\s*["']?https?:|@import|javascript:/i.test(value))fail(`${label}包含不安全的脚本或外部引用。`);
  return value;
}
function brandSettings(p:Record<string,unknown>):BrandSettings {
  return {platformName:text(p.platformName,'品牌平台名称',40),headline:text(p.headline,'起始页标题',40),badge:optionalText(p.badge,'徽标文案',20),iconSvg:svgText(p.iconSvg,'图标SVG'),wordmarkSvg:svgText(p.wordmarkSvg,'文字标SVG')};
}
function grants(s:SharedState,value:unknown):Grant[] {
  if(!Array.isArray(value)||!value.length||value.length>100)fail('角色至少需要一项授权，最多100项。');
  return value.map(v=>{const g=object(v);if(!s.resources.some(x=>x.id===g.resourceId)&&!objectResourceId(String(g.resourceId)))fail('授权资源不存在。');
    if(!Array.isArray(g.actions)||!g.actions.length||g.actions.some(a=>!actions.includes(a)))fail('授权动作无效。');
    if(g.effect!=='allow'&&g.effect!=='deny')fail('授权效果无效。');if(g.recordScope!=='all'&&g.recordScope!=='own')fail('记录范围无效。');
    if(!Array.isArray(g.hiddenFields)||g.hiddenFields.length>100||g.hiddenFields.some(f=>typeof f!=='string'||(g.resourceId==='data'?f.length<1||f.length>200||/[\u0000-\u001f\u007f]/.test(f):!/^[A-Za-z][A-Za-z0-9_.]{0,99}$/.test(f))))fail('隐藏字段无效。');
    return {resourceId:g.resourceId as string,actions:[...new Set(g.actions)] as SharedAction[],effect:g.effect,recordScope:g.recordScope,hiddenFields:[...new Set(g.hiddenFields)] as string[]};});
}
const commandFields:Record<string,string[]>={
  'member-save':['id','name','kind','email','roleIds','delegateId'],'member-status':['id','status'],'member-delete':['id'],
  'group-save':['id','name','memberIds','roleIds'],'group-delete':['id'],'resource-save':['id','name','centre','kind'],'resource-delete':['id'],
  'role-save':['id','name','grants'],'role-publish':['id'],'role-status':['id','status'],'role-delete':['id'],
  'policy-save':['id','name','resourceId','mode','maxAmount','confirmGroupId','validMinutes'],'policy-publish':['id'],'policy-status':['id','status'],'policy-delete':['id'],
  'credential-save':['id','name','subjectIds','resourceIds'],'credential-rotate':['id'],'credential-revoke':['id'],'credential-delete':['id'],
  'identity-save':['sessionMinutes'],'identity-publish':[],'settings-save':['platformName','timezone','language','concurrency','notification'],'settings-publish':[],
  'brand-save':['platformName','headline','badge','iconSvg','wordmarkSvg'],'brand-publish':[],
  'override-save':['centre','key','value'],'override-delete':['centre','key'],'dsh-save':['id','enabled'],'dsh-publish':[],'dsh-rollback':[]
};
export function applySharedCommand(original:SharedState,actorId:string,command:SharedCommand):SharedState {
  assertSharedAccess(original,actorId,'shared','manage');
  if(!Number.isSafeInteger(command.revision)||command.revision!==original.revision)conflict();
  const p=object(command.payload);if(!Object.hasOwn(commandFields,command.action))fail('操作或配置字段无效。');const allowed=commandFields[command.action]!;if(Object.keys(p).some(k=>!allowed.includes(k)))fail('操作或配置字段无效。');
  const s=structuredClone(original),id=p.id===undefined?randomUUID():idValue(p.id),action=command.action;
  if(action==='member-save') {
    if(!['human','agent','service'].includes(String(p.kind)))fail('身份类型无效。');const old=s.members.find(x=>x.id===id),kind=p.kind as Principal['kind'];
    if(old?.kind==='human'&&kind!=='human'&&(s.members.some(x=>x.delegateId===id)||s.groups.some(x=>x.memberIds.includes(id))))fail('人员仍有委托或用户组引用，不能改变身份类型。');
    const email=typeof p.email==='string'?p.email.trim().toLowerCase():'';
    if(email&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||s.members.some(x=>x.id!==id&&x.email===email)))fail('邮箱格式无效或重复。');
    const delegateId=kind==='human'?'':typeof p.delegateId==='string'?p.delegateId:'';
    if(kind!=='human'&&(delegateId===id||!s.members.some(x=>x.id===delegateId&&x.kind==='human'&&x.status==='active')))fail('执行身份必须绑定其他有效人员委托人。');
    upsert(s.members,{id,name:text(p.name,'名称'),kind,email,status:old?.status??'active',roleIds:refs(p.roleIds,s.roles,'角色'),delegateId});
  } else if(action==='member-status') find(s.members,p.id).status=status(p.status);
  else if(action==='member-delete') {if(s.members.some(x=>x.delegateId===p.id)||s.credentials.some(x=>x.subjectIds.includes(p.id as string)))fail('身份存在委托或凭据引用。');remove(s.members,p.id);for(const g of s.groups)g.memberIds=g.memberIds.filter(x=>x!==p.id);}
  else if(action==='group-save')upsert(s.groups,{id,name:text(p.name,'用户组名称'),memberIds:refs(p.memberIds,s.members.filter(x=>x.kind==='human'),'人员'),roleIds:refs(p.roleIds,s.roles,'角色')});
  else if(action==='group-delete'){if(s.policies.some(x=>x.draft.confirmGroupId===p.id||x.effective?.confirmGroupId===p.id))fail('用户组被执行策略引用。');remove(s.groups,p.id);}
  else if(action==='resource-save') {if(['shared','ontology','ai','data','application'].includes(id))fail('平台资源受保护。');if(!centres.includes(p.centre as Centre)||!['business','configuration'].includes(String(p.kind)))fail('资源归属或类型无效。');const old=s.resources.find(x=>x.id===id);if(old&&old.kind!==p.kind&&s.policies.some(x=>x.draft.resourceId===id||x.effective?.resourceId===id))fail('资源仍被执行策略引用，不能改变类型。');upsert(s.resources,{id,name:text(p.name,'资源名称'),centre:p.centre as Centre,kind:p.kind as 'business'|'configuration'});}
  else if(action==='resource-delete'){if(['shared','ontology','ai','data','application'].includes(String(p.id)))fail('平台资源受保护。');if(s.roles.some(x=>[...x.draft.grants,...x.effective?.grants??[]].some(g=>g.resourceId===p.id))||s.policies.some(x=>x.draft.resourceId===p.id||x.effective?.resourceId===p.id)||s.credentials.some(x=>x.resourceIds.includes(p.id as string)))fail('资源仍被配置引用。');remove(s.resources,p.id);}
  else if(action.startsWith('role-')) {
    const old=s.roles.find(x=>x.id===p.id);if(old?.builtin)fail('系统管理员角色受保护。');
    if(action==='role-save')upsert(s.roles,{id,name:text(p.name,'角色名称'),status:old?.status??'active',builtin:false,draft:{grants:grants(s,p.grants)},effective:old?.effective??null,version:old?.version??0});
    else {const role=find(s.roles,p.id);if(action==='role-publish')publish(role);else if(action==='role-status')role.status=status(p.status);else {if([...s.members,...s.groups].some(x=>x.roleIds.includes(role.id)))fail('角色仍有身份或用户组分配。');remove(s.roles,p.id);}}
  } else if(action.startsWith('policy-')) {
    if(action==='policy-save') {const old=s.policies.find(x=>x.id===id),resource=find(s.resources,p.resourceId);if(resource.kind!=='business')fail('执行策略必须关联业务操作资源。');find(s.groups,p.confirmGroupId);if(p.mode!=='auto'&&p.mode!=='manual')fail('执行模式无效。');
      const value={name:text(p.name,'策略名称'),resourceId:resource.id,mode:p.mode,maxAmount:number(p.maxAmount,0,1e15,'金额上限',false),confirmGroupId:p.confirmGroupId as string,validMinutes:number(p.validMinutes,1,120,'确认有效期')};
      upsert(s.policies,{id,name:value.name,status:old?.status??'active',draft:value,effective:old?.effective??null,version:old?.version??0});
    } else {const policy=find(s.policies,p.id);if(action==='policy-publish'){if(s.policies.some(x=>x.id!==policy.id&&x.status==='active'&&x.effective?.resourceId===policy.draft.resourceId))fail('同一资源只能有一个有效执行策略。');publish(policy);}else if(action==='policy-status'){if(p.status==='active'&&s.policies.some(x=>x.id!==policy.id&&x.status==='active'&&x.effective?.resourceId===policy.effective?.resourceId))fail('同一资源只能有一个有效执行策略。');policy.status=status(p.status);}else remove(s.policies,p.id);}
  } else if(action==='credential-save') {const old=s.credentials.find(x=>x.id===id);if(s.retiredCredentialIds?.includes(id))fail('此凭据标识已退役，请使用新标识。');if(old?.status==='revoked')fail('失效凭据不能重新启用。');const subjects=refs(p.subjectIds,s.members,'使用身份'),resources=refs(p.resourceIds,s.resources,'使用资源');if(!subjects.length||!resources.length)fail('凭据必须限定使用身份和资源。');upsert(s.credentials,{id,name:text(p.name,'凭据名称'),subjectIds:subjects,resourceIds:resources,status:'active',version:old?.version??1,updatedAt:new Date().toISOString()});}
  else if(action==='credential-rotate'){const c=find(s.credentials,p.id);if(c.status!=='active')fail('失效凭据不能轮换。');c.version++;c.updatedAt=new Date().toISOString();}
  else if(action==='credential-revoke'){const c=find(s.credentials,p.id);if(c.status!=='active')fail('凭据已失效。');c.status='revoked';c.updatedAt=new Date().toISOString();}
  else if(action==='credential-delete'){const c=find(s.credentials,p.id);if(c.status==='active')fail('先使凭据失效再删除。');(s.retiredCredentialIds??=[]).push(c.id);remove(s.credentials,p.id);}
  else if(action==='identity-save')s.identity.draft={sessionMinutes:number(p.sessionMinutes,5,1440,'会话有效期')};
  else if(action==='identity-publish')publish(s.identity);
  else if(action==='settings-save')s.settings.draft=settings(p);
  else if(action==='settings-publish'){publish(s.settings);s.settings.overrides=structuredClone(s.settings.draftOverrides??s.settings.overrides);}
  else if(action==='brand-save')s.brand.draft=brandSettings(p);
  else if(action==='brand-publish')publish(s.brand);
  else if(action==='override-save'||action==='override-delete') {
    if(!centres.includes(p.centre as Centre)||p.centre==='SHARED'||!['concurrency','notification'].includes(String(p.key)))fail('此参数不允许中心覆盖。');
    s.settings.draftOverrides=(s.settings.draftOverrides??s.settings.overrides).filter(x=>!(x.centre===p.centre&&x.key===p.key));
    if(action==='override-save'){const value=p.key==='concurrency'?number(p.value,1,100,'并发限额'):(p.value==='in-app'||p.value==='none')?p.value:fail('通知方式无效。');s.settings.draftOverrides.push({centre:p.centre as Centre,key:p.key as 'concurrency'|'notification',value});}
  } else if(action==='dsh-save') {
    if(!dshFeatures.some(x=>x.id===p.id)||typeof p.enabled!=='boolean')fail('功能开关无效。');
    s.dsh.draft[p.id as keyof typeof s.dsh.draft]=p.enabled;
    if(p.enabled&&p.id==='agentTeams')s.dsh.draft.subagents=false;if(p.enabled&&p.id==='subagents')s.dsh.draft.agentTeams=false;
  } else if(action==='dsh-publish') {
    const previous=s.dsh.effective?{version:s.dsh.version,flags:structuredClone(s.dsh.effective)}:undefined;
    publish(s.dsh);
    if(previous)s.dsh.previous=previous;else delete s.dsh.previous;
  } else if(action==='dsh-rollback') {
    if(!s.dsh.effective||!s.dsh.previous)fail('没有可回滚的已生效 dsh 配置。');
    const current={version:s.dsh.version,flags:structuredClone(s.dsh.effective)};
    s.dsh.draft=structuredClone(s.dsh.previous.flags);
    s.dsh.effective=structuredClone(s.dsh.previous.flags);
    s.dsh.version++;
    s.dsh.previous=current;
  }
  if(!s.members.some(x=>x.kind==='human'&&x.status==='active'&&activeRoles(s,x).some(r=>r.id==='administrator')&&['read','manage'].every(action=>{const d=evaluateAccess(s,{subjectId:x.id,resourceId:'shared',action},false);return d.decision==='allow'&&d.scope==='all'&&!d.hiddenFields.length;})))fail('至少保留一个具有有效管理权限的平台管理员。');
  const actor=s.members.find(x=>x.id===actorId&&x.kind==='human'&&x.status==='active');
  if(!actor||!['read','manage'].every(action=>{const d=evaluateAccess(s,{subjectId:actorId,resourceId:'shared',action},false);return d.decision==='allow'&&d.scope==='all'&&!d.hiddenFields.length;}))fail('当前绑定的管理员仍需保留有效身份及共享配置权限，身份交接尚未接入。');
  if(s.revision>=Number.MAX_SAFE_INTEGER)fail('修订号超过允许范围。');s.revision++;s.updatedAt=new Date().toISOString();return s;
}
export function checkCredential(s:SharedState,r:{id:string;subjectId:string;resourceId:string}):{ok:boolean;reason:string;version?:number} {
  const c=s.credentials.find(x=>x.id===r.id&&x.status==='active'),p=s.members.find(x=>x.id===r.subjectId&&x.status==='active');
  if(!c||!p)return {ok:false,reason:'凭据或使用身份已失效。'};
  if(p.kind!=='human'&&!s.members.some(x=>x.id===p.delegateId&&x.kind==='human'&&x.status==='active'))return {ok:false,reason:'执行身份的委托人已失效。'};
  if(!c.subjectIds.includes(r.subjectId)||!c.resourceIds.includes(r.resourceId))return {ok:false,reason:'使用身份或资源不在引用范围内。'};
  return {ok:true,version:c.version,reason:'凭据引用有效；业务授权须独立核验。'};
}
export function resolveParameter(s:SharedState,centre:string,key:string) {
  if(!centres.includes(centre as Centre)||!['platformName','timezone','language','concurrency','notification'].includes(key))fail('参数名称或中心无效。');
  const override=s.settings.overrides.find(x=>x.centre===centre&&x.key===key);
  return {value:override?.value??s.settings.effective![key as keyof PublicSettings],source:override?'centre':'platform',version:s.settings.version};
}
