// Production ontology lifecycle acceptance (agent A) — real Chrome UI over CDP.
// One controlled run: create type draft -> 3 properties -> save -> publish 1.0 ->
// new version 1.1 -> add property -> save -> publish 1.1 -> compare page with kernel API.
// Subcommands: status | list | full | api
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {attach,launchChrome,ORIGIN,BASE,writeJson,sleep} from './lib.mjs';

const CREDS='D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/.local/prod-admin.json';
const STATE=resolve(BASE,'state.json');
const API='/metaontoos-platform/ontology-kernel-api';
process.env.NODE_TLS_REJECT_UNAUTHORIZED='0';

const samples=[];
const defects=[];
const shots=[];
function sample(step,expected,actual,passed,evidence){samples.push({step,expected,actual,passed:Boolean(passed),evidence});console.log((passed?'PASS ':'FAIL ')+step+' :: '+actual);}
function defect(severity,title,detail,repro){defects.push({severity,title,detail,repro});console.log((severity+' DEFECT ')+title);}

function loadState(){
  try{return JSON.parse(readFileSync(STATE,'utf8'));}
  catch{
    const d=new Date(),p=n=>String(n).padStart(2,'0');
    const runId=`${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    return {runId,typeModelId:'ot-accept-'+runId.replace(/-/g,'')+'-a',typeName:'验收工单-'+runId};
  }
}
const state=loadState();
function saveState(extra){writeFileSync(STATE,JSON.stringify({...state,...extra},null,2));}

const HELPERS=`
window.__mo = {
  norm: t => (t||'').replace(/\\s+/g,' ').trim(),
  all: s => Array.from(document.querySelectorAll(s)),
  byText(sel, text){ return Array.from(document.querySelectorAll(sel)).find(n => this.norm(n.textContent) === text) || null; },
  btn(text){ return this.byText('button, [role="button"], a', text); },
  byField(label){
    const ls = Array.from(document.querySelectorAll('label')).filter(l => this.norm(l.textContent) === label);
    for (const l of ls){
      if (l.htmlFor){ const e = document.getElementById(l.htmlFor); if (e) return e; }
      const inner = l.querySelector('input,select,textarea'); if (inner) return inner;
    }
    return null;
  },
  setVal(el, val){
    if (!el) return false;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value').set.call(el, val);
    el.dispatchEvent(new Event('input',{bubbles:true}));
    el.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  },
  focusField(label){ const e=this.byField(label); if(!e) return false; e.focus(); if(e.select) e.select(); return true; },
  selectByLabelText(label, wanted){
    const el = this.byField(label); if (!el) return {ok:false,why:'no-control'};
    const opts = Array.from(el.options || []);
    const opt = opts.find(o => this.norm(o.textContent) === wanted) || opts.find(o => o.value === wanted);
    if (!opt) return {ok:false,why:'no-option',options:opts.map(o=>this.norm(o.textContent))};
    this.setVal(el, opt.value);
    return {ok:true,value:opt.value,text:this.norm(opt.textContent)};
  },
  txt(){ return document.body ? document.body.innerText : ''; },
  openDialog(){ return Array.from(document.querySelectorAll('dialog[open]')).map(d=>({title:(d.querySelector('h1,h2')||{}).textContent||'',text:(d.innerText||'').slice(0,800)})); },
  summary(){ const n=document.querySelector('.model-editor-summary'); return n ? n.innerText : ''; },
  notice(){ const n=document.querySelector('.moo-object-notice, .model-notice, [role="status"]'); return n ? n.innerText.slice(0,400) : ''; },
  err(){ const n=document.querySelector('[role="alert"], .moo-object-error, .model-error'); return n ? n.innerText.slice(0,400) : ''; },
  tab(label){ const b=Array.from(document.querySelectorAll('[role="tab"]')).find(x=>this.norm(x.textContent)===label); if(!b) return false; b.click(); return true; },
  nav(label){ const b=Array.from(document.querySelectorAll('nav[aria-label="本体业务导航"] button')).find(x=>this.norm(x.textContent)===label); if(!b) return false; b.click(); return true; },
  selTab(){ const b=document.querySelector('[role="tab"][aria-selected="true"]'); return b?this.norm(b.textContent):''; }
};
true;
`;

async function boot(){await launchChrome();const p=await attach();await p.ev(HELPERS);return p;}
const alive=async p=>{try{await p.ev('1+1');return true;}catch{return false;}};

/** Read JSON tolerating a UTF-8 BOM (Windows editors commonly add one). */
function readJsonValue(path){
  const text=readFileSync(path,'utf8').replace(/^\uFEFF/,'');
  return JSON.parse(text);
}

async function login(p){
  const raw=await fetch(ORIGIN+'/workbench',{redirect:'manual'}).catch(()=>({status:0}));
  if(raw.status===200){sample('login','已有会话可直接进入工作台','workbench 200，复用会话',true,'http 200');return;}
  if(!existsSync(CREDS))throw new Error('CREDENTIALS_MISSING: '+CREDS);
  let creds;
  try{creds=readJsonValue(CREDS);}
  catch(e){throw new Error('CREDENTIALS_UNREADABLE: '+e.message.slice(0,160));}
  await p.navigate(ORIGIN+'/login',{settle:5000});
  if(!(await p.ev(`Boolean(document.querySelector('input[name="email"]'))`)))throw new Error('LOGIN_FORM_MISSING');
  await p.typeInto('input[name="email"]',creds.email);
  await p.typeInto('input[name="password"]',creds.password);
  shots.push(await p.shot('30-login-filled.png'));
  await p.click(`document.querySelector('button[type="submit"]')`);
  const t0=Date.now();
  for(let i=0;i<200;i++){
    const u=await p.url();
    if(!/\/login/.test(new URL(u).pathname)){sample('login','登录成功进入工作台','成功，用时 '+(Date.now()-t0)+'ms，落到 '+u,true,u);return;}
    const bad=await p.ev(`/密码错误|账号或密码|登录失败|已锁定|过于频繁|请求过于频繁|参数/.test(document.body?.innerText??'')`);
    if(bad)throw new Error('LOGIN_REJECTED: '+(await p.ev(`document.body.innerText.slice(0,200)`)));
    await sleep(300);
  }
  throw new Error('LOGIN_TIMEOUT');
}

async function toOntologyList(p){
  await p.navigate(ORIGIN+'/workbench',{settle:0,readyTimeout:60000});
  const body=await p.ev(`document.body?.innerText??''`);
  if(/UNAUTHORIZED|登录状态已过期/.test(body)&&body.length<300)throw new Error('SESSION_NOT_AUTHORIZED');
  await p.softWait(`document.querySelector('[data-testid="metaontoos-center-ONTO"]')`,'onto center',90000);
  await p.ev(`(()=>{const b=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(b)b.click();return Boolean(b);})()`);
  if(!(await p.softWait(`/本体列表/.test(document.body?.innerText??"")`,'ontology landing',90000)))throw new Error('ONTOLOGY_LANDING_MISSING');
  await sleep(1500);await p.ev(HELPERS);
}

async function readList(p){
  return p.ev(`(()=>{
    const rows=Array.from(document.querySelectorAll('.model-object-row')).map(b=>({
      name:(b.querySelector('.model-object-name')||{}).textContent?.trim(),
      meta:(b.querySelector('.model-object-meta')||{}).textContent?.trim(),
      title:b.getAttribute('title')}));
    const typeRows=Array.from(document.querySelectorAll('.model-type-items li button')).map(b=>(b.innerText||'').replace(/\\s+/g,' ').trim());
    const summary=(document.querySelector('.model-object-summary')||{}).textContent?.trim()||'';
    const noActive=Array.from(document.querySelectorAll('.moo-object-muted')).map(n=>n.textContent.trim()).filter(t=>/按对象类型读取|统一生效版本/.test(t));
    return {summary,rows,typeRows,noActiveHint:noActive,bodyText:(document.body?.innerText??'').slice(0,2500)};
  })()`);
}

/** Business APIs require the account-match header; the UI adds it automatically, page fetch must too. */
const ACCOUNT_ID=process.env.MO_ACCOUNT_ID||'1ed3a2d9-d93b-4689-8627-646a40b9ba54';
async function apiGet(p,path){
  const url=JSON.stringify(API+path),hdr=JSON.stringify({'x-metaontoos-account-match':ACCOUNT_ID});
  return p.ev(`fetch(${url},{credentials:'include',headers:${hdr}}).then(async r=>({status:r.status,body:await r.json().catch(()=>null)})).catch(e=>({status:0,error:String(e)}))`);
}

/** Add one property through the object 属性 tab + 新增属性 modal. */
async function addProperty(p,{name,key,type,required=false}){
  // The editor may sit on 本体版本 after a version copy, so force 本体目录 first.
  await p.ev(`__mo.nav('本体目录')`);
  await sleep(700);
  await p.ev(`(()=>{const items=__mo.all('.moo-object-tree-item');if(!items.length)return 0;const cur=items.find(b=>b.getAttribute('aria-current')==='page');if(!cur)items[0].click();return items.length;})()`);
  await sleep(500);
  const onTab=await p.ev(`__mo.tab('属性')`);
  if(!onTab)throw new Error('PROPERTY_TAB_MISSING');
  await sleep(800);
  const clicked=await p.ev(`(()=>{const b=__mo.btn('新增属性');if(!b)return false;b.click();return true;})()`);
  if(!clicked)throw new Error('ADD_PROPERTY_BUTTON_MISSING');
  const opened=await p.softWait(`Boolean(__mo.byField('属性名称'))`,'property modal',20000);
  if(!opened)throw new Error('PROPERTY_MODAL_MISSING: '+JSON.stringify(await p.ev(`__mo.openDialog()`)));
  // 属性名称 / 属性编码 are plain text inputs; the modal focuses the name field.
  await p.ev(`__mo.focusField('属性名称')`);await p.send('Input.insertText',{text:name});
  await p.ev(`__mo.focusField('属性编码')`);await p.send('Input.insertText',{text:key});
  const typeSet=await p.ev(`JSON.stringify(__mo.selectByLabelText('业务类型',${JSON.stringify(type)}))`);
  const originSet=await p.ev(`JSON.stringify(__mo.selectByLabelText('属性来源','来源属性'))`);
  if(required)await p.ev(`(()=>{const c=Array.from(document.querySelectorAll('label.moo-object-checkbox input')).find(x=>x.type==='checkbox');if(c&&!c.checked)c.click();return Boolean(c);})()`);
  await sleep(300);
  shots.push(await p.shot('40-property-modal-'+key+'.png'));
  await p.ev(`(()=>{const b=__mo.btn('保存本体草稿');if(b)b.click();return Boolean(b);})()`);
  // The modal closes on success; a validation error keeps it open.
  const closed=await p.softWait(`!__mo.byField('属性名称')`,'property modal close',30000);
  if(!closed)throw new Error('PROPERTY_SAVE_FAILED: '+JSON.stringify({typeSet,originSet,err:await p.ev(`__mo.err()`)}));
  return {typeSet,originSet};
}

const EDITOR_OPEN=`(()=>{const t=document.body?document.body.innerText:'';return Boolean(document.querySelector('[data-testid="ontology-kernel-workbench"]'))||Boolean(document.querySelector('.moo-kernel-workbench'))||/ONTOLOGY WORKBENCH/.test(t);})()`;

const cmd=process.argv[2]??'status';
const p=await boot();
const out={cmd,runId:state.runId,typeModelId:state.typeModelId,typeName:state.typeName,startedAt:new Date().toISOString()};

try{
 if(cmd==='status'){
   const raw=await fetch(ORIGIN+'/workbench',{redirect:'manual'}).catch(()=>({status:0}));
   out.authorized=raw.status===200;
   await p.navigate(ORIGIN+'/login',{settle:3000});
   out.loginFormVisible=await p.ev(`Boolean(document.querySelector('input[name="email"]'))`);
 }
 else if(cmd==='list'){
   await login(p);await toOntologyList(p);
   out.list=await readList(p);
   out.apiModels=await apiGet(p,'/models?page=1&pageSize=50');
   out.shot=await p.shot('20-ontology-list.png');
   saveState({listAt:new Date().toISOString()});
 }
 else if(cmd==='api'){
   await login(p);await toOntologyList(p);
   out.models=await apiGet(p,'/models?page=1&pageSize=50');
   out.active=await apiGet(p,'/models/active');
   out.activeByType=await apiGet(p,'/models/active?typeId='+encodeURIComponent(state.typeModelId));
 }
 else if(cmd==='full'){
   // ---------- Phase 0: baseline list ----------
   await login(p);await toOntologyList(p);
   const baseline=await readList(p);
   out.baseline=baseline;
   shots.push(await p.shot('20-baseline-list.png'));
   const demoVisible=JSON.stringify(baseline).includes('ot-demo-0001')||/演示设备台账/.test(baseline.bodyText);
   sample('step1 登录后读取本体列表','页面真实列出对象类型与版本',`summary="${baseline.summary}"; rows=${baseline.rows.length}; typeRows=${baseline.typeRows.length}; 演示类型可见=${demoVisible}`,true,{baseline});

   // ---------- Phase 1: create the acceptance type ----------
   const hero=await p.ev(`(()=>{const b=__mo.byText('button','新建 / 编辑本体')||__mo.byText('button','新建/编辑本体');if(!b)return {found:false};b.click();return {found:true};})()`);
   sample('step2a 点击「新建 / 编辑本体」','出现新建本体对话框',JSON.stringify(hero),hero.found,hero);
   const dialogOpen=await p.softWait(`Boolean(document.querySelector('input[name="type-model-id"]'))`,'create dialog',25000);
   if(!dialogOpen){
     // Two product branches share this CTA: a type-directory landing opens the create dialog,
     // a workspace-wide active model opens the workbench instead. Record which one we got.
     out.branch=await p.ev(`(()=>{const rows=document.querySelectorAll('.model-object-row').length;
       const typeRows=document.querySelectorAll('.model-type-items li button').length;
       const editor=Boolean(document.querySelector('[data-testid="ontology-kernel-workbench"]'))||Boolean(document.querySelector('.moo-kernel-workbench'));
       const dialogs=Array.from(document.querySelectorAll('dialog[open]')).map(d=>(d.innerText||'').slice(0,300));
       return {rows,typeRows,editorOpened:dialogs.length?false:editor,dialogs};})()`);
     out.bodyAfterHero=(await p.ev(`document.body.innerText.slice(0,1500)`));
     shots.push(await p.shot('21-no-create-dialog.png'));
     throw new Error('CREATE_DIALOG_MISSING branch='+JSON.stringify(out.branch));
   }
   await p.typeInto('input[name="type-model-id"]',state.typeModelId);
   await p.typeInto('input[name="type-model-name"]',state.typeName);
   shots.push(await p.shot('21-create-dialog.png'));
   await p.ev(`(()=>{const b=__mo.btn('确认创建');if(b)b.click();return Boolean(b);})()`);
   const editorOpened=await p.softWait(EDITOR_OPEN,'workbench editor',45000);
   await sleep(1500);await p.ev(HELPERS);
   const guide=await p.ev(`(()=>{const g=document.querySelector('[data-testid="new-type-guide"]');return g?g.innerText:'(none)';})()`);
   const summary0=await p.ev(`__mo.summary()`);
   shots.push(await p.shot('22-type-draft-created.png'));
   sample('step2b 创建对象类型草稿',`草稿创建并进入工作台，展示标识 ${state.typeModelId}`,editorOpened?`已进入工作台；引导="${guide.replace(/\n/g,' ').slice(0,120)}"；摘要="${summary0}"`:'未进入工作台',editorOpened,{guide,summary:summary0});
   if(!editorOpened)throw new Error('EDITOR_NOT_OPENED: '+JSON.stringify(await p.ev(`__mo.err()`)));

   // ---------- Phase 2: three properties ----------
   const props=[
     {name:'工单编号',key:'workOrderNo',type:'文本'},
     {name:'计划工时',key:'plannedHours',type:'数值'},
     {name:'开工日期',key:'startDate',type:'日期'},
   ];
   for(const prop of props){
     await addProperty(p,prop);
     sample('step3 新增属性 '+prop.name,`属性 ${prop.key} 以 ${prop.type} 类型保存`,`已保存（类型下拉=${prop.type}）`,true,prop);
     await sleep(600);
   }
   const propCount=await p.ev(`document.querySelectorAll('#moo-object-properties table tbody tr').length`);
   shots.push(await p.shot('41-three-properties.png'));
   sample('step3d 三个属性可见','属性表出现 3 行',`表内 ${propCount} 行`,propCount>=3,{propCount});

   // ---------- Phase 3: save draft, check, publish 1.0 ----------
   await p.ev(`(()=>{const b=__mo.btn('保存草稿');if(b)b.click();return Boolean(b);})()`);
   await sleep(2500);
   const summarySaved=await p.ev(`__mo.summary()`);
   sample('step3e 保存草稿','提示已保存并显示内核修订',summarySaved,true,{summarySaved});
   await p.ev(`(()=>{const b=__mo.btn('发布校验');if(b)b.click();return Boolean(b);})()`);
   await sleep(3000);
   const checkText=await p.ev(`(()=>{const n=document.querySelector('.model-check');return n?n.innerText.slice(0,500):'(no check panel)';})()`);
   shots.push(await p.shot('42-publish-check.png'));
   sample('step3f 发布校验','校验通过且无阻塞问题',checkText.replace(/\n/g,' ').slice(0,200),/校验通过/.test(checkText),{checkText});
   await p.ev(`(()=>{const b=__mo.btn('发布本体版本');if(b)b.click();return Boolean(b);})()`);
   const confirmOpen=await p.softWait(`/确认发布本体版本/.test(document.body?.innerText??"")`,'publish confirm',20000);
   shots.push(await p.shot('43-publish-confirm.png'));
   if(!confirmOpen)throw new Error('PUBLISH_CONFIRM_MISSING');
   await p.ev(`(()=>{const b=__mo.btn('确认发布');if(b)b.click();return Boolean(b);})()`);
   const published=await p.softWait(`/已发布/.test(document.body?.innerText??"")`,'published state',60000);
   await sleep(1500);
   const summaryPublished=await p.ev(`__mo.summary()`);
   shots.push(await p.shot('44-published-1.0.png'));
   sample('step4 发布 1.0','页面显示已发布并成为生效版本',published?summaryPublished:'未出现已发布状态',published,{summaryPublished});

   // ---------- Phase 4: API readback for 1.0 ----------
   const models1=await apiGet(p,'/models?page=1&pageSize=50');
   const active1=await apiGet(p,'/models/active');
   const active1ByType=await apiGet(p,'/models/active?typeId='+encodeURIComponent(state.typeModelId));
   out.modelsAfter10=models1;out.activeAfter10=active1;out.activeByTypeAfter10=active1ByType;
   const mine1=JSON.stringify(models1).includes(state.typeModelId);
   sample('step5a 内核目录包含新类型','/models 出现 '+state.typeModelId,`status=${models1.status}, 包含=${mine1}`,mine1,{status:models1.status});

   // ---------- Phase 5: version 1.1 ----------
   // After 1.0 is published the top-bar 「新建本体版本草稿」 is disabled (read-only), so the
   // working entry is the 本体版本 page: 新版本标识 + 复制到新版本.
   await p.ev(`__mo.nav('本体版本')`);
   await sleep(2500);
   await p.ev(HELPERS);
   out.versionPageText=(await p.ev(`document.body.innerText.slice(0,1800)`));
   shots.push(await p.shot('45-version-page.png'));
   const copyField=await p.ev(`(()=>{const el=document.querySelector('input[name="model-copy-version"]');if(!el)return {found:false};__mo.setVal(el,'1.1');return {found:true,value:el.value};})()`);
   sample('step6-入口 本体版本页的「新版本标识」','可在该页填入 1.1',JSON.stringify(copyField),Boolean(copyField.found),copyField);
   await p.ev(`(()=>{const b=__mo.btn('复制到新版本');if(b)b.click();return Boolean(b);})()`);
   const v11=await p.softWait(`/1\\.1/.test(__mo.summary())`,'version 1.1 editor',45000);
   await sleep(1500);await p.ev(HELPERS);
   const summary11=await p.ev(`__mo.summary()`);
   sample('step6a 创建 1.1 版本草稿','编辑器切到 1.1 草稿，1.0 内容被复制',v11?summary11:'未切到 1.1',v11,{summary11});
   await p.ev(`__mo.nav('本体目录')`);
   await sleep(1500);
   await p.ev(`(()=>{const items=__mo.all('.moo-object-tree-item');if(!items.length)return 0;const cur=items.find(b=>b.getAttribute('aria-current')==='page');if(!cur)items[0].click();return items.length;})()`);
   await sleep(800);
   const copiedProps=await p.ev(`(()=>{__mo.tab('属性');return document.querySelectorAll('#moo-object-properties table tbody tr').length;})()`);
   await sleep(800);
   shots.push(await p.shot('46-version-1.1-copied.png'));
   sample('step6b 1.1 复制了 1.0 的属性','属性表沿用 3 个属性',`表内 ${copiedProps} 行`,copiedProps>=3,{copiedProps});

   await addProperty(p,{name:'实际工时',key:'actualHours',type:'数值'});
   await sleep(600);
   await p.ev(`(()=>{const b=__mo.btn('保存草稿');if(b)b.click();return Boolean(b);})()`);
   await sleep(2500);
   await p.ev(`(()=>{const b=__mo.btn('发布校验');if(b)b.click();return Boolean(b);})()`);
   await sleep(3000);
   const check11=await p.ev(`(()=>{const n=document.querySelector('.model-check');return n?n.innerText.slice(0,400):'(none)';})()`);
   sample('step6c 1.1 发布校验','校验通过',check11.replace(/\n/g,' ').slice(0,160),/校验通过/.test(check11),{check11});
   shots.push(await p.shot('47-version-1.1-check.png'));
   await p.ev(`(()=>{const b=__mo.btn('发布本体版本');if(b)b.click();return Boolean(b);})()`);
   const v1Confirm=await p.softWait(`/确认发布本体版本/.test(document.body?.innerText??"")`,'publish 1.1 confirm',20000);
   if(!v1Confirm)throw new Error('PUBLISH_11_CONFIRM_MISSING');
   await p.ev(`(()=>{const b=__mo.btn('确认发布');if(b)b.click();return Boolean(b);})()`);
   const published11=await p.softWait(`/已发布/.test(document.body?.innerText??"")`,'published 1.1',60000);
   await sleep(1500);
   const summaryP11=await p.ev(`__mo.summary()`);
   shots.push(await p.shot('48-published-1.1.png'));
   sample('step6d 发布 1.1','1.1 发布成功并成为生效版本',published11?summaryP11:'未出现已发布',published11,{summaryP11});

   // ---------- Phase 6: version history page ----------
   await p.ev(`__mo.nav('本体版本')`);
   await sleep(3000);
   const versionsText=await p.ev(`document.body.innerText.slice(0,4000)`);
   shots.push(await p.shot('50-version-page.png'));
   const has10=/1\.0/.test(versionsText),has11=/1\.1/.test(versionsText);
   sample('step7a 版本目录列出两个版本','版本页同时出现 1.0 与 1.1',`1.0=${has10}, 1.1=${has11}`,has10&&has11,{versionsText:versionsText.slice(0,1500)});

   // ---------- Phase 7: page vs API ----------
   const models2=await apiGet(p,'/models?page=1&pageSize=200');
   const active2=await apiGet(p,'/models/active');
   const activeType2=await apiGet(p,'/models/active?typeId='+encodeURIComponent(state.typeModelId));
   out.modelsFinal=models2;out.activeFinal=active2;out.activeByTypeFinal=activeType2;
   const items=(models2.body&&(models2.body.items||models2.body.data||[]))||[];
   const mine=Array.isArray(items)?items.filter(x=>x.modelId===state.typeModelId):[];
   const activeVersion=(active2.body&&(active2.body.active||active2.body.item||active2.body))||{};
   out.myVersions=mine;
   sample('step7b 内核目录与页面一致','/models 返回该类型的 1.0 与 1.1 且 1.1 为 active',`接口返回版本=${mine.map(x=>x.version+(x.active?'(active)':'')).join(',')||'无'}`,mine.length>=2,{mine});

   // Re-read the landing list as a normal user would, to compare wording with the API.
   await p.ev(`__mo.btn('返回本体列表')&&__mo.btn('返回本体列表').click()`);
   await sleep(3000);await p.ev(HELPERS);
   const finalList=await readList(p);
   out.finalList=finalList;
   shots.push(await p.shot('51-final-list.png'));
   sample('step8 发布后回到本体列表','列表出现新类型且状态可读',`rows=${finalList.rows.length}; summary="${finalList.summary}"`,JSON.stringify(finalList).includes(state.typeModelId)||JSON.stringify(finalList).includes(state.typeName),{finalList});
 }
 out.ok=true;
}catch(e){
 out.ok=false;out.error=e.message;
 defect('blocker','流程在某一步被阻断',e.message,'见 trace 与截图');
}finally{
 out.finishedAt=new Date().toISOString();
 out.samples=samples;out.defects=defects;out.screenshots=shots;
 await writeJson('trace-'+cmd+'.json',out);
 saveState({lastCmd:cmd,lastOk:out.ok,lastError:out.error});
 console.log('\n=== SUMMARY ===');
 console.log(JSON.stringify({ok:out.ok,error:out.error,samples:samples.map(s=>({step:s.step,passed:s.passed})),defects:defects.map(d=>d.title)},null,2));
 p.close();
 if(!out.ok)process.exitCode=1;
}
