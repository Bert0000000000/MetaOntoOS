import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type RequestListener} from 'node:http';
import type {AddressInfo} from 'node:net';
import {randomUUID} from 'node:crypto';
import {DomainError} from '../src/ontology/domain.ts';
import {readHttpPage} from '../src/data/http-transport.ts';
import {resolveDataDestination,validateDataNetworkPolicy,type DataNetworkPolicy} from '../src/data/http-network.ts';
import type {DataHttpConfig} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const config=(origin:string):DataHttpConfig=>({url:origin+'/orders',method:'GET',query:{scope:'active'},body:null,auth:{kind:'none'},recordsPath:'/data',keyPath:'/id',pagination:{kind:'none'}});
const signal=()=>new AbortController().signal;
const code=(expected:string,secret='')=>(error:unknown)=>error instanceof DomainError&&error.code===expected&&(!secret||!String(error.stack).includes(secret)&&!JSON.stringify(error).includes(secret));
async function fixture(handler:RequestListener,run:(origin:string,policy:DataNetworkPolicy)=>Promise<void>){
  const server=createServer(handler);
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  try{await run(origin,{allowedOrigins:[{origin,addresses:['127.0.0.1']}]});}
  finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
}

test('real HTTP single response receives safe query and bearer authentication and retains zero',async()=>{
  const key='fixture-'+randomUUID();let seen:{url?:string;authorization?:string;body?:string}={};
  const raw='{"data":[{"id":"A1","amount":0}]}';
  await fixture(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;seen={url:req.url,authorization:req.headers.authorization,body};res.writeHead(200,{'content-type':'application/json; charset=utf-8'});res.end(raw);},async(origin,policy)=>{
    const result=await readHttpPage({...config(origin),auth:{kind:'bearer',credentialRef:'fixture'}},{policy,position:{index:0,cursor:null},secret:key,signal:signal()});
    assert.deepEqual(result,{records:[{id:'A1',amount:0}],nextCursor:null,done:true,bytes:Buffer.byteLength(raw)});
    assert.deepEqual(seen,{url:'/orders?scope=active',authorization:'Bearer '+key,body:''});
  });
});

test('real readonly POST sends a fixed JSON body and a configured API key header',async()=>{
  const key='fixture-'+randomUUID();let seen:unknown;
  await fixture(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;seen={method:req.method,path:req.url,key:req.headers['x-api-key'],contentType:req.headers['content-type'],body:JSON.parse(body)};res.writeHead(200,{'content-type':'application/problem+json'});res.end('{"data":[]}');},async(origin,policy)=>{
    const source:DataHttpConfig={...config(origin),method:'POST',body:{filter:{enabled:false},zero:0},auth:{kind:'header',credentialRef:'fixture',headerName:'X-Api-Key'}};
    const {dataPostTemplateFingerprint}=await import('../src/data/http-network.ts');
    const approved={allowedOrigins:policy.allowedOrigins.map(entry=>({...entry,readOnlyPostTemplates:[dataPostTemplateFingerprint(source)]}))};
    assert.equal((await readHttpPage(source,{policy:approved,position:{index:0,cursor:null},secret:key,signal:signal()})).done,true);
    assert.deepEqual(seen,{method:'POST',path:'/orders?scope=active',key,contentType:'application/json',body:{filter:{enabled:false},zero:0}});
  });
});

test('unapproved POST is blocked before credential admission even on an approved origin',async()=>{
  let requests=0,admissions=0;
  await fixture((_req,res)=>{requests++;res.writeHead(200,{'content-type':'application/json'});res.end('{"data":[]}');},async(origin,policy)=>{
    const source:DataHttpConfig={...config(origin),url:origin+'/orders/delete',method:'POST',body:{operation:'delete'},auth:{kind:'bearer',credentialRef:'fixture'}};
    await assert.rejects(readHttpPage(source,{policy,position:{index:0,cursor:null},signal:signal(),beforeSend:async()=>{admissions++;return 'fixture-secret';}}),code('DATA_POST_TEMPLATE_NOT_APPROVED'));
    assert.equal(requests,0);assert.equal(admissions,0);
  });
});

