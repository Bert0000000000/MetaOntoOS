// User-view acceptance driver (B lane). One login, then independent phases so a failure in one
// phase still yields evidence for the rest. All selectors come from the deployed workbench source.
import {ORIGIN,OUT,readCredentials,launch,writeJson,sleep} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const args=process.argv.slice(2);
const opt=name=>{const hit=args.find(a=>a.startsWith('--'+name+'='));return hit?hit.slice(name.length+3):undefined;};
const RUN_ID=opt('runId')??process.env.RUN_ID??('b'+Date.now().toString(36));
const ORD=opt('order')??'b';                       // instance code suffix
const CODE=`DEV-ACC-${ORD}`;
const PROFILE=opt('profile')??'chrome-profile-main';
const PHASES=(opt('phases')??'login,instance,recognition,adopt,link').split(',');
const FIXTURE=resolve('backend/tests/fixtures/recognition-equipment.xlsx');
const SITE=ORIGIN;

const evidence={runId:RUN_ID,startedAt:new Date().toISOString(),login:{ok:false},samples:[],defects:[],screenshots:[],notes:{}};
const mark=(step,expected,actual,passed,extra={})=>{
  const text=typeof actual==='string'?actual:JSON.stringify(actual,null,0);
  evidence.samples.push({step,expected,actual:text.slice(0,4000),passed,...extra});
  console.log(`${passed?'PASS':'FAIL'} ${step} :: ${text.slice(0,400)}`);
};
const defect=(severity,title,detail,repro)=>evidence.defects.push({severity,title,detail,repro});

const page=await launch({port:9353,profile:PROFILE,width:1600,height:1200});
const save=async(name,text)=>{await writeFile(resolve(OUT,name),typeof text==='string'?text:JSON.stringify(text,null,2));};
const dump=async name=>{
  const url=await page.url();
  const text=await page.body();
  const controls=await page.ev(`JSON.stringify([...document.querySelectorAll('button,a,[role="button"],[role="tab"],select,input,textarea')].slice(0,260).map(el=>({t:el.tagName,ty:el.type??null,n:el.getAttribute('name'),id:el.getAttribute('data-testid'),al:(el.getAttribute('aria-label')||'').slice(0,40),l:(el.textContent||el.placeholder||'').replace(/\\s+/g,' ').trim().slice(0,44),d:Boolean(el.disabled)})))`);
  await save(`dump-${name}.txt`,`URL: ${url}\n\nCONTROLS:\n${controls}\n\nTEXT:\n${text}`);
  evidence.screenshots.push(await page.shot(`step-${name}.png`));
  return {url,text,controls:JSON.parse(controls)};
};
const click=(label,{exact=false,within='document'}={})=>page.ev(`(()=>{const root=${within};const nodes=[...root.querySelectorAll('button,a,[role="button"]')];
  const hit=nodes.find(x=>{const t=(x.textContent??'').replace(/\\s+/g,' ').trim();return ${exact}?t===${JSON.stringify(label)}:t.includes(${JSON.stringify(label)});});
  if(!hit)return 'missing';if(hit.disabled)return 'disabled';hit.scrollIntoView({block:'center'});hit.click();return 'clicked';})()`);
const textNow=async()=>page.ev('document.body?.innerText??""');
const waitText=async(re,label,timeout=60000)=>{
  const start=Date.now();
  while(Date.now()-start<timeout){const t=await textNow().catch(()=>'');if(re.test(t))return t;await sleep(400);}
  throw new Error('waitText timeout: '+label);
};

