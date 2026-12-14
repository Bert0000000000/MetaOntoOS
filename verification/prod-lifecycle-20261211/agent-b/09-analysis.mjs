// Step 3 (retest): wait for the AI analysis of the already-uploaded task to finish, then record the
// real candidates. Polls the panel instead of trusting a single snapshot.
import {OUT,launch,writeJson,sleep,ensureLogin,openCenter} from './cdp.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const arg=n=>{const h=process.argv.slice(2).find(a=>a.startsWith('--'+n));return h?h.slice(n.length+3):undefined;};
const WAIT_MS=Number(arg('wait')??300000);
const page=await launch({port:9361,profile:'chrome-profile-main',width:1600,height:1200});
const out={step:'recognition-analysis',samples:[],screenshots:[],poll:[]};
const mark=(s,a,p,e={})=>{out.samples.push({step:s,actual:String(a).slice(0,3000),passed:p,...e});console.log(`${p?'PASS':'FAIL'} ${s} :: ${String(a).replaceAll('\n',' | ').slice(0,340)}`);};
const panel=()=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');return p?p.innerText:'';})()`);

try{
  await page.goto('https://192.144.136.178/workbench',{settle:4000});
  const auth=await ensureLogin(page);out.login=auth;
  if(!auth.ok)throw new Error('LOGIN_FAILED '+JSON.stringify(auth));
  const ok=await openCenter(page,'ONTO',`/本体列表|本体目录|ONTOLOGY WORKBENCH/.test(document.body?.innerText??"")`,'ontology');
  if(!ok)throw new Error('ONTOLOGY_ENTRY_FAILED');
  await sleep(1500);
  const opened=await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='上传文档识别'&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked';})()`);
  await page.waitFor(`Boolean(document.querySelector('[data-testid="ontology-recognition"]'))`,'panel',45000);
  await sleep(3000);
  // Press the refresh button when the panel already holds the task list.
  const taskPick=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');
    const b=[...p.querySelectorAll('button')].filter(x=>/recognition-equipment\\.xlsx/.test(x.textContent??'')&&!x.disabled);
    if(!b.length)return 'no-task';b[0].scrollIntoView({block:'center'});b[0].click();return b[0].textContent.replace(/\\s+/g,' ').trim().slice(0,80);})()`);
  await sleep(3000);
  mark('retest/open-task',`open=${opened} task=${taskPick}`,taskPick!=='no-task');
  out.taskLabel=taskPick;

  const started=Date.now();
  let state='unknown',last='',candidates=null;
  while(Date.now()-started<WAIT_MS){
    last=await panel();
    const running=/AI 正在分析/.test(last);
    const count=(/候选项\s*(\d+)/.exec(last)??[])[1];
    const failed=/分析失败|无法分析|模型未配置|未配置模型|AI 分析失败/.test(last);
    out.poll.push({at:new Date().toISOString(),ms:Date.now()-started,running,count:count??null,failed});
    if(failed){state='failed';break;}
    if(!running){
      if(Number(count||0)>0){state='done-with-candidates';break;}
      // Not running and still zero candidates: give the service one more refresh cycle, then stop.
      if(out.poll.filter(x=>!x.running).length>=3){state='done-no-candidates';break;}
      await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');const b=[...p.querySelectorAll('button')].find(x=>x.textContent.trim()==='刷新任务'&&!x.disabled);if(b)b.click();return Boolean(b);})()`);
    }
    await sleep(5000);
  }
  const elapsed=Date.now()-started;
  out.elapsedMs=elapsed;out.state=state;
  const final=await panel();
  await writeFile(resolve(OUT,'retest-analysis-panel.txt'),final);
  out.screenshots.push(await page.shot('90-analysis-finished.png'));
  const countNow=(/候选项\s*(\d+)/.exec(final)??[])[1]??null;
  candidates=countNow;
  mark('retest/analysis',`state=${state} candidates=${candidates} elapsed=${Math.round(elapsed/1000)}s`,state==='done-with-candidates',{elapsedMs:elapsed,candidates});

  const candText=await page.ev(`(()=>{const s=document.querySelector('[aria-label="识别候选"]');return s?s.innerText.slice(0,6000):'';})()`);
  await writeFile(resolve(OUT,'retest-candidates.txt'),candText||'(empty)');
  out.candidatesText=candText;
  const kinds=await page.ev(`(()=>{const s=document.querySelector('[aria-label="识别候选"]');if(!s)return [];return [...s.querySelectorAll('article,li,section')].map(x=>(x.querySelector('h3,h4,strong')?.textContent??'').trim()).filter(Boolean).slice(0,30);})()`);
  out.candidateKinds=kinds;
  const targetOptions=await page.ev(`(()=>{const s=document.querySelector('select[name="recognition-target-type"]');if(!s)return null;return [...s.options].map(o=>({v:o.value,t:o.textContent.trim()}));})()`);
  out.targetTypes=targetOptions;
  await page.shot('91-candidates.png').then(s=>out.screenshots.push(s)).catch(()=>{});
  const pending=(/待审核\s*(\d+)/.exec(final)??[])[1]??null;
  mark('retest/candidates-visible',`count=${countNow} pending=${pending} kinds=${JSON.stringify(kinds).slice(0,300)} targetTypes=${JSON.stringify(targetOptions).slice(0,200)}`,Number(countNow||0)>0,{candidates:countNow,targetTypes:targetOptions});
  if(state==='failed'){
    const err=await page.ev(`(()=>[...document.querySelectorAll('[role="alert"],.moo-object-error')].map(x=>x.textContent.trim()).filter(Boolean).join(' | ').slice(0,800))()`);
    out.analysisError=err;
    mark('retest/error-text','记录原始错误文案',err||'(无)',false);
  }
  console.log('SUMMARY',JSON.stringify({state,candidates:countNow,elapsedMs:elapsed,targetTypes:targetOptions,error:out.analysisError??null}));
}catch(error){
  out.error=String(error?.message??error);
  await page.shot('99-analysis-error.png').catch(()=>{});
  console.error('ERROR',out.error);
  process.exitCode=1;
}finally{
  out.finishedAt=new Date().toISOString();
  await writeJson(resolve(OUT,'retest-analysis.json'),out);
  await page.close();
}
