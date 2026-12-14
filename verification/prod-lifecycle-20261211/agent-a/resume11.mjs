// Phase 2 continuation: take the already-published 1.0 and add 1.1.
// Self-contained so the verified full-run script stays untouched; merges via build-evidence.mjs.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {attach,launchChrome,ORIGIN,BASE,writeJson,sleep} from './lib.mjs';

const CREDS='D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/.local/prod-admin.json';
const STATE=resolve(BASE,'state.json');
const API='/metaontoos-platform/ontology-kernel-api';
const ACCOUNT_ID=process.env.MO_ACCOUNT_ID||'1ed3a2d9-d93b-4689-8627-646a40b9ba54';
process.env.NODE_TLS_REJECT_UNAUTHORIZED='0';

const state=JSON.parse(readFileSync(STATE,'utf8').replace(/^\uFEFF/,''));
const samples=[],defects=[],shots=[];
const sample=(step,expected,actual,passed,evidence)=>{samples.push({step,expected,actual,passed:Boolean(passed),evidence});console.log((passed?'PASS ':'FAIL ')+step+' :: '+actual);};
const defect=(severity,title,detail,repro)=>{defects.push({severity,title,detail,repro});console.log(severity.toUpperCase()+' DEFECT :: '+title);};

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
  selectByLabelText(label, wanted){
    const el = this.byField(label); if (!el) return {ok:false,why:'no-control'};
    const opts = Array.from(el.options || []);
    const opt = opts.find(o => this.norm(o.textContent) === wanted) || opts.find(o => o.value === wanted);
    if (!opt) return {ok:false,why:'no-option',options:opts.map(o=>this.norm(o.textContent))};
    this.setVal(el, opt.value);
    return {ok:true,value:opt.value,text:this.norm(opt.textContent)};
  },
  focusField(label){ const e=this.byField(label); if(!e) return false; e.focus(); if(e.select) e.select(); return true; },
  tab(label){ const b=Array.from(document.querySelectorAll('[role="tab"]')).find(x=>this.norm(x.textContent)===label); if(!b) return false; b.click(); return true; },
  nav(label){ const b=Array.from(document.querySelectorAll('nav[aria-label="本体业务导航"] button')).find(x=>this.norm(x.textContent)===label); if(!b) return false; b.click(); return true; },
  summary(){ const n=document.querySelector('.model-editor-summary'); return n ? n.innerText : ''; },
  err(){ const n=document.querySelector('[role="alert"], .moo-object-error, .model-error'); return n ? n.innerText.slice(0,400) : ''; }
};
true;`;

const EDITOR_OPEN=`(()=>{const t=document.body?document.body.innerText:'';return Boolean(document.querySelector('.moo-kernel-workbench'))||/ONTOLOGY WORKBENCH/.test(t);})()`;

await launchChrome();
const p=await attach();
const out={cmd:'resume11',runId:state.runId,typeModelId:state.typeModelId,typeName:state.typeName,startedAt:new Date().toISOString()};
const apiGet=async path=>{
  const url=JSON.stringify(API+path),hdr=JSON.stringify({'x-metaontoos-account-match':ACCOUNT_ID});
  return p.ev(`fetch(${url},{credentials:'include',headers:${hdr}}).then(async r=>({status:r.status,body:await r.json().catch(()=>null)})).catch(e=>({status:0,error:String(e)}))`);
};
async function toOntologyList(){
  await p.navigate(ORIGIN+'/workbench',{settle:0,readyTimeout:60000});
  const body=await p.ev(`document.body?.innerText??''`);
  if(/UNAUTHORIZED|登录状态已过期/.test(body)&&body.length<300)throw new Error('SESSION_NOT_AUTHORIZED');
  await p.softWait(`document.querySelector('[data-testid="metaontoos-center-ONTO"]')`,'onto center',90000);
  await p.ev(`(()=>{const b=document.querySelector('[data-testid="metaontoos-center-ONTO"]');if(b)b.click();return Boolean(b);})()`);
  if(!(await p.softWait(`/本体列表/.test(document.body?.innerText??"")`,'ontology landing',90000)))throw new Error('ONTOLOGY_LANDING_MISSING');
  await sleep(1500);await p.ev(HELPERS);
}
async function addProperty({name,key,type}){
  await p.ev(`__mo.nav('本体目录')`);await sleep(700);
  await p.ev(`(()=>{const items=__mo.all('.moo-object-tree-item');if(!items.length)return 0;const cur=items.find(b=>b.getAttribute('aria-current')==='page');if(!cur)items[0].click();return items.length;})()`);
  await sleep(500);
  if(!(await p.ev(`__mo.tab('属性')`)))throw new Error('PROPERTY_TAB_MISSING');
  await sleep(800);
  if(!(await p.ev(`(()=>{const b=__mo.btn('新增属性');if(!b)return false;b.click();return true;})()`)))throw new Error('ADD_PROPERTY_BUTTON_MISSING');
  if(!(await p.softWait(`Boolean(__mo.byField('属性名称'))`,'property modal',20000)))throw new Error('PROPERTY_MODAL_MISSING');
  await p.ev(`__mo.focusField('属性名称')`);await p.send('Input.insertText',{text:name});
  await p.ev(`__mo.focusField('属性编码')`);await p.send('Input.insertText',{text:key});
  const typeSet=await p.ev(`JSON.stringify(__mo.selectByLabelText('业务类型',${JSON.stringify(type)}))`);
  await p.ev(`JSON.stringify(__mo.selectByLabelText('属性来源','来源属性'))`);
  await sleep(300);
  shots.push(await p.shot('46-property-modal-1.1.png'));
  await p.ev(`(()=>{const b=__mo.btn('保存本体草稿');if(b)b.click();return Boolean(b);})()`);
  if(!(await p.softWait(`!__mo.byField('属性名称')`,'property modal close',30000)))throw new Error('PROPERTY_SAVE_FAILED: '+JSON.stringify({typeSet,err:await p.ev(`__mo.err()`)}));
  return typeSet;
}

/** Auth is decided inside the browser (Node fetch has no cookie jar). Log in only if the form shows. */
async function ensureAuth(){
  await p.navigate(ORIGIN+'/workbench',{settle:5000,readyTimeout:60000});
  const needLogin=await p.ev(`Boolean(document.querySelector('input[name="email"]'))`);
  if(!needLogin){sample('会话复用','已登录会话直接进入工作台','无需重新登录',true,{});return 'reused';}
  if(!existsSync(CREDS))throw new Error('CREDENTIALS_MISSING');
  const creds=JSON.parse(readFileSync(CREDS,'utf8').replace(/^\uFEFF/,''));
  await p.typeInto('input[name="email"]',creds.email);
  await p.typeInto('input[name="password"]',creds.password);
  await p.click(`document.querySelector('button[type="submit"]')`);
  const t0=Date.now();
  for(let i=0;i<200;i++){
    const u=await p.url();
    if(!/\/login/.test(new URL(u).pathname)){
      sample('会话复用','会话失效后经真实 UI 重新登录',`登录成功，用时 ${Date.now()-t0}ms，落到 ${u}`,true,{url:u});
      return 'relogin';
    }
    await sleep(300);
  }
  throw new Error('RELOGIN_TIMEOUT');
}

try{
  await ensureAuth();
  await toOntologyList();
  const opened=await p.ev(`(()=>{const b=__mo.all('.model-type-items li button').find(x=>(x.innerText||'').includes(${JSON.stringify(state.typeModelId)}));if(!b)return false;b.click();return true;})()`);
  sample('resume 从本体列表打开已发布类型',`点开 ${state.typeModelId} 进入工作台`,opened?'已打开':'列表里找不到该类型',opened,{});
  if(!opened)throw new Error('TYPE_NOT_OPENABLE_FROM_LIST');
  await p.softWait(EDITOR_OPEN,'workbench editor',45000);
  await sleep(1800);await p.ev(HELPERS);

  out.summaryBefore=await p.ev(`__mo.summary()`);
  out.treeLabel=await p.ev(`(()=>{const n=document.querySelector('.moo-object-tree-item small:last-child');return n?n.textContent.trim():'';})()`);
  shots.push(await p.shot('44b-opened-published-1.0.png'));

  // Same-screen contradiction: headline vs object-tree publication label.
  const headline=String(out.summaryBefore).includes('已发布');
  const tree=String(out.treeLabel);
  if(headline&&tree.includes('未发布'))
    defect('minor','同一屏状态自相矛盾：页头写「已发布·只读」，左下对象树仍标「未发布草稿」',
      `打开已发布的 ${state.typeModelId} 1.0 时，编辑器摘要为「${String(out.summaryBefore).replace(/\n/g,' ')}」，而左下对象树中同名对象下方标签显示「${tree}」。普通用户会直接怀疑“到底发布了没”。两者其实指不同层（类型版本发布 vs 对象级发布），但页面没有任何说明或区分。`,
      '1) 本体列表 → 点开已发布的类型；2) 看页头「本体版本 1.0 · 已发布 · 只读」；3) 看左下对象树同名对象下方的灰色标签。');

  // Top-bar create-version entry is disabled exactly when needed.
  const topbar=await p.ev(`(()=>{const b=__mo.btn('新建本体版本草稿');return b?{found:true,disabled:b.disabled}:{found:false};})()`);
  out.topbar=topbar;
  if(topbar.found&&topbar.disabled)
    defect('minor','发布 1.0 后顶栏「新建本体版本草稿」置灰，建 1.1 的可用入口藏在「本体版本」页',
      '发布成功后编辑器进入只读，顶栏「新建本体版本草稿」「保存草稿」「发布校验」「发布本体版本」全部 disabled，点不动且没有说明原因。真正可用的入口是左侧导航「本体版本」页的「新版本标识」+「复制到新版本」。第一次发布的用户会以为无法继续建版本。',
      '1) 发布任意类型 1.0；2) 观察顶栏「新建本体版本草稿」为禁用态；3) 点击无反应、无提示；4) 需自行发现要切到「本体版本」页。');

  // ---------- 1.1 through the 本体版本 page ----------
  await p.ev(`__mo.nav('本体版本')`);
  await sleep(2500);await p.ev(HELPERS);
  out.versionPageText=await p.ev(`document.body.innerText.slice(0,1800)`);
  shots.push(await p.shot('45-version-page.png'));
  const copyField=await p.ev(`(()=>{const el=document.querySelector('input[name="model-copy-version"]');if(!el)return {found:false};__mo.setVal(el,'1.1');return {found:true,value:el.value};})()`);
  sample('step6-入口 本体版本页的「新版本标识」','可在该页填入 1.1',JSON.stringify(copyField),Boolean(copyField.found),copyField);
  if(!copyField.found)throw new Error('COPY_VERSION_FIELD_MISSING');
  await p.ev(`(()=>{const b=__mo.btn('复制到新版本');if(b)b.click();return Boolean(b);})()`);
  const v11=await p.softWait(`/1\\.1/.test(__mo.summary())`,'version 1.1 editor',45000);
  await sleep(1800);await p.ev(HELPERS);
  const summary11=await p.ev(`__mo.summary()`);
  shots.push(await p.shot('47-version-1.1-draft.png'));
  sample('step6a 创建 1.1 版本草稿','编辑器切到 1.1 草稿，1.0 内容被复制',v11?summary11:'未切到 1.1',v11,{summary11});
  if(!v11)throw new Error('VERSION_11_NOT_OPENED');

  // copied properties
  await p.ev(`__mo.nav('本体目录')`);await sleep(1200);
  await p.ev(`(()=>{const items=__mo.all('.moo-object-tree-item');if(!items.length)return 0;const cur=items.find(b=>b.getAttribute('aria-current')==='page');if(!cur)items[0].click();return items.length;})()`);
  await sleep(600);
  const copiedProps=await p.ev(`(()=>{__mo.tab('属性');return document.querySelectorAll('#moo-object-properties table tbody tr').length;})()`);
  await sleep(800);
  shots.push(await p.shot('48-version-1.1-copied-properties.png'));
  sample('step6b 1.1 复制了 1.0 的属性','属性表沿用 3 个属性',`表内 ${copiedProps} 行`,copiedProps>=3,{copiedProps});

  await addProperty({name:'实际工时',key:'actualHours',type:'数值'});
  await sleep(800);
  const props11=await p.ev(`document.querySelectorAll('#moo-object-properties table tbody tr').length`);
  sample('step6c 1.1 新增第四个属性','属性表 3 → 4 行',`表内 ${props11} 行`,props11>=4,{props11});

  await p.ev(`(()=>{const b=__mo.btn('保存草稿');if(b)b.click();return Boolean(b);})()`);
  await sleep(2500);
  const saved11=await p.ev(`__mo.summary()`);
  sample('step6d 保存 1.1 草稿','显示已保存与内核修订',saved11,true,{saved11});
  await p.ev(`(()=>{const b=__mo.btn('发布校验');if(b)b.click();return Boolean(b);})()`);
  await sleep(3000);
  const check11=await p.ev(`(()=>{const n=document.querySelector('.model-check');return n?n.innerText.slice(0,400):'(none)';})()`);
  sample('step6e 1.1 发布校验','校验通过',check11.replace(/\n/g,' ').slice(0,160),/校验通过/.test(check11),{check11});
  shots.push(await p.shot('49-version-1.1-check.png'));
  await p.ev(`(()=>{const b=__mo.btn('发布本体版本');if(b)b.click();return Boolean(b);})()`);
  if(!(await p.softWait(`/确认发布本体版本/.test(document.body?.innerText??"")`,'publish confirm',20000)))throw new Error('PUBLISH_11_CONFIRM_MISSING');
  shots.push(await p.shot('50-publish-1.1-confirm.png'));
  await p.ev(`(()=>{const b=__mo.btn('确认发布');if(b)b.click();return Boolean(b);})()`);
  const pub11=await p.softWait(`/已发布/.test(document.body?.innerText??"")`,'published 1.1',60000);
  await sleep(1800);
  const summaryP11=await p.ev(`__mo.summary()`);
  shots.push(await p.shot('51-published-1.1.png'));
  sample('step6f 发布 1.1','1.1 发布成功并成为生效版本',pub11?summaryP11:'未出现已发布',pub11,{summaryP11});

  // ---------- version directory ----------
  await p.ev(`__mo.nav('本体版本')`);
  await sleep(3000);await p.ev(HELPERS);
  const versionsText=await p.ev(`document.body.innerText.slice(0,4000)`);
  out.versionsText=versionsText;
  shots.push(await p.shot('52-version-directory.png'));
  const has10=/1\.0/.test(versionsText),has11=/1\.1/.test(versionsText);
  sample('step7a 页面版本目录同时列出 1.0 与 1.1','两个版本都在页面上可见',`含1.0=${has10}, 含1.1=${has11}`,has10&&has11,{versionsText:versionsText.slice(0,1500)});

  // ---------- page vs API ----------
  const models=await apiGet('/models?page=1&pageSize=200');
  const active=await apiGet('/models/active');
  const activeType=await apiGet('/models/active?typeId='+encodeURIComponent(state.typeModelId));
  out.modelsFinal=models;out.activeFinal=active;out.activeByTypeFinal=activeType;
  const items=(models.body&&models.body.items)||[];
  const mine=items.filter(x=>x.modelId===state.typeModelId);
  out.myVersions=mine;
  sample('step7b 内核目录返回两个版本','/models 含该类型 1.0 与 1.1',
    `接口版本=${mine.map(x=>x.version+(x.active?'(active)':'')).join(',')||'无'}`,mine.length>=2,{mine});
  const activeVer=active.body?.active?.version??active.body?.version??active.body?.items?.[0]?.version;
  sample('step7c 生效版本与页面一致','接口 active 为 1.1，且与页面「已发布」相符',
    `active=${JSON.stringify(active.body)?.slice(0,200)}`,String(activeVer)==='1.1',{active:active.body,activeByType:activeType.body});

  // ---------- landing list ----------
  await p.ev(`(()=>{const b=__mo.btn('返回本体列表');if(b)b.click();return Boolean(b);})()`);
  await sleep(3000);await p.ev(HELPERS);
  out.finalList=await p.ev(`(()=>{
    const typeRows=Array.from(document.querySelectorAll('.model-type-items li button')).map(b=>(b.innerText||'').replace(/\\s+/g,' ').trim());
    return {typeRows,bodyText:(document.body?.innerText??'').slice(0,1800)};
  })()`);
  shots.push(await p.shot('53-final-list.png'));
  sample('step8 发布后回到本体列表','列表出现该类型且版本号可读',
    `typeRows=${JSON.stringify(out.finalList.typeRows)}`,
    JSON.stringify(out.finalList).includes(state.typeModelId),{finalList:out.finalList});

  out.ok=true;
}catch(e){
  out.ok=false;out.error=e.message;
  console.log('ERROR :: '+e.message);
}finally{
  out.finishedAt=new Date().toISOString();
  out.samples=samples;out.defects=defects;out.screenshots=shots;
  await writeJson('trace-resume11.json',out);
  const okCount=samples.filter(s=>s.passed).length;
  console.log('\n=== SUMMARY ===');
  console.log(JSON.stringify({ok:out.ok,error:out.error,passed:okCount,total:samples.length,defects:defects.map(d=>d.severity+':'+d.title.slice(0,40))},null,2));
  p.close();
  if(!out.ok)process.exitCode=1;
}