async function loginPhase(){
  await page.goto(SITE+'/workbench',{settle:3500});
  const url=await page.url();
  if(!/\/login/i.test(url)){
    evidence.login={ok:true,reusedSession:true,url};
    mark('login','复用已登录会话',url,true);
    return;
  }
  const creds=await readCredentials();
  await page.waitFor(`Boolean(document.querySelector('input[name="email"]'))`,'email',30000);
  await page.setValue('input[name="email"]',creds.email);
  await page.setValue('input[name="password"]',creds.password);
  evidence.screenshots.push(await page.shot('10-login-filled.png'));
  const started=Date.now();
  await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/登录并进入工作台/.test(x.textContent??'')&&!x.disabled);if(!b)return false;b.click();return true;})()`);
  // Poll for the outcome: a truthy return ends the wait, so "still waiting" must return ''.
  const outcome=await page.waitFor(`(()=>{if(!/\\/login/.test(location.href))return 'left-login';const a=document.querySelector('[role="alert"]');return a?'alert':'';})()`,'login',90000).catch(()=>'timeout');
  await sleep(4500);
  const finalUrl=await page.url();
  const alertText=await page.ev(`(()=>{const a=document.querySelector('[role="alert"]');return a?a.textContent.trim():'';})()`);
  evidence.login={ok:outcome==='left-login',outcome,url:finalUrl,alert:alertText||null,elapsedMs:Date.now()-started};
  evidence.screenshots.push(await page.shot('11-after-login.png'));
  mark('login','登录后离开登录页进入工作台',`outcome=${outcome} url=${finalUrl}${alertText?' alert='+alertText:''}`,outcome==='left-login');
  if(outcome!=='left-login')throw new Error('login failed: '+outcome+' '+(alertText||''));
}

async function openCenter(centerId){
  await page.waitFor(`Boolean(document.querySelector('[data-testid="metaontoos-center-${centerId}"]'))`,'center nav',90000).catch(()=>false);
  const by=await page.ev(`(()=>{const el=document.querySelector('[data-testid="metaontoos-center-${centerId}"]');if(el){el.click();return 'testid';}return '';})()`);
  await sleep(5000);
  return by;
}

async function enterOntology(){
  const via=await openCenter('ONTO');
  if(!via){
    const r=await click('本体中心');
    evidence.notes.ontologyEntryFallback=r;
  }
  await sleep(4000);
  await page.waitFor(`/本体列表|本体中心/.test(document.body?.innerText??"")`,'ontology landing',60000);
  return dump('ontology-landing');
}

async function enterDataCenter(){
  const via=await openCenter('DATA');
  await sleep(4500);
  const landed=await page.waitFor(`Boolean(document.querySelector('[data-testid="data-center"]'))`,'data center',60000).catch(()=>false);
  return {via,landed,data:await dump('data-center')};
}

async function openWorkbenchType(name){
  const search=await page.ev(`(()=>{const i=[...document.querySelectorAll('input')].find(x=>/搜索本体/.test(x.getAttribute('aria-label')||x.placeholder||''));if(!i)return false;
    const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(i,${JSON.stringify(name)});i.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  await sleep(1500);
  const hit=await page.ev(`(()=>{const nodes=[...document.querySelectorAll('button,a,[role="button"],li,div')].filter(x=>(x.textContent??'').replace(/\\s+/g,' ').trim().includes(${JSON.stringify(name)}));
    const target=nodes.sort((a,b)=>a.textContent.length-b.textContent.length)[0];if(!target)return 'missing';target.scrollIntoView({block:'center'});target.click();return target.textContent.replace(/\\s+/g,' ').trim().slice(0,80);})()`);
  await sleep(3500);
  return {search,hit};
}

/* ---------------- phase: object instances via 数据中心 → 业务对象 → 平台记录 ---------------- */
async function instancePhase(){
  await enterDataCenter();
  const nav=await click('业务对象',{exact:true});
  await sleep(5000);
  const d=await dump('data-objects');
  const hasPanel=/平台记录/.test(d.text);
  mark('instance/entry','数据中心 → 业务对象 打开「平台记录」面板',`nav=${nav} panel=${hasPanel}`,nav==='clicked'&&hasPanel);
  const blocked=/当前工作区没有生效的已发布本体，无法维护平台记录/.test(d.text);
  if(!hasPanel){
    defect('high','平台记录面板未渲染','数据中心 → 业务对象 页面未见「平台记录」区域，无法创建/编辑对象实例。','登录后进入数据中心，点击「业务对象」，滚动到底部查找 data-testid="platform-records"。');
    return {blocked:null,created:false};
  }
  if(blocked){
    defect('high','工作区没有生效的已发布本体，平台记录无法写入','「平台记录」面板显示「当前工作区没有生效的已发布本体，无法维护平台记录。」，普通业务用户在 UI 上无法新增/编辑任何对象实例。','数据中心 → 业务对象 → 平台记录，观察首行提示文案。');
    mark('instance/create','新增对象实例',`面板提示：当前工作区没有生效的已发布本体，无法维护平台记录。`,false);
    return {blocked:true,created:false};
  }
  // Select the demo type if present, otherwise the first type, then create the record.
  const typeSelect=await page.ev(`(()=>{const s=document.querySelector('select[name="platform-record-type"]');if(!s)return null;return [...s.options].map(o=>({v:o.value,t:o.textContent.trim()}));})()`);
  evidence.notes.platformRecordTypes=typeSelect;
  const chosen=await page.selectByLabel('select[name="platform-record-type"]',{value:(typeSelect??[]).find(o=>/ot-demo|演示设备/.test(o.v+o.t))?.v??typeSelect?.[0]?.v});
  evidence.notes.platformRecordChosen=chosen;
  await sleep(2000);
  await page.setValue('input[name="platform-record-object"]',CODE);
  await sleep(800);
  const fields=await page.ev(`(()=>{const f=document.querySelector('form[aria-label="维护平台记录"]');if(!f)return null;
    return [...f.querySelectorAll('input[name^="platform-record-"],select[name^="platform-record-"]')].map(el=>({name:el.name,kind:el.tagName==='SELECT'?'select':'text',label:(el.closest('label')?.textContent??'').replace(/\\s+/g,' ').trim().slice(0,60)}));})()`);
  evidence.notes.platformRecordFields=fields;
  mark('instance/form','读取到按已发布本体生成的属性表单',JSON.stringify(fields).slice(0,400),Array.isArray(fields)&&fields.length>0);
  if(!Array.isArray(fields)||!fields.length)return {blocked:false,created:false,fields};
  // Fill every field with a deterministic, meaningful value.
  const values={};
  for(const field of fields){
    const label=field.label||field.name;
    let value;
    if(/编码|code|编号/i.test(label))value=CODE;
    else if(/名称|name/i.test(label))value=`验收设备 ${ORD}`;
    else if(/状态|state|status/i.test(label))value=/^(select)$/.test(field.kind)?'在用':'在用';
    else if(/金额|amount|price/i.test(label))value='12345.67';
    else if(/位置|location|place/i.test(label))value='A区-01';
    else value='验收值';
    values[field.name]=value;
    if(field.kind==='select'){
      await page.ev(`(()=>{const el=document.querySelector('select[name=${JSON.stringify(field.name)}]');if(!el)return false;
        const opt=[...el.options].find(o=>/true|是|在用|启用/.test(o.textContent))??el.options[1]??el.options[0];
        if(!opt)return false;const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(el,opt.value);el.dispatchEvent(new Event('change',{bubbles:true}));return opt.value;})()`);
    }else{
      await page.setValue(`input[name="${field.name}"]`,value);
    }
  }
  evidence.notes.platformRecordValues=values;
  evidence.screenshots.push(await page.shot('20-instance-form-filled.png'));
  const submit=await page.ev(`(()=>{const f=document.querySelector('form[aria-label="维护平台记录"]');if(!f)return 'no-form';
    const b=[...f.querySelectorAll('button[type="submit"],button')].find(x=>/创建记录|提交更新/.test(x.textContent??'')&&!x.disabled);
    if(!b)return 'no-submit';b.click();return b.textContent.trim();})()`);
  mark('instance/submit','提交新增实例',`submit=${submit} values=${JSON.stringify(values)}`,submit!=='no-submit');
  await waitText(/写入已提交|创建记录|错误|失败|冲突|未知/,'write result',60000).catch(()=>{});
  await sleep(3000);
  const after=await dump('instance-after-write');
  const receipt=await page.ev(`(()=>{const a=document.querySelector('[aria-label="平台记录回执"]');return a?a.innerText.trim():'';})()`);
  const submitted=/写入已提交|操作已重放/.test(after.text);
  const objectId=await page.ev(`(()=>{const i=document.querySelector('input[name="platform-record-object"]');return i?i.value:'';})()`);
  const revision=(receipt.match(/回执修订\s*(\d+)/)??[])[1]??(after.text.match(/修订\s*(\d+)/)??[])[1]??null;
  mark('instance/create','新增实例后出现内核回执',`objectId=${objectId} revision=${revision} receipt=${receipt.slice(0,300)}`,submitted&&Boolean(revision));
  if(!submitted)defect('high','新增平台记录未得到内核回执','提交后回执区未出现「写入已提交」，用户无法确认是否写入成功。','数据中心 → 业务对象 → 平台记录 → 填表 → 创建记录。');
  // 1b: edit one field and submit again.
  if(submitted){
    const editField=fields.find(f=>/状态|state/i.test(f.label||''))??fields[1]??fields[0];
    const newValue=editField.kind==='select'?'停用':'已编辑-'+ORD;
    if(editField.kind==='select'){
      await page.ev(`(()=>{const el=document.querySelector('select[name=${JSON.stringify(editField.name)}]');const opt=[...el.options].find(o=>/false|否|停用/.test(o.textContent));if(!opt)return false;const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(el,opt.value);el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
    }else{
      const current=await page.ev(`(()=>{const el=document.querySelector('input[name=${JSON.stringify(editField.name)}]');return el?el.value:'';})()`);
      await page.setValue(`input[name="${editField.name}"]`,String(current)+'-改');
    }
    await sleep(600);
    evidence.screenshots.push(await page.shot('21-instance-edit-filled.png'));
    const resubmit=await page.ev(`(()=>{const f=document.querySelector('form[aria-label="维护平台记录"]');const b=[...f.querySelectorAll('button[type="submit"],button')].find(x=>/提交更新/.test(x.textContent??'')&&!x.disabled);if(!b)return 'no-submit';b.click();return 'clicked';})()`);
    await waitText(/写入已提交|错误|失败|冲突/,'edit result',60000).catch(()=>{});
    await sleep(2500);
    const editDump=await dump('instance-after-edit');
    const editReceipt=await page.ev(`(()=>{const a=document.querySelector('[aria-label="平台记录回执"]');return a?a.innerText.trim():'';})()`);
    const revision2=(editReceipt.match(/回执修订\s*(\d+)/)??[])[1]??null;
    mark('instance/edit',`编辑字段「${editField.label}」并保存`,`resubmit=${resubmit} revision=${revision2} receipt=${editReceipt.slice(0,240)}`,resubmit==='clicked'&&Number(revision2)>Number(revision??0),{field:editField.name,newValue});
    // 1c: read back through the query/filter path.
    const readBtn=await click('重新读取',{within:'document'});
    await sleep(2500);
    const readBack=await page.ev(`(()=>{const s=document.querySelector('[aria-label="当前记录"]');return s?s.innerText.trim():'';})()`);
    await dump('instance-readback');
    const consistent=readBack.includes(CODE);
    mark('instance/readback','按对象 ID 读回，列表/详情与写入一致',`objectId=${objectId} readback=${readBack.replaceAll('\n',' | ').slice(0,500)}`,consistent,{objectId,revision:revision2});
    evidence.notes.instance={objectId,revision,revision2,readBack,type:chosen};
  }
  return {blocked:false,created:submitted,objectId,revision};
}

/* ---------------- phase: file-assisted modeling (upload → parse → AI analysis) ---------------- */
async function recognitionPhase(){
  const before=await dump('recognition-entry');
  const opened=await click('上传文档识别',{exact:true});
  if(opened!=='clicked'){
    const alt=await click('上传文档识别');
    if(alt!=='clicked'){
      mark('recognition/open','从本体列表打开「上传文档识别」',`click=${opened}`,false);
      defect('high','无法打开上传文档识别面板','本体列表页「上传文档识别」按钮未找到或不可点击（可能为只读身份或识别服务未接入）。','本体中心 → 本体列表 → 「上传文档识别」。');
      return {ok:false};
    }
  }
  await page.waitFor(`Boolean(document.querySelector('[data-testid="ontology-recognition"]'))`,'recognition dialog',45000);
  await sleep(2500);
  const panel=await dump('recognition-panel');
  mark('recognition/open','打开「识别候选审核」面板',`panel=${/识别候选审核/.test(panel.text)}`,/识别候选审核/.test(panel.text));
  const disabled=/识别服务尚未接入/.test(panel.text);
  if(disabled){
    defect('blocker','线上识别服务未接入','「识别候选审核」面板显示「识别服务尚未接入」，用户无法上传文件或查看候选。','本体中心 → 上传文档识别。');
    return {ok:false,reason:'识别服务尚未接入'};
  }
  const t0=Date.now();
  await page.setFileInput('input[type="file"][aria-label="选择识别文件"]',FIXTURE);
  await sleep(1200);
  const uploaded=await page.ev(`(()=>{const t=document.body.innerText;return (t.match(/已选择\\s*1\\s*个文件[^\\n]*/)??[''])[0];})()`);
  evidence.screenshots.push(await page.shot('30-file-selected.png'));
  mark('recognition/select','选择真实文件 recognition-equipment.xlsx',uploaded||'(no notice)',Boolean(uploaded));
  const go=await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/上传并解析/.test(x.textContent??'')&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked';})()`);
  mark('recognition/upload','点击「上传并解析」',go,go==='clicked');
  await sleep(1500);
  // Wait for the task to appear and be parsed.
  const taskReady=await page.waitFor(`(()=>{const t=document.body?.innerText??'';return /已解析|解析成功|待审核|生成识别任务|上传完成|解析失败|失败/.test(t);})()`,'parse',180000).catch(e=>'timeout');
  const parseMs=Date.now()-t0;
  await sleep(2500);
  const parsed=await dump('recognition-parsed');
  const failed=/解析失败|失败/.test(parsed.text);
  mark('recognition/parse','文件解析生成识别任务',`waited=${taskReady} ${parseMs}ms failed=${failed} text=${parsed.text.slice(0,300)}`,!failed&&taskReady!=='timeout',{parseMs});
  if(failed)defect('high','上传文件解析失败','上传 recognition-equipment.xlsx 后界面出现解析失败提示。','上传并解析后查看任务状态与错误文案。');
  evidence.notes.parseMs=parseMs;
  // Open the newest task from the left list.
  const opened2=await page.ev(`(()=>{const aside=document.querySelector('[data-testid="ontology-recognition"]');if(!aside)return 'no-panel';
    const buttons=[...aside.querySelectorAll('button')].filter(b=>/recognition-equipment|设备表|已解析|待审核|已分析|分析中|失败/.test(b.textContent??'')&&!b.disabled);
    if(!buttons.length)return 'no-task';buttons[0].scrollIntoView({block:'center'});buttons[0].click();return buttons[0].textContent.replace(/\\s+/g,' ').trim().slice(0,80);})()`);
  await sleep(3500);
  const taskDump=await dump('recognition-task');
  mark('recognition/task','打开识别任务',`opened=${opened2} candidates=${(taskDump.text.match(/候选项\s*(\d+)/)??[])[1]??'?'}`,opened2!=='no-task');
  // Start AI analysis.
  const startBtn=await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/开始 AI 分析|重新分析/.test(x.textContent??'')&&!x.disabled);if(!b)return {ok:false,reason:'missing-or-disabled',text:(document.body.innerText.match(/AI 分析[^\\n]*/)??[''])[0]};b.click();return {ok:true,label:b.textContent.trim()};})()`);
  evidence.notes.analysisStart=startBtn;
  const a0=Date.now();
  const analysis=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(/分析失败|无法分析|模型未配置|AI 分析已失败/.test(t))return 'failed';if(/候选项\\s*[1-9]|已生成候选|分析完成/.test(t))return 'done';return '';})()`,'analysis',240000).catch(()=>'timeout');
  const analysisMs=Date.now()-a0;
  await sleep(2500);
  const analysed=await dump('recognition-analysed');
  const candidateCount=(analysed.text.match(/候选项\s*(\d+)/)?.[1])??(analysed.text.match(/候选定义\s*(\d+)/)?.[1])??null;
  evidence.notes.analysisMs=analysisMs;
  mark('recognition/analyze','AI 分析产出候选',`start=${JSON.stringify(startBtn)} result=${analysis} ${analysisMs}ms candidates=${candidateCount}`,analysis==='done'&&Number(candidateCount||0)>0,{analysisMs});
  if(analysis!=='done'||!(Number(candidateCount||0)>0)){
    const err=await page.ev(`(()=>{const e=document.querySelector('[role="alert"]');return e?e.textContent.trim():'';})()`);
    const errFull=await page.ev(`(()=>{const s=[...document.querySelectorAll('[role="alert"],.moo-object-error')].map(x=>x.textContent.trim()).filter(Boolean);return s.join(' | ').slice(0,800);})()`);
    defect('high','AI 分析未产出候选',`分析结果=${analysis}，提示=${errFull||err||'(无)'}；耗时 ${analysisMs}ms。`,'上传后点击「开始 AI 分析」，等待 4 分钟观察候选与错误提示。');
    evidence.notes.analysisError={result:analysis,text:errFull||err};
  }
  // Record what the candidate card offers.
  const candidateText=await page.ev(`(()=>{const s=document.querySelector('[aria-label="识别候选"]');return s?s.innerText.slice(0,2500):'';})()`);
  await save('candidates.txt',candidateText||'(none)');
  evidence.notes.candidates=candidateText?.slice(0,2500);
  return {ok:analysis==='done'&&Number(candidateCount||0)>0,candidates:candidateCount,analysisMs,parseMs};
}

