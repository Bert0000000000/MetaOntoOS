// Step 2 standalone: file-assisted modeling. Retries the task-list read (the panel can answer
// KERNEL_NOT_READY while the kernel mirror catches up), uploads the fixture only if no task
// exists yet, then runs AI analysis and records whatever the candidates really are.
import {OUT,launch,writeJson,sleep,ensureLogin,openCenter} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=name=>{const hit=process.argv.slice(2).find(a=>a.startsWith('--'+name));return hit?hit.slice(name.length+3):undefined;};
const RUN_ID=arg('runId')??'acc2128';
const FIXTURE=resolve('backend/tests/fixtures/recognition-equipment.xlsx');
const evidence={runId:RUN_ID,step:'recognition',samples:[],screenshots:[],timeline:[]};
const page=await launch({port:9355,profile:'chrome-profile-main',width:1600,height:1200});
const body=()=>page.ev('document.body?.innerText??""');
const panelText=()=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');return p?p.innerText:'';})()`);
const mark=(step,expected,actual,passed,extra={})=>{evidence.samples.push({step,expected,actual:String(actual).slice(0,3000),passed,...extra});console.log(`${passed?'PASS':'FAIL'} ${step} :: ${String(actual).replaceAll('\n',' | ').slice(0,300)}`);};
const shot=async n=>{const s=await page.shot(n);evidence.screenshots.push(s);return s;};
const clickInPanel=label=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');if(!p)return 'no-panel';
  const b=[...p.querySelectorAll('button')].find(x=>(x.textContent??'').replace(/\\s+/g,' ').trim().includes(${JSON.stringify(label)})&&!x.disabled);
  if(!b)return 'missing';b.scrollIntoView({block:'center'});b.click();return 'clicked';})()`);

try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  const auth=await ensureLogin(page);
  evidence.login=auth;
  if(!auth.ok)throw new Error('LOGIN_FAILED: '+JSON.stringify(auth));
  if(/\/login/i.test(await page.url()))throw new Error('SESSION_EXPIRED');
  const onOntology=await openCenter(page,'ONTO',`/本体列表|本体目录|ONTOLOGY WORKBENCH/.test(document.body?.innerText??"")`,'ontology landing');
  evidence.ontologyEntry=onOntology;
  if(!onOntology)throw new Error('ONTOLOGY_ENTRY_FAILED');
  await sleep(1500);
  const opened=await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='上传文档识别'&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked';})()`);
  await page.waitFor(`Boolean(document.querySelector('[data-testid="ontology-recognition"]'))`,'panel',45000);
  await sleep(2500);
  mark('recognition/open','打开识别候选审核面板',opened,opened==='clicked');

  // The kernel mirror can lag behind a fresh write; retry the task list instead of failing.
  let ready=false,lastText='';
  for(let i=0;i<12;i++){
    lastText=await panelText();
    const notReady=/KERNEL_NOT_READY|本体镜像尚未同步|读取失败/.test(lastText);
    evidence.timeline.push({attempt:i+1,at:new Date().toISOString(),notReady,excerpt:lastText.slice(0,160)});
    if(!notReady){ready=true;break;}
    const retry=await clickInPanel('重试读取任务列表');
    if(retry!=='clicked')await clickInPanel('重试读取');
    await sleep(10000);
  }
  await shot('30-recognition-list.png');
  mark('recognition/task-list','识别任务列表可读取',`ready=${ready} attempts=${evidence.timeline.length} text=${lastText.slice(0,220)}`,ready);
  evidence.timelineExcerpt=lastText.slice(0,1200);

  // Reuse a listed task when present; otherwise upload the fixture.
  const existing=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');if(!p)return null;
    const b=[...p.querySelectorAll('button')].filter(x=>/recognition-equipment|设备表/.test(x.textContent??'')&&!x.disabled);
    return b.length?b.map(x=>x.textContent.replace(/\\s+/g,' ').trim().slice(0,70)):null;})()`);
  evidence.existingTasks=existing;
  if(!existing){
    await page.setFileInput('input[type="file"][aria-label="选择识别文件"]',FIXTURE);
    await sleep(1200);
    const selected=await body();
    mark('recognition/select','选择真实文件 recognition-equipment.xlsx',/已选择 1 个文件：recognition-equipment\.xlsx/.test(selected)?'已选择 1 个文件：recognition-equipment.xlsx':'未出现已选择提示',/已选择 1 个文件/.test(selected));
    await shot('31-file-selected.png');
    const go=await clickInPanel('上传并解析');
    mark('recognition/upload','点击「上传并解析」',go,go==='clicked');
    const t0=Date.now();
    const outcome=await page.waitFor(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');if(!p)return '';
      const t=p.innerText;if(/解析失败|上传失败/.test(t))return 'failed';if(/已选择 1 个文件|上传后自动解析/.test(t)&&/已解析|待审核|已分析/.test(t))return 'ok';
      if(/recognition-equipment/.test(t)&&/解析/.test(t))return 'parsed';return '';})()`,'parse',180000).catch(()=>'timeout');
    evidence.parseMs=Date.now()-t0;
    mark('recognition/parse','上传后解析生成任务',`outcome=${outcome} ${evidence.parseMs}ms`,outcome!=='timeout'&&outcome!=='failed');
  }else{
    mark('recognition/select','复用已存在的识别任务',JSON.stringify(existing).slice(0,300),true);
  }

  // Open the newest task.
  const openedTask=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');if(!p)return 'no-panel';
    const b=[...p.querySelectorAll('button')].filter(x=>/recognition-equipment|设备表/.test(x.textContent??'')&&!x.disabled);
    if(!b.length)return 'no-task';b[0].scrollIntoView({block:'center'});b[0].click();return 'clicked';})()`);
  await sleep(4000);
  await shot('32-task-open.png');
  const taskPanel=await panelText();
  await writeFile(resolve(OUT,'recognition-task-panel.txt'),taskPanel);
  mark('recognition/task','打开识别任务并读到候选概况',`opened=${openedTask} head=${taskPanel.slice(0,300).replaceAll('\n',' | ')}`,openedTask==='clicked');

  // Start (or restart) AI analysis and watch for candidates or a real error string.
  const start=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');const b=[...p.querySelectorAll('button')].find(x=>/开始 AI 分析|重新分析/.test(x.textContent??'')&&!x.disabled);
    if(!b)return {ok:false,reason:'missing-or-disabled',buttons:[...p.querySelectorAll('button')].map(x=>x.textContent.trim()).filter(Boolean).slice(0,30)};b.click();return {ok:true,label:b.textContent.trim()};})()`);
  evidence.analysisStart=start;
  mark('recognition/analyze-start','触发 AI 分析',JSON.stringify(start).slice(0,300),start?.ok===true);
  const a0=Date.now();
  let result='timeout';
  for(let i=0;i<40;i++){
    const t=await panelText();
    if(/分析失败|无法分析|模型未配置|AI 分析失败|没有可用的模型|未配置/.test(t)){result='failed';break;}
    const m=/候选项\s*(\d+)/.exec(t);
    if(m&&Number(m[1])>0&&/候选定义|采纳/.test(t)){result='done';break;}
    if(/分析运行\s*[1-9]/.test(t)&&/候选定义/.test(t)&&m){result='done';break;}
    await sleep(6000);
  }
  evidence.analysisMs=Date.now()-a0;
  await shot('33-analysis-result.png');
  const finalText=await panelText();
  await writeFile(resolve(OUT,'recognition-analysis-result.txt'),finalText);
  const count=(/候选项\s*(\d+)/.exec(finalText)??[])[1]??(/(\d+)\s*个候选/.exec(finalText)??[])[1]??null;
  evidence.candidateCount=count;
  mark('recognition/analyze','AI 分析产出候选',`result=${result} ${evidence.analysisMs}ms candidates=${count}`,result==='done'&&Number(count||0)>0,{analysisMs:evidence.analysisMs,candidates:count});
  if(result!=='done'){
    const errors=await page.ev(`(()=>[...document.querySelectorAll('[role="alert"],.moo-object-error')].map(x=>x.textContent.trim()).filter(Boolean).join(' | ').slice(0,800))()`);
    evidence.analysisError=errors;
    mark('recognition/error-text','记录原始错误文案',errors||'(页面无 alert/错误元素)',false);
  }
  const candidates=await page.ev(`(()=>{const s=document.querySelector('[aria-label="识别候选"]');return s?s.innerText.slice(0,4000):'';})()`);
  await writeFile(resolve(OUT,'candidates.txt'),candidates||'(none)');
  evidence.candidatesText=candidates?.slice(0,4000);
  console.log('SUMMARY',JSON.stringify({ready,candidateCount:count,result,parseMs:evidence.parseMs,analysisMs:evidence.analysisMs}));
}catch(error){
  evidence.error=String(error?.message??error);
  await shot('39-recognition-error.png').catch(()=>{});
  console.error('ERROR',evidence.error);
  process.exitCode=1;
}finally{
  evidence.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'recognition-evidence.json'),evidence);
  await page.close();
}
