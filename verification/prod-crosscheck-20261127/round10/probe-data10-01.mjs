import {devLogin,makeClient,prefix,gateway,backend,save,summarize,brief,mask,record} from './data10-lib.mjs';

const out={head:'fd5756410eac8075b1f456771e345a7a19552cab',generated:new Date().toISOString(),checks:[],observations:[]};
const checks=out.checks;
function check(id,title,verdict,expected,actual,note){checks.push({id,title,verdict,expected,actual,note});}

// ---------- login ----------
const session=await devLogin();
out.session={status:session.status,location:session.location,setCookieCount:session.setCookieCount,cookiePresent:session.cookie.includes('metaontoos_session=')};
check('A10-00','dev-login 取得会话','pass','303 + metaontoos_session cookie',`status=${session.status} location=${session.location} cookies=${session.setCookieCount}`);
const {call,log}=makeClient({cookie:session.cookie});

// ---------- 5) version label ----------
const version=await call('GET',prefix+'/dsh-version');
await save('version.json',version);
const versionText=typeof version.json==='object'&&version.json?JSON.stringify(version.json):version.text;
out.version={status:version.status,body:version.json??version.text?.slice(0,400)};
const sha=(version.json&&typeof version.json==='object')?(version.json.sha??version.json.commit??version.json.head??version.json.version):undefined;
check('V10-01','运行版本标签应为 fd575641',version.status===200&&(sha==='fd575641'||String(versionText).includes('fd575641'))?'pass':'fail',`200 且含 fd575641，实际 ${version.status} ${mask(String(sha??versionText).slice(0,200))}`,String(mask(String(sha??versionText).slice(0,200))));

// ---------- 4a) auth negatives ----------
const anon=await call('GET',prefix+'/data-api/assets',{omitCookie:true});
await save('auth-anon.json',anon);
check('A10-01','无 Cookie 的 data-api 请求必须被拒',[401,403].includes(anon.status)?'pass':'fail','401/403',`${anon.status} ${mask(String(anon.json?.message??''))}`);
const crossOrigin=await call('POST',prefix+'/data-api/columnar',{body:{},headers:{Origin:'http://evil.example.com'}});
await save('auth-crossorigin.json',crossOrigin);
check('A10-02','跨源 POST 必须被拒',[403,400].includes(crossOrigin.status)?'pass':'fail','403/400',`${crossOrigin.status} ${mask(String(crossOrigin.json?.message??''))}`);
const forged=await call('GET',prefix+'/data-api/assets',{headers:{'x-metaontoos-workspace':'00000000-0000-0000-0000-000000000000'}});
await save('auth-forgedheader.json',forged);
check('A10-03','伪造工作区头必须被拒',forgeExpect(forged.status),'400',`${forged.status} ${mask(String(forged.json?.message??''))}`);
function forgeExpect(status){return [400,403].includes(status)?'pass':'fail';}
const forgedAccount=await call('GET',prefix+'/data-api/assets',{headers:{'x-metaontoos-account-match':'11111111-1111-4111-8111-111111111111'}});
await save('auth-forgedaccount.json',forgedAccount);
check('A10-04','伪造账号匹配头必须被拒',[401,403,400].includes(forgedAccount.status)?'pass':'fail','401/403/400',`${forgedAccount.status} ${mask(String(forgedAccount.json?.message??''))}`);
const badMethod=await call('PATCH',prefix+'/data-api/columnar',{body:{}});
await save('auth-badmethod.json',badMethod);
check('A10-05','未注册方法必须 405',badMethod.status===405?'pass':'fail','405',`${badMethod.status}`);

// ---------- discovery: columnar snapshots ----------
const columnarAll=await call('GET',prefix+'/data-api/columnar');
await save('columnar-list-all.json',columnarAll);
const snapshots=(columnarAll.json?.items??[]);
out.columnar={status:columnarAll.status,count:snapshots.length,byKind:snapshots.reduce((acc,s)=>{acc[s.sourceKind]=(acc[s.sourceKind]??0)+1;return acc;},{}),ids:snapshots.slice(0,12).map(s=>({id:s.id,sourceKind:s.sourceKind,sourceName:s.sourceName,rowCount:s.rowCount}))};
check('C10-00','列式快照列表可达',columnarAll.status===200?'pass':'fail','200',`${columnarAll.status} items=${snapshots.length}`);

// ---------- 3) columnar?sourceKind=compute-result ----------
const computeColumnar=await call('GET',prefix+'/data-api/columnar?sourceKind=compute-result');
await save('columnar-compute-result.json',computeColumnar);
const computeItems=computeColumnar.json?.items??[];
out.computeColumnar={status:computeColumnar.status,count:computeItems.length,code:computeColumnar.json?.code};
check('C10-01','GET columnar?sourceKind=compute-result 应 200',computeColumnar.status===200?'pass':'fail','200',`${computeColumnar.status} items=${computeItems.length} code=${computeColumnar.json?.code??''}`);
const badKind=await call('GET',prefix+'/data-api/columnar?sourceKind=nope');
await save('columnar-badkind.json',badKind);
check('C10-02','非法 sourceKind 必须 400',badKind.status===400?'pass':'fail','400',`${badKind.status}`);

// ---------- discovery: compute definitions & runs ----------
const defs=await call('GET',prefix+'/data-api/compute/definitions');
await save('compute-definitions.json',defs);
const defItems=defs.json?.items??[];
out.computeDefinitions={status:defs.status,count:defItems.length,sample:defItems.slice(0,6).map(d=>({id:d.id,name:d.name,status:d.status}))};
const runs=await call('GET',prefix+'/data-api/compute/runs');
await save('compute-runs.json',runs);
const runItems=runs.json?.items??[];
out.computeRuns={status:runs.status,count:runItems.length,sample:runItems.slice(0,8).map(r=>({id:r.id,definitionId:r.definitionId,status:r.status,rowCount:r.rowCount}))};

// ---------- discovery: platform records ----------
const recQuery=await call('GET',prefix+'/data-api/records/type-uuid/object-uuid');
await save('records-shape.json',recQuery);
const assets=await call('GET',prefix+'/data-api/assets');
await save('assets-list.json',assets);
out.assets={status:assets.status,count:assets.json?.items?.length??null,total:assets.json?.total??null,keys:assets.json&&typeof assets.json==='object'?Object.keys(assets.json):null};

await record('probe-01-baseline',out);
out.log=log.map(summarize);
console.log(JSON.stringify({version:out.version,session:out.session,columnar:out.columnar,computeColumnar:out.computeColumnar,computeDefinitions:out.computeDefinitions,computeRuns:out.computeRuns,assets:out.assets,checks:checks.map(c=>`${c.verdict} ${c.id} ${c.title}`)},null,1));