test('readonly POST approval binds request semantics and preserves equivalent object key ordering',async()=>{
  let requests=0,admissions=0;
  await fixture(async(req,res)=>{for await(const _chunk of req){}requests++;res.writeHead(200,{'content-type':'application/json'});res.end('{"data":[]}');},async(origin,policy)=>{
    const {dataPostTemplateFingerprint}=await import('../src/data/http-network.ts');
    const source:DataHttpConfig={...config(origin),url:origin+'/rpc',method:'POST',query:{scope:'active',lang:'zh'},body:{operation:'query',filters:{a:1,b:2}},auth:{kind:'header',credentialRef:'fixture',headerName:'X-Api-Key'},pagination:{kind:'page',parameter:'page',sizeParameter:'limit',size:2,start:1}};
    const fingerprint=dataPostTemplateFingerprint(source);
    assert.match(fingerprint,/^[a-f0-9]{64}$/);
    const approved={allowedOrigins:policy.allowedOrigins.map(entry=>({...entry,readOnlyPostTemplates:[fingerprint]}))};
    const beforeSend=async()=>{admissions++;return 'fixture-secret';};
    await readHttpPage(source,{policy:approved,position:{index:0,cursor:null},signal:signal(),beforeSend});
    assert.equal(requests,1);assert.equal(admissions,1);
    const changes:Partial<DataHttpConfig>[]=[{url:origin+'/orders/delete'},{body:{operation:'delete',filters:{a:1,b:2}}},{query:{scope:'all',lang:'zh'}},{auth:{kind:'header',credentialRef:'different',headerName:'X-Api-Key'}},{auth:{kind:'header',credentialRef:'fixture',headerName:'X-Other-Key'}},{auth:{kind:'bearer',credentialRef:'fixture'}},{pagination:{kind:'page',parameter:'p',sizeParameter:'limit',size:2,start:1}},{pagination:{kind:'page',parameter:'page',sizeParameter:'count',size:2,start:1}},{pagination:{kind:'page',parameter:'page',sizeParameter:'limit',size:3,start:1}},{pagination:{kind:'page',parameter:'page',sizeParameter:'limit',size:2,start:0}},{pagination:{kind:'none'}}];
    for(const change of changes)await assert.rejects(readHttpPage({...source,...change},{policy:approved,position:{index:0,cursor:null},signal:signal(),beforeSend}),code('DATA_POST_TEMPLATE_NOT_APPROVED'));
    assert.equal(requests,1);assert.equal(admissions,1);
    const equivalent={...source,query:{lang:'zh',scope:'active'},body:{filters:{b:2,a:1},operation:'query'}};
    assert.equal(dataPostTemplateFingerprint(equivalent),fingerprint);
    assert.equal(dataPostTemplateFingerprint({...source,recordsPath:'/other',keyPath:'/other-id'}),fingerprint);
    assert.notEqual(dataPostTemplateFingerprint({...source,method:'GET',body:null}),fingerprint);
    await readHttpPage(equivalent,{policy:approved,position:{index:1,cursor:null},signal:signal(),beforeSend});
    assert.equal(requests,2);assert.equal(admissions,2);
  });
});