/* ---------------- phase: adopt candidates into a new object type and publish ---------------- */
async function adoptPhase(){
  const state={};
  // Ensure a target type exists: create one draft named after the run so adoption has a home.
  const targetSelect=await page.ev(`(()=>{const s=document.querySelector('select[name="recognition-target-type"]');if(!s)return null;return [...s.options].map(o=>({v:o.value,t:o.textContent.trim()}));})()`);
  state.targetTypes=targetSelect;
  if(!targetSelect||targetSelect.length<2){
    mark('adopt/target','目标对象类型可选',JSON.stringify(targetSelect),false);
    defect('high','采纳目标对象类型不可选','识别面板「目标对象类型」没有可选项，用户无法采纳候选。','识别面板 → 本体变更摘要 → 目标对象类型。');
    return state;
  }
  const pick=targetSelect.find(o=>/演示设备台账|ot-demo/.test(o.v+o.t))??targetSelect[1];
  const chosen=await page.selectByLabel('select[name="recognition-target-type"]',{value:pick.v});
  await sleep(3000);
  state.target=chosen;
  mark('adopt/target','选择目标对象类型',JSON.stringify(chosen),chosen?.ok===true);
  // Tick every object candidate.
  const ticked=await page.ev(`(()=>{const boxes=[...document.querySelectorAll('[aria-label="识别候选"] input[type="checkbox"]')];boxes.forEach(b=>{if(!b.checked&&!b.disabled){b.click();}});return boxes.length;})()`);
  state.ticked=ticked;
  await sleep(1500);
  await dump('adopt-ticked');
  const summary=await page.ev(`(()=>{const t=document.body.innerText;return (t.match(/已选择采纳[^\\n]*/)??[''])[0];})()`);
  mark('adopt/select','勾选候选并显示采纳摘要',`boxes=${ticked} summary=${summary}`,Boolean(summary));
  const review=await click('核对采纳变更');
  await sleep(1500);
  const dialog=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"][aria-label="确认采纳识别候选"]');return d?d.innerText.slice(0,1200):'';})()`);
  await dump('adopt-confirm');
  mark('adopt/review','核对采纳确认对话框',`click=${review} dialog=${dialog.slice(0,200)}`,/确认采纳/.test(dialog));
  if(!dialog)return state;
  const confirm=await click('确认采纳并写入内核');
  await sleep(2000);
  const written=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(/采纳结果已在内部草稿中/.test(t))return 'committed';if(/错误|失败|冲突/.test(t))return 'failed';return '';})()`,'adoption commit',180000).catch(()=>'timeout');
  const afterCommit=await dump('adopt-committed');
  state.committed=written==='committed';
  mark('adopt/commit','采纳候选写入内核草稿',`confirm=${confirm} result=${written}`,state.committed);
  if(!state.committed)defect('high','采纳候选未能写入内核',`确认采纳后结果=${written}; 提示=${(afterCommit.text.match(/(错误|失败)[^\n]*/g)??[]).join(' | ').slice(0,300)}`,'核对采纳变更 → 确认采纳并写入内核。');
  // Publish the adoption as a new version.
  if(state.committed){
    const pub=await click('发布采纳结果为新版本');
    await sleep(2500);
    const published=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(/已发布|发布完成|新版本|版本\s*\\d+\\.\\d+/.test(t))return 'published';if(/错误|失败/.test(t))return 'failed';return '';})()`,'publish',180000).catch(()=>'timeout');
    const afterPublish=await dump('adopt-published');
    const notice=await page.ev(`(()=>{const n=[...document.querySelectorAll('[role="status"]')].map(x=>x.textContent.trim()).filter(t=>/发布|版本/.test(t));return n.join(' | ').slice(0,600);})()`);
    state.published=published==='published';
    state.publishNotice=notice;
    mark('adopt/publish','发布采纳结果为新版本',`click=${pub} result=${published} notice=${notice}`,state.published);
    if(!state.published)defect('high','发布采纳结果失败',`发布后结果=${published}; 提示=${notice}`,'采纳完成后点击「发布采纳结果为新版本」。');
    // Verify the type shows a new version in the ontology list.
    const ontology=await enterOntology();
    const listed=/已发布/.test(ontology.text)&&new RegExp(pick.t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).test(ontology.text);
    mark('adopt/verify','新版本出现在本体列表且为已发布',`type=${pick.t} listed=${listed}`,listed);
    evidence.notes.adoption={target:pick,committed:state.committed,published:state.published,notice};
  }
  return state;
}

