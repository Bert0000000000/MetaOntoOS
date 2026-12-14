// Live browser acceptance for the 2026-12-15 review: upload a distinct workbook, adopt ONE object
// candidate as a NEW independent ontology (ADR 0024), publish its first version 1.0, verify the
// success/marker notice survives, and verify the platform-records type selector exposes all active
// types (including a non-first one). Uses the real production UI and a unique fixture.
import {writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {ORIGIN,OUT,readCredentials,launch,ensureLogin,openCenter,sleep,writeJson} from './browser.mjs';

const FIXTURE=resolve('verification/prod-lifecycle-20261215/fixtures/recognition-equipment-review2-20261215.xlsx');
const result={origin:ORIGIN,startedAt:new Date().toISOString(),fixture:'recognition-equipment-review2-20261215.xlsx',checks:[],screenshots:[],candidateTitles:[],targetOptions:[],notes:[]};
const check=(id,passed,evidence)=>{const item={id,passed,evidence:typeof evidence==='string'?evidence.slice(0,8000):evidence};result.checks.push(item);console.log((passed?'PASS ':'FAIL ')+id+' :: '+String(typeof evidence==='string'?evidence:JSON.stringify(evidence)).slice(0,600));return passed;};
await mkdir(resolve(OUT,'screens'),{recursive:true});
const page=await launch({port:9368,profile:'chrome-profile-main',width:1600,height:1200});
const panelText=()=>page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');return p?p.innerText:'';})()`);
const shot=async name=>{const s=await page.shot(name);result.screenshots.push(s);return s;};
try{
 await page.goto(ORIGIN+'/workbench',{settle:4000});
 const auth=await ensureLogin(page);result.login=auth;
 if(!auth.ok)throw new Error('LOGIN_FAILED '+JSON.stringify(auth));
 const opened=await openCenter(page,'ONTO',`/本体列表|本体目录|本体库/.test(document.body?.innerText??'')`,'ontology');
 await sleep(1500);
 await shot('ui-01-ontology-list.png');
 const uploadOpen=await page.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/上传文档识别/.test(x.textContent??'')&&!x.disabled);if(!b)return false;b.click();return true;})()`);
 if(!check('open-recognition',uploadOpen,'click 上传文档识别'))throw new Error('upload entry missing');
 await page.waitFor(`Boolean(document.querySelector('[data-testid="ontology-recognition"]'))`,'recognition panel',45000);
 await sleep(1800);
 await page.setFileInput('input.moo-recognition-file-input',FIXTURE);
 await sleep(1000);
 await shot('ui-02-file-selected.png');
 const selected=await page.waitFor(`/已选择 1 个文件：recognition-equipment-review2-20261215\\.xlsx/.test(document.querySelector('[data-testid="ontology-recognition"]')?.innerText??'')`,'file selected',15000).then(()=>true).catch(()=>false);
 check('select-new-file',selected,'review workbook selected');
 const uploadClicked=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');const b=[...p.querySelectorAll('button')].find(x=>x.textContent.trim()==='上传并解析'&&!x.disabled);if(!b)return false;b.click();return true;})()`);
 if(!check('upload-click',uploadClicked,'click 上传并解析'))throw new Error('upload button missing');
 const parsed=await page.waitFor(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');if(!p)return false;const t=p.innerText;const analyze=[...p.querySelectorAll('button')].find(x=>/开始 AI 分析/.test(x.textContent??'')&&!x.disabled);return /recognition-equipment-review2-20261215\\.xlsx/.test(t)&&/已解析/.test(t)&&Boolean(analyze);})()`,'parsed task',180000).then(()=>true).catch(()=>false);
 await sleep(1500);
 await shot('ui-03-parsed-task.png');
 check('parse-task',parsed,'new task parsed and 开始 AI 分析 enabled');
 if(!parsed){result.panel=await panelText();throw new Error('parsed task not ready');}
 const analyzeClicked=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');const b=[...p.querySelectorAll('button')].find(x=>/开始 AI 分析|重新分析/.test(x.textContent??'')&&!x.disabled);if(!b)return b?b.textContent.trim():'disabled';b.click();return true;})()`);
 check('analyze-click',analyzeClicked===true,String(analyzeClicked));
 const analyzed=await page.waitFor(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');const t=p?.innerText??'';if(/AI 分析完成：\\d+ 个候选/.test(t))return true;if(/AI 分析失败|分析出错/.test(t)&&!/AI 正在分析/.test(t))return 'failed';return false;})()`,'analysis done',240000).then(v=>v===true).catch(()=>false);
 await sleep(1500);
 await shot('ui-04-analysis-result.png');
 check('analyze-done',analyzed,analyzed?'AI analysis completed':'analysis did not finish');
 if(!analyzed){result.panel=await panelText();throw new Error('analysis not completed');}
 const candidates=await page.ev(`(()=>{const root=document.querySelector('[aria-label="识别候选"]');if(!root)return [];return [...root.querySelectorAll('article')].map((c,i)=>({i,text:(c.innerText??'').replace(/\\s+/g,' ').trim().slice(0,500),checked:Boolean(c.querySelector('input[type="checkbox"]')?.checked)}));})()`);
 result.candidateTitles=candidates.map(c=>c.text);
 check('candidates-produced',candidates.length>0,JSON.stringify(candidates.map(c=>({i:c.i,text:c.text.slice(0,140)}))));
 const options=await page.ev(`(()=>{const s=document.querySelector('select[name="recognition-target-type"]');return s?[...s.options].map(o=>({value:o.value,text:o.textContent.trim()})):[];})()`);
 result.targetOptions=options;
 const newOption=options.find(o=>/新建为独立本体/.test(o.text));
 check('new-destination-available',Boolean(newOption),JSON.stringify(options.slice(0,12)));
 if(!newOption)throw new Error('new destination option missing');
 const picked=await page.selectByLabel('select[name="recognition-target-type"]',{value:newOption.value});
 await sleep(1200);
 check('pick-new-destination',picked?.ok===true,JSON.stringify(picked));
 // Choose ONE object candidate. Prefer a card whose label says 业务对象 and is not already adopted.
 const pickedCard=await page.ev(`(()=>{const root=document.querySelector('[aria-label="识别候选"]');const cards=[...root.querySelectorAll('article')];const card=cards.find(c=>/业务对象/.test(c.innerText??''))??cards[0];if(!card)return null;const box=card.querySelector('input[type="checkbox"]');if(!box)return {error:'no checkbox'};if(!box.checked)box.click();return {checked:box.checked,title:(card.querySelector('h3,h4,strong')?.textContent??card.innerText.split('\\n')[0]??'').trim(),text:(card.innerText??'').replace(/\\s+/g,' ').slice(0,450)};})()`);
 await sleep(1500);
 await shot('ui-05-new-destination-ticked.png');
 check('tick-single-object',Boolean(pickedCard&&!pickedCard.error),JSON.stringify(pickedCard));
 if(!pickedCard||pickedCard.error)throw new Error('could not tick candidate');
 const issues=await page.ev(`(()=>[...document.querySelectorAll('[data-testid="ontology-recognition"] [role="alert"], [data-testid="ontology-recognition"] .moo-recognition-link-issues')].map(x=>x.textContent.trim()).filter(Boolean))()`);
 check('no-plan-issues',!issues.length,JSON.stringify(issues));
 if(issues.length)throw new Error('plan issues: '+issues.join(' | '));
 const reviewClicked=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');const b=[...p.querySelectorAll('button')].find(x=>/核对采纳变更/.test(x.textContent??'')&&!x.disabled);if(!b)return 'missing/disabled';b.click();return true;})()`);
 await sleep(1200);
 await shot('ui-06-confirm-dialog.png');
 check('review-click',reviewClicked===true,String(reviewClicked));
 if(reviewClicked!==true)throw new Error('review button unavailable');
 const confirmText=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"][aria-label="确认采纳识别候选"]');return d?d.innerText.slice(0,1800):'';})()`);
 check('confirm-explains-new-type',/新建独立本体/.test(confirmText)&&/首个(?:用户)?版本 1\.0/.test(confirmText),confirmText.slice(0,500));
 const confirmClicked=await page.ev(`(()=>{const d=document.querySelector('[role="dialog"][aria-label="确认采纳识别候选"]');if(!d)return false;const b=[...d.querySelectorAll('button')].find(x=>x.textContent.trim()==='确认采纳并写入内核'&&!x.disabled);if(!b)return false;b.click();return true;})()`);
 check('confirm-click',confirmClicked,'click confirm');
 if(!confirmClicked)throw new Error('confirm button unavailable');
 const committed=await page.waitFor(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');const t=p?.innerText??'';if(/已写入内核 draft（内部修订 \\d+），尚未发布/.test(t))return true;if([...p.querySelectorAll('[role="alert"]')].some(x=>/拒绝|失败|冲突|错误|不可/.test(x.textContent??'')))return 'failed';return false;})()`,'adoption committed',120000).then(v=>v===true).catch(()=>false);
 await sleep(1200);
 await shot('ui-07-adopted-draft.png');
 check('adoption-committed',committed,committed?'adoption draft written':'adoption failed/timeout');
 result.panelAfterAdopt=await panelText();
 if(!committed)throw new Error('adoption failed');
 const publishClicked=await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');const b=[...p.querySelectorAll('button')].find(x=>/发布为新对象类型|发布采纳结果为新版本/.test(x.textContent??'')&&!x.disabled);if(!b)return 'missing';b.click();return b.textContent.trim();})()`);
 check('publish-click',publishClicked!=='missing'&&publishClicked!=='disabled',String(publishClicked));
 if(publishClicked==='missing')throw new Error('publish button missing');
 const published=await page.waitFor(`(()=>{const t=document.querySelector('[data-testid="ontology-recognition"]')?.innerText??'';if(/已发布新对象类型/.test(t)&&/首个用户版本 1\\.0/.test(t))return true;if(/发布.*失败|无法确定要发布/.test(t))return 'failed';return false;})()`,'publish new type',240000).then(v=>v===true).catch(()=>false);
 await sleep(2500);
 await shot('ui-08-published-new-type.png');
 const afterPublish=await panelText();
 result.panelAfterPublish=afterPublish;
 check('published-new-type',published,published?'new type published as 1.0':'publish failed/timeout');
 check('publish-notice-and-marker-visible',/已发布新对象类型/.test(afterPublish)&&/已标记为已提升/.test(afterPublish),afterPublish.slice(0,1300));
 const modelMatch=/（(engine_[a-f0-9]+)）/.exec(afterPublish)||/（([A-Za-z0-9_.-]+)）/.exec(afterPublish);
 const newTypeId=modelMatch?modelMatch[1]:null;
 result.newTypeId=newTypeId;
 check('new-type-id-captured',Boolean(newTypeId),String(newTypeId));
 await sleep(1500);
 const optionsAfter=await page.ev(`(()=>{const s=document.querySelector('select[name="recognition-target-type"]');return s?[...s.options].map(o=>({value:o.value,text:o.textContent.trim()})):[];})()`);
 result.targetOptionsAfter=optionsAfter;
 check('new-type-now-selectable',Boolean(newTypeId&&optionsAfter.some(o=>o.value===newTypeId)),JSON.stringify(optionsAfter.filter(o=>o.value===newTypeId||/新建为独立本体/.test(o.text))));
 // Close recognition overlay and inspect the ontology landing list for the new type + readable labels.
 await page.ev(`(()=>{const p=document.querySelector('[data-testid="ontology-recognition"]');const b=[...p.querySelectorAll('button')].find(x=>/关闭识别审核|^×$/.test(x.textContent.trim()));if(b)b.click();return Boolean(b);})()`);
 await sleep(1500);
 await page.goto(ORIGIN+'/workbench',{settle:3500});
 await openCenter(page,'ONTO',`/本体列表|本体目录|本体库/.test(document.body?.innerText??'')`,'ontology-list');
 const listedNew=await page.waitFor(`Boolean(${JSON.stringify(newTypeId)})&&document.body?.innerText?.includes(${JSON.stringify(newTypeId)})`,'new type listed',30000).then(()=>true).catch(()=>false);
 await sleep(800);
 const landing=await page.ev('document.body?.innerText??""');
 result.ontologyLandingExcerpt=landing.slice(0,4000);
 check('landing-shows-new-type',listedNew&&Boolean(newTypeId&&landing.includes(newTypeId)),newTypeId?landing.includes(newTypeId):false);
 check('landing-hides-internal-auto-drafts',!/auto-kf-|auto-reg-/.test(landing),'no auto-* draft identifier visible');
 await shot('ui-09-ontology-landing-after.png');
 // Data center -> business objects -> platform records: all active types selectable, incl. non-first.
 await openCenter(page,'DATA',`/数据中心|数据目录|数据资产/.test(document.body?.innerText??'')`,'data center');
 await sleep(1800);
 await page.ev(`(()=>{const b=[...document.querySelectorAll('button,[role="tab"]')].find(x=>x.textContent.trim()==='业务对象'&&!x.disabled);if(b)b.click();return Boolean(b);})()`);
 await sleep(4000);
 const recordsReady=await page.waitFor(`Boolean(document.querySelector('select[name="platform-record-type"]'))`,'platform record type select',45000).then(()=>true).catch(()=>false);
 if(!recordsReady){
  // The panel can sit below the explorer; scroll to it and wait once more.
  await page.ev(`(()=>{const el=document.querySelector('[data-testid="platform-records"]');if(el)el.scrollIntoView({block:'start'});return Boolean(el);})()`);
  await sleep(2000);
 }
 const recordOptions=await page.ev(`(()=>{const s=document.querySelector('select[name="platform-record-type"]');return s?[...s.options].map(o=>({value:o.value,text:o.textContent.trim()})):[];})()`);
 result.platformRecordOptions=recordOptions;
 check('platform-records-multiple-types',recordsReady&&recordOptions.length>=2,JSON.stringify(recordOptions.slice(0,15)));
 const alternative=recordOptions.find(o=>o.value!=='ot-demo-0001')??recordOptions[1];
 if(alternative){
  const chosen=await page.selectByLabel('select[name="platform-record-type"]',{value:alternative.value});
  await sleep(2500);
  const formInfo=await page.ev(`(()=>{const panel=document.querySelector('[data-testid="platform-records"]');if(!panel)return null;const inputs=[...panel.querySelectorAll('form input,form select')].map(x=>x.name||x.getAttribute('aria-label')||x.type);return {selected:document.querySelector('select[name="platform-record-type"]')?.value,text:panel.innerText.slice(0,900),fields:inputs.slice(0,12)};})()`);
  result.platformRecordSelected=formInfo;
  check('platform-records-nonfirst-selectable',chosen?.ok===true&&formInfo?.selected===alternative.value&&!formInfo?.text.includes('不可读取'),JSON.stringify({chosen,selected:formInfo?.selected,fields:formInfo?.fields}));
  await shot('ui-10-platform-records-other-type.png');
 }else check('platform-records-nonfirst-selectable',false,'no alternative option');
 result.ok=result.checks.every(c=>c.passed);
 result.finishedAt=new Date().toISOString();
 await writeJson(resolve(OUT,'evidence','ui-recognition-20261215.json'),result);
 console.log('SUMMARY',JSON.stringify({ok:result.ok,newTypeId:result.newTypeId,passed:result.checks.filter(c=>c.passed).length,total:result.checks.length,failed:result.checks.filter(c=>!c.passed).map(c=>c.id)}));
 if(!result.ok)process.exitCode=1;
}catch(error){
 result.error=String(error?.message??error);result.ok=false;result.finishedAt=new Date().toISOString();
 result.panel=await panelText().catch(()=>'');result.body=(await page.body().catch(()=>'' )).slice(0,4000);
 await shot('ui-99-error.png').catch(()=>{});
 await writeJson(resolve(OUT,'evidence','ui-recognition-20261215.json'),result);
 console.error('ERROR',result.error);
 process.exitCode=1;
}finally{await page.close();}