test('an approved DNS hostname keeps its HTTP host while its resolved loopback address is fixed',async()=>{
  let host:string|undefined;
  const server=createServer((req,res)=>{host=req.headers.host;res.writeHead(200,{'content-type':'application/json'});res.end('{"data":[{"id":"DNS1"}]}');});
  await new Promise<void>(resolve=>server.listen(0,resolve));
  const port=(server.address() as AddressInfo).port,origin='http://localhost:'+port;
  try{
    const page=await readHttpPage(config(origin),{policy:{allowedOrigins:[{origin,addresses:['127.0.0.1','::1']}]},position:{index:0,cursor:null},signal:signal()});
    assert.deepEqual(page.records,[{id:'DNS1'}]);assert.equal(host,'localhost:'+port);
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('page and offset pagination use the configured position and finish only on a short page',async()=>{
  const paths:string[]=[];
  await fixture((req,res)=>{paths.push(req.url!);const url=new URL(req.url!,'http://fixture');const values=url.searchParams.get('page')==='1'?[{id:'A1'},{id:'A2'}]:[{id:'A3'}];res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({data:values}));},async(origin,policy)=>{
    const page={...config(origin),pagination:{kind:'page',parameter:'page',sizeParameter:'limit',size:2,start:1}} as DataHttpConfig;
    assert.equal((await readHttpPage(page,{policy,position:{index:0,cursor:null},signal:signal()})).done,false);
    assert.equal((await readHttpPage(page,{policy,position:{index:1,cursor:null},signal:signal()})).done,true);
    await readHttpPage({...page,pagination:{kind:'offset',parameter:'offset',sizeParameter:'limit',size:2,start:0}},{policy,position:{index:2,cursor:null},signal:signal()});
    assert.deepEqual(paths,['/orders?scope=active&page=1&limit=2','/orders?scope=active&page=2&limit=2','/orders?scope=active&offset=4&limit=2']);
  });
});

test('cursor pagination uses explicit next cursor and rejects malformed or immediately repeated cursors',async()=>{
  let next:unknown='cursor-2';const paths:string[]=[];
  await fixture((req,res)=>{paths.push(req.url!);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({data:[{id:'A1'}],paging:{next}}));},async(origin,policy)=>{
    const source={...config(origin),pagination:{kind:'cursor',parameter:'cursor',sizeParameter:'limit',size:2,nextCursorPath:'/paging/next'}} as DataHttpConfig;
    assert.deepEqual(await readHttpPage(source,{policy,position:{index:0,cursor:null},signal:signal()}),{records:[{id:'A1'}],nextCursor:'cursor-2',done:false,bytes:Buffer.byteLength('{"data":[{"id":"A1"}],"paging":{"next":"cursor-2"}}')});
    next=null;assert.equal((await readHttpPage(source,{policy,position:{index:1,cursor:'cursor-2'},signal:signal()})).done,true);
    next=undefined;assert.equal((await readHttpPage(source,{policy,position:{index:1,cursor:'cursor-2'},signal:signal()})).nextCursor,null);
    next='';assert.equal((await readHttpPage(source,{policy,position:{index:1,cursor:'cursor-2'},signal:signal()})).done,true);
    next='cursor-2';await assert.rejects(readHttpPage(source,{policy,position:{index:1,cursor:'cursor-2'},signal:signal()}),code('DATA_HTTP_CURSOR_LOOP'));
    next={unsafe:'cursor'};await assert.rejects(readHttpPage(source,{policy,position:{index:1,cursor:'cursor-2'},signal:signal()}),code('DATA_HTTP_INVALID_CURSOR'));
    assert.equal(paths[0],'/orders?scope=active&limit=2');assert.equal(paths[1],'/orders?scope=active&cursor=cursor-2&limit=2');
  });
});

test('unapproved destinations and missing credentials cause no outgoing request',async()=>{
  let requests=0;
  await fixture((_req,res)=>{requests++;res.end('{}');},async(origin,policy)=>{
    for(const allowed of [undefined,{allowedOrigins:[]}])await assert.rejects(readHttpPage(config(origin),{policy:allowed,position:{index:0,cursor:null},signal:signal()}),code('DATA_ORIGIN_NOT_APPROVED'));
    await assert.rejects(readHttpPage({...config(origin),auth:{kind:'bearer',credentialRef:'fixture'}},{policy,position:{index:0,cursor:null},signal:signal()}),code('DATA_HTTP_CREDENTIAL_UNAVAILABLE'));
    const aborted=new AbortController();aborted.abort();await assert.rejects(readHttpPage(config(origin),{policy,position:{index:0,cursor:null},signal:aborted.signal}),code('DATA_HTTP_CANCELLED'));
    assert.equal(requests,0);
  });
});

test('network policy requires fixed private addresses and blocks metadata and address normalization bypasses',async()=>{
  validateDataNetworkPolicy({allowedOrigins:[]});
  for(const policy of [{allowedOrigins:[{origin:'http://erp.example'}]},{allowedOrigins:[{origin:'https://erp.example/path'}]},{allowedOrigins:[{origin:'https://erp.example',addresses:['127.1']}]},{allowedOrigins:[],extra:true}])assert.throws(()=>validateDataNetworkPolicy(policy as never),code('DATA_NETWORK_POLICY_INVALID'));
  let lookups=0;const resolver=async()=>{lookups++;return [{address:'10.20.30.40',family:4}];};
  await assert.rejects(resolveDataDestination('https://erp.example/data',undefined,resolver),code('DATA_ORIGIN_NOT_APPROVED'));assert.equal(lookups,0);
  const policy={allowedOrigins:[{origin:'https://erp.example',addresses:['10.20.30.40']}]};
  assert.equal((await resolveDataDestination('https://erp.example/data',policy,resolver)).address.address,'10.20.30.40');
  await assert.rejects(resolveDataDestination('https://erp.example/data',{allowedOrigins:[{origin:'https://erp.example'}]},resolver),code('DATA_DESTINATION_BLOCKED'));
  await assert.rejects(resolveDataDestination('https://erp.example/data',policy,async()=>[{address:'10.20.30.40',family:4},{address:'127.0.0.1',family:4}]),code('DATA_DESTINATION_BLOCKED'));
  for(const address of ['169.254.169.254','100.100.100.200','168.63.129.16','0.0.0.0','224.0.0.1','::ffff:127.0.0.1','fd00:ec2::254','fe80::1']){
    const origin=new URL('http://'+(address.includes(':')?'['+address+']':address)).origin;
    await assert.rejects(resolveDataDestination(origin+'/data',{allowedOrigins:[{origin,addresses:[address]}]}),code('DATA_DESTINATION_BLOCKED'),address);
  }
});

test('runtime POST template policy validates bounded SHA-256 approvals with safe domain errors',()=>{
  validateDataNetworkPolicy({allowedOrigins:[{origin:'https://erp.example',readOnlyPostTemplates:['a'.repeat(64)]}]});
  for(const readOnlyPostTemplates of [['bad'],['A'.repeat(64)],Array.from({length:33},(_,index)=>index.toString(16).padStart(64,'0')),['a'.repeat(64),'a'.repeat(64)],'a'.repeat(64)])assert.throws(()=>validateDataNetworkPolicy({allowedOrigins:[{origin:'https://erp.example',readOnlyPostTemplates}]} as never),code('DATA_NETWORK_POLICY_INVALID'));
});

test('redirect and HTTP failures use fixed errors and never expose provider error bodies',async()=>{
  const secret='fixture-'+randomUUID();let status=302,requests=0;
  await fixture((_req,res)=>{requests++;res.writeHead(status,{'content-type':'application/json',location:'/steal'});res.end(JSON.stringify({error:secret}));},async(origin,policy)=>{
    for(const [responseStatus,expected] of [[302,'DATA_HTTP_REDIRECT'],[401,'DATA_HTTP_AUTH_REJECTED'],[403,'DATA_HTTP_AUTH_REJECTED'],[429,'DATA_HTTP_RATE_LIMITED'],[503,'DATA_HTTP_UNAVAILABLE'],[404,'DATA_HTTP_STATUS']] as const){status=responseStatus;await assert.rejects(readHttpPage(config(origin),{policy,position:{index:0,cursor:null},signal:signal()}),code(expected,secret));}
    assert.equal(requests,6,'a redirect never triggers a second request');
  });
});

test('response content type, encoding, JSON shape and response byte budget are enforced',async()=>{
  let mode='html';
  await fixture((_req,res)=>{
    res.setHeader('content-type',mode==='html'?'text/html':'application/json');
    if(mode==='encoding')res.setHeader('content-encoding','gzip');
    if(mode==='declared'){res.setHeader('content-length',String(2*1024*1024+1));return res.end();}
    if(mode==='large')return res.end('{"data":["'+'x'.repeat(2*1024*1024)+'"]}');
    res.end(mode==='html'?'<html>private</html>':mode==='bad'?'{oops':mode==='shape'?'{"data":{}}':'{"data":[]}');
  },async(origin,policy)=>{
    for(const [fault,expected] of [['html','DATA_HTTP_CONTENT_TYPE'],['encoding','DATA_HTTP_CONTENT_ENCODING'],['bad','DATA_HTTP_INVALID_JSON'],['shape','DATA_HTTP_INVALID_RECORDS'],['large','DATA_HTTP_RESPONSE_TOO_LARGE'],['declared','DATA_HTTP_RESPONSE_TOO_LARGE']]){mode=fault!;await assert.rejects(readHttpPage(config(origin),{policy,position:{index:0,cursor:null},signal:signal()}),code(expected!));}
  });
});

test('invalid UTF-8 JSON bytes are rejected instead of silently changing persisted source values',async()=>{
  await fixture((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(Buffer.concat([Buffer.from('{"data":[{"id":"A1","text":"'),Buffer.from([0xff]),Buffer.from('"}]}')]));},async(origin,policy)=>{
    await assert.rejects(readHttpPage(config(origin),{policy,position:{index:0,cursor:null},signal:signal()}),code('DATA_HTTP_INVALID_JSON'));
  });
});

test('non-finite numbers anywhere in a real HTTP JSON response are rejected before projection',async t=>{
  const privateMarker='provider-private-'+randomUUID();let raw='';
  const cases=[
    {name:'selected record value',json:'{"data":[{"id":"A1","amount":1e400}]}'},
    {name:'unselected nested record value',json:'{"data":[{"id":"A1","unselected":{"values":[-1e400]}}]}'},
    {name:'unused response metadata',json:'{"data":[{"id":"A1"}],"metadata":{"total":1e400}}'},
    {name:'pagination metadata outside next cursor',json:'{"data":[{"id":"A1"}],"paging":{"next":null,"total":-1e400}}'},
  ];
  await fixture((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(raw);},async(origin,policy)=>{
    for(const item of cases)await t.test(item.name,async()=>{
      raw=item.json.slice(0,-1)+',"private":'+JSON.stringify(privateMarker)+'}';
      const source=item.name.startsWith('pagination')?{...config(origin),pagination:{kind:'cursor',parameter:'cursor',sizeParameter:'limit',size:2,nextCursorPath:'/paging/next'} as const}:config(origin);
      await assert.rejects(readHttpPage(source,{policy,position:{index:0,cursor:null},signal:signal()}),code('DATA_HTTP_INVALID_JSON',privateMarker));
    });
    raw='{"data":[{"id":"A1","positive":1e308,"negative":-1e308,"text":"1e400","zero":0,"flag":false,"empty":null}]}';
    assert.deepEqual((await readHttpPage(config(origin),{policy,position:{index:0,cursor:null},signal:signal()})).records,[{id:'A1',positive:1e308,negative:-1e308,text:'1e400',zero:0,flag:false,empty:null}]);
  });
});

test('lossy JSON numbers in records or unused metadata are rejected while equivalent decimals and numeric strings survive',async t=>{
  const privateMarker='provider-private-'+randomUUID();let raw='';
  const cases=[
    {name:'rounded positive integer',json:'{"data":[{"id":"A1","amount":9007199254740993}]}'},
    {name:'rounded negative integer',json:'{"data":[{"id":"A1","amount":-9007199254740993}]}'},
    {name:'rounded fractional value',json:'{"data":[{"id":"A1","amount":0.10000000000000001}]}'},
    {name:'nonzero value underflow',json:'{"data":[{"id":"A1","amount":1e-400}]}'},
    {name:'unselected nested rounded integer',json:'{"data":[{"id":"A1","unselected":{"values":[9007199254740993]}}]}'},
    {name:'unused rounded response metadata',json:'{"data":[{"id":"A1"}],"metadata":{"total":9007199254740993}}'},
    {name:'pagination metadata underflow',json:'{"data":[{"id":"A1"}],"paging":{"next":null,"total":1e-400}}'},
  ];
  await fixture((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(raw);},async(origin,policy)=>{
    for(const item of cases)await t.test(item.name,async()=>{
      raw=item.json.slice(0,-1)+',"private":'+JSON.stringify(privateMarker)+'}';
      const source=item.name.startsWith('pagination')?{...config(origin),pagination:{kind:'cursor',parameter:'cursor',sizeParameter:'limit',size:2,nextCursorPath:'/paging/next'} as const}:config(origin);
      await assert.rejects(readHttpPage(source,{policy,position:{index:0,cursor:null},signal:signal()}),code('DATA_HTTP_INVALID_JSON',privateMarker));
    });
    raw='{"data":[{"id":"A1","exponent":1e3,"decimal":1.2300,"small":0.0012300,"large":2e18,"zero":0e99999999999999999999999,"integerText":"9007199254740993","tinyText":"1e-400"}]}';
    assert.deepEqual((await readHttpPage(config(origin),{policy,position:{index:0,cursor:null},signal:signal()})).records,[{id:'A1',exponent:1000,decimal:1.23,small:0.00123,large:2e18,zero:0,integerText:'9007199254740993',tinyText:'1e-400'}]);
  });
});

test('authentication value echo is rejected even when JSON escapes hide the literal bytes',async()=>{
  const secret='fixture-'+randomUUID();let escaped=false;
  await fixture((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});const raw=JSON.stringify({data:[{id:'A1',echo:secret}]});res.end(escaped?raw.replaceAll('f','\\u0066'):raw);},async(origin,policy)=>{
    for(escaped of [false,true])await assert.rejects(readHttpPage({...config(origin),auth:{kind:'bearer',credentialRef:'fixture'}},{policy,position:{index:0,cursor:null},secret,signal:signal()}),code('DATA_HTTP_SECRET_ECHO',secret));
  });
});