/* ---------------- phase: link-existing chain (source registration + publish new version) ---------------- */
async function linkPhase(){
  const state={};
  await page.waitFor(`Boolean(document.querySelector('[data-testid="ontology-recognition"]'))`,'recognition panel',20000).catch(()=>false);
  if(!await page.ev(`Boolean(document.querySelector('[data-testid="ontology-recognition"]'))`)){
    await click('上传文档识别');
    await page.waitFor(`Boolean(document.querySelector('[data-testid="ontology-recognition"]'))`,'recognition panel',45000);
  }
  const task=await page.ev(`(()=>{const aside=document.querySelector('[data-testid="ontology-recognition"]');const b=[...aside.querySelectorAll('button')].filter(x=>/recognition-equipment|已解析|已分析|待审核/.test(x.textContent??'')&&!x.disabled);if(!b.length)return 'no-task';b[0].click();return 'clicked';})()`);
  await sleep(3000);
  const types=await page.ev(`(()=>{const s=document.querySelector('select[name="recognition-target-type"]');if(!s)return null;return [...s.options].map(o=>({v:o.value,t:o.textContent.trim()}));})()`);
  const pick=(types??[]).find(o=>/演示设备台账|ot-demo/.test(o.v+o.t))??(types??[])[1];
  if(!pick){mark('link/target','选择目标对象类型',JSON.stringify(types),false);return state;}
  await page.selectByLabel('select[name="recognition-target-type"]',{value:pick.v});
  await sleep(4000);
  const registerVisible=await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/登记当前文件来源/.test(x.textContent??''));return b?{found:true,disabled:b.disabled}:{found:false};})()`);
  mark('link/register-visible','选择目标类型后出现「登记当前文件来源」',JSON.stringify(registerVisible),registerVisible?.found===true);
  const reg=await click('登记当前文件来源');
  await sleep(2500);
  const regResult=await page.waitFor(`(()=>{const t=document.body?.innerText??'';if(/已登记|登记成功|来源已/.test(t))return 'ok';if(/失败|错误/.test(t))return 'failed';return '';})()`,'register',120000).catch(()=>'timeout');
  const regDump=await dump('link-registered');
  const regNotice=await page.ev(`(()=>{const s=[...document.querySelectorAll('[role="status"]')].map(x=>x.textContent.trim()).filter(t=>/登记|来源/.test(t));return s.join(' | ').slice(0,400);})()`);
  state.registered=regResult==='ok';
  mark('link/register','登记当前文件来源',`click=${reg} result=${regResult} notice=${regNotice}`,state.registered);
  if(!state.registered)defect('high','「登记当前文件来源」不可用或失败',`结果=${regResult}; 提示=${regNotice}`,'识别面板 → 目标对象类型 → 登记当前文件来源。');
  // Switch one object candidate to link-existing and adopt.
  const modeSet=await page.ev(`(()=>{const s=[...document.querySelectorAll('select[aria-label^="采纳方式"]')];if(!s.length)return 'no-mode-select';let n=0;
    for(const el of s){const opt=[...el.options].find(o=>o.value==='link-existing');if(!opt)continue;const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(el,'link-existing');el.dispatchEvent(new Event('change',{bubbles:true}));n++;break;}
    return n?'set':'no-option';})()`);
  await sleep(3000);
  const linkControls=await page.ev(`(()=>{const g=document.querySelector('[role="group"][aria-label^="关联已有对象"]');return g?g.innerText.slice(0,600):'';})()`);
  await dump('link-mode');
  mark('link/mode','采纳方式切换为「采纳并关联已有对象」',`set=${modeSet} controls=${linkControls.slice(0,200)}`,modeSet==='set');
  if(modeSet!=='set'){
    // The candidate may need to be selected first.
    await page.ev(`(()=>{const b=[...document.querySelectorAll('[aria-label="识别候选"] input[type="checkbox"]')];b.forEach(x=>{if(!x.checked&&!x.disabled)x.click();});return b.length;})()`);
    await sleep(2000);
    const retry=await page.ev(`(()=>{const s=[...document.querySelectorAll('select[aria-label^="采纳方式"]')];if(!s.length)return 'no-mode-select';
      const el=s[0];const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(el,'link-existing');el.dispatchEvent(new Event('change',{bubbles:true}));return 'set';})()`);
    await sleep(3000);
    state.modeRetry=retry;
    await dump('link-mode-retry');
  }
  evidence.notes.link=state;
  return state;
}

const phases={login:loginPhase,onto:enterOntology,instance:instancePhase,recognition:recognitionPhase,adopt:adoptPhase,link:linkPhase};
const results={};
try{
  for(const name of PHASES){
    if(!phases[name]){evidence.notes.unknownPhase=name;continue;}
    const startedAt=new Date().toISOString();
    try{
      results[name]=await phases[name]();
      evidence.notes['phase:'+name]={ok:true,startedAt};
    }catch(error){
      const message=String(error?.message??error);
      results[name]={error:message};
      evidence.notes['phase:'+name]={ok:false,startedAt,error:message};
      mark(name,'阶段完成',message,false);
      await page.shot(`step-${name}-error.png`).catch(()=>{});
    }
  }
  evidence.results=JSON.parse(JSON.stringify(results,(key,value)=>typeof value==='string'&&value.length>3000?value.slice(0,3000):value));
}finally{
  evidence.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'run-all-evidence.json'),evidence);
  console.log('SUMMARY',JSON.stringify({runId:RUN_ID,samples:evidence.samples.map(s=>({step:s.step,passed:s.passed})),defects:evidence.defects.map(d=>d.title)}));
  await page.close();
}
