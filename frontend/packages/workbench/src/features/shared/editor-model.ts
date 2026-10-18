import type {SharedState,Grant} from '../../contracts/shared.ts';
export interface SharedEdit {action:string;title:string;revision:number;payload:Record<string,unknown>;base:Record<string,unknown>;existing:boolean;credentialVersion?:number}
export function createSharedEdit(s:SharedState,action:string,id?:string):SharedEdit {
  let payload:Record<string,unknown>={},title='';let existing=false;
  if(action==='member-save'){const item=s.members.find(x=>x.id===id);existing=Boolean(item);payload=item?{id:item.id,name:item.name,kind:item.kind,email:item.email,roleIds:[...item.roleIds],delegateId:item.delegateId}:{name:'',kind:'human',email:'',roleIds:[],delegateId:''};title=item?'编辑身份':'新建身份';}
  if(action==='group-save'){const item=s.groups.find(x=>x.id===id);existing=Boolean(item);payload=item?{...structuredClone(item)}:{name:'',memberIds:[],roleIds:[]};title=item?'编辑用户组':'新建用户组';}
  if(action==='resource-save'){const item=s.resources.find(x=>x.id===id);existing=Boolean(item);payload=item?{...item}:{name:'',centre:'APP',kind:'business'};title=item?'编辑资源':'登记资源';}
  if(action==='role-save'){const item=s.roles.find(x=>x.id===id);existing=Boolean(item);payload={...(item?{id:item.id}:{}),name:item?.name??'',grants:structuredClone(item?.draft.grants??[{resourceId:s.resources[0]?.id??'',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}])};title=item?'编辑角色草稿':'新建角色';}
  if(action==='policy-save'){const item=s.policies.find(x=>x.id===id);existing=Boolean(item);payload=item?{id:item.id,...item.draft}:{name:'',resourceId:s.resources.find(x=>x.kind==='business')?.id??'',mode:'manual',maxAmount:0,confirmGroupId:s.groups[0]?.id??'',validMinutes:30};title=item?'编辑策略草稿':'新建执行策略';}
  if(action==='credential-save'){const item=s.credentials.find(x=>x.id===id);existing=Boolean(item);payload=item?{id:item.id,name:item.name,subjectIds:[...item.subjectIds],resourceIds:[...item.resourceIds]}:{name:'',subjectIds:[],resourceIds:[],secret:''};title=item?'编辑凭据引用':'录入凭据';}
  if(action==='credential-rotate'){payload={id,secret:''};title='轮换凭据';existing=true;}
  if(action==='settings-save'){payload={...s.settings.draft};title='编辑公共参数草稿';}
  if(action==='brand-save'){payload={...s.brand.draft};title='编辑品牌与外观';}
  if(action==='identity-save'){payload={...s.identity.draft};title='编辑身份会话策略';}
  if(action==='override-save'){const [centre='AI',key='concurrency']=(id||'AI:concurrency').split(':');const item=s.settings.draftOverrides?.find(x=>x.centre===centre&&x.key===key);payload=item?{...item}:{centre,key,value:key==='concurrency'?s.settings.draft.concurrency:s.settings.draft.notification};title='编辑中心覆盖草稿';}
  if(!existing&&['member-save','group-save','role-save','policy-save','credential-save'].includes(action))payload.id=id??globalThis.crypto.randomUUID();
  return {action,title,revision:s.revision,payload,base:structuredClone(payload),existing,...(action.startsWith('credential-')?{credentialVersion:s.credentials.find(x=>x.id===id)?.version??0}:{})};
}
export const sharedFieldNames:Record<string,string>={id:'标识',name:'名称',kind:'身份类型',email:'邮箱',roleIds:'分配角色',delegateId:'委托人',memberIds:'组成员',centre:'责任中心',resourceId:'资源',grants:'授权规则',mode:'执行方式',maxAmount:'预授权金额上限',confirmGroupId:'确认组',validMinutes:'确认有效期',subjectIds:'使用身份',resourceIds:'允许资源',platformName:'工作台名称',timezone:'时区',language:'语言',concurrency:'并发限额',notification:'通知方式',sessionMinutes:'会话有效期',key:'参数',value:'覆盖值',overrides:'中心覆盖',headline:'起始页标题',badge:'徽标文案',iconSvg:'图标 SVG',wordmarkSvg:'文字标 SVG'};
export function sharedDisplay(s:SharedState,value:unknown):string {
  if(value===undefined||value===null||value==='')return '—';
  if(Array.isArray(value)){if(value.some(x=>x&&typeof x==='object'))return value.map(g=>Array.isArray(g.actions)?`${sharedDisplay(s,g.resourceId)} · ${(g as Grant).actions.map(a=>({read:'读取',write:'写入',publish:'发布',manage:'管理'}[a])).join('/')} · ${g.effect==='deny'?'拒绝':'允许'} · ${g.recordScope==='own'?'本人记录':'全部记录'}${g.hiddenFields.length?' · 隐藏 '+g.hiddenFields.join(', '):''}`:`${g.centre} · ${sharedFieldNames[g.key]??g.key}：${g.value}`).join('；');return value.map(v=>sharedDisplay(s,v)).join('、')||'—';}
  if(typeof value==='string'&&value.length>160)return `${value.slice(0,80)}…（${value.length} 字符）`;
  const label=[...s.members,...s.roles,...s.groups,...s.resources].find(x=>x.id===value)?.name;
  return label??String(value);
}