test('beforeSend rechecks admission after destination approval and uses only the freshly resolved credential',async()=>{
  let requests=0,authorization:string|undefined,echo=false;
  const finalSecret='fixture-'+randomUUID();
  await fixture((req,res)=>{requests++;authorization=req.headers.authorization;res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({data:[{id:'A1',...(echo?{echo:finalSecret}:{})}]}));},async(origin,policy)=>{
    const source={...config(origin),auth:{kind:'bearer',credentialRef:'fixture'}} as DataHttpConfig;
    await assert.rejects(readHttpPage(source,{policy,position:{index:0,cursor:null},secret:'old-secret',signal:signal(),beforeSend:async()=>{throw new DomainError('授权已撤销。',403,'FORBIDDEN');}}),code('FORBIDDEN'));
    assert.equal(requests,0);
    await readHttpPage(source,{policy,position:{index:0,cursor:null},secret:'old-secret',signal:signal(),beforeSend:async()=>finalSecret});
    assert.equal(authorization,'Bearer '+finalSecret);
    await assert.rejects(readHttpPage(source,{policy,position:{index:0,cursor:null},secret:'old-secret',signal:signal(),beforeSend:async()=>undefined}),code('DATA_HTTP_CREDENTIAL_UNAVAILABLE'));
    assert.equal(requests,1);
    echo=true;await assert.rejects(readHttpPage(source,{policy,position:{index:0,cursor:null},secret:'old-secret',signal:signal(),beforeSend:async()=>finalSecret}),code('DATA_HTTP_SECRET_ECHO',finalSecret));
    let admissions=0;await assert.rejects(readHttpPage(source,{policy:{allowedOrigins:[]},position:{index:0,cursor:null},signal:signal(),beforeSend:async()=>{admissions++;return finalSecret;}}),code('DATA_ORIGIN_NOT_APPROVED'));assert.equal(admissions,0);
  });
});

test('an in-flight request is cancelled and a stalled server fails at the ten-second deadline',async()=>{
  let received:()=>void=()=>{};
  await fixture((_req,_res)=>received(),async(origin,policy)=>{
    const controller=new AbortController();const arrived=new Promise<void>(resolve=>{received=resolve;});
    const pending=readHttpPage(config(origin),{policy,position:{index:0,cursor:null},signal:controller.signal});await arrived;controller.abort();await assert.rejects(pending,code('DATA_HTTP_CANCELLED'));
    const started=Date.now();await assert.rejects(readHttpPage(config(origin),{policy,position:{index:0,cursor:null},signal:signal()}),code('DATA_HTTP_TIMEOUT'));assert.ok(Date.now()-started>=9500);assert.ok(Date.now()-started<12000);
  });
});
