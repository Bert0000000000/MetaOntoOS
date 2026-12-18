import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const mod=await import('../src/personal-runtime-policy.mjs').catch(()=>({}));
const permit=mod.permitNativeRpc??(()=>true);
const admin={administration:true};
test('trusted account ownership allows official Agent and plugin forms',()=>{
 const read={args:{agentPreset:'standard'}}, update={args:{ns:'agent-preset-registry',patch:{selectedDefault:'cordis'},expectedRevision:0}};
 assert.equal(permit('agentPresets/read',read,admin),true);
 assert.equal(permit('agentPresets/select',{args:{agentId:'own',agentPreset:'cordis'}},admin),true);
 assert.equal(permit('settings/update',update,admin),true);
 for(const ns of ['agent-loop','shell','subagent','subagent-model-selection','web-search-deepseek','ui-settings'])assert.equal(permit('settings/update',{args:{ns,patch:{enabled:true},expectedRevision:0}},admin),true,ns);
 for(const mode of [undefined,{}, {administration:1},{administration:'true'},{administration:false}]){
  assert.equal(permit('agentPresets/read',read,mode),false);assert.equal(permit('settings/update',update,mode),false);
 }
 for(const ns of ['sandbox-policy','permission','approval','connection','credentials','metaontoos-personal-platform','web-runtime','config-editor'])assert.equal(permit('settings/update',{args:{ns,patch:{enabled:true}}},admin),false,ns);
 assert.equal(permit('settings/update',{args:{ns:'agent-preset-registry',patch:JSON.parse('{"selectedDefault":"standard","__proto__":{}}')}},admin),false);
 assert.equal(permit('settings/update',{args:{ns:'agent-preset-registry',patch:{defaultId:'cordis'}}},admin),false);
 assert.equal(permit('credentials/resolve',{args:{ref:'OWN_KEY'}},admin),false);
 assert.equal(permit('session/create',{args:{request:{cwd:'/workspace',agentPreset:'cordis'}}},admin),true);
  const envelope={result:{ok:true,value:{namespaces:['agent-preset-registry','shell','cotTranslation','sandbox-policy','credentials','web-runtime'].map(ns=>({ns}))}}};
  assert.deepEqual(mod.filterNativeSettings(envelope,admin).result.value.namespaces.map(x=>x.ns),['agent-preset-registry','shell','cotTranslation']);
});

test('official plugin-page switches address live entry ids and supported bundles',()=>{
 for(const id of ['include:agent-loop','include:subagent','include:web-search-deepseek','include:subagent-model-selection-settings']){
  assert.equal(permit('pluginManager/setPluginEnabled',{args:{id,enabled:true}},admin),true,id);
  assert.equal(permit('pluginManager/setPluginEnabled',{args:{id,enabled:false}},admin),true,id);
 }
 for(const name of ['@deepseek-ai/dsh-experimental-inspector-profile','@deepseek-ai/dsh-experimental-session-search','@deepseek-ai/dsh-experimental-terminal-bundle','@deepseek-ai/dsh-experimental-tool-worktree','@deepseek-ai/dsh-experimental-cot-translation-bundle','@deepseek-ai/dsh-subagent-claude-code','@deepseek-ai/dsh-subagent-codex']){
  assert.equal(permit('pluginManager/setBundleEnabled',{args:{name,enabled:true}},admin),true,name);
  assert.equal(permit('pluginManager/setBundleEnabled',{args:{name,enabled:false}},admin),true,name);
 }
 assert.equal(permit('pluginManager/setBundleEnabled',{args:{name:'@deepseek-ai/dsh-base',enabled:false}},admin),false);
 assert.equal(permit('pluginManager/setBundleEnabled',{args:{name:'@deepseek-ai/dsh-experimental-inspector-profile',enabled:true,extra:1}},admin),false);
 assert.equal(permit('pluginManager/setBundleEnabled',{args:{name:'@deepseek-ai/dsh-experimental-inspector-profile',enabled:'yes'}},admin),false);
 assert.equal(permit('pluginManager/setBundleEnabled',{args:{name:'@deepseek-ai/dsh-experimental-inspector-profile',enabled:true}},{administration:false}),false);
 assert.equal(permit('pluginManager/removeBundle',{args:{name:'@deepseek-ai/dsh-experimental-inspector-profile'}},admin),false);
});

test('official cot-translation client mounts only its own read and translate methods',()=>{
 const contribution={package:'@deepseek-ai/dsh-experimental-client-ui-cot-translation',descriptors:[
  {service:'cotTranslation',namespace:'cotTranslation',method:'limits'},
  {service:'cotTranslation',namespace:'cotTranslation',method:'translate'},
 ]};
 assert.equal(permit('$mount',{args:contribution},admin),true);
 assert.equal(permit('$mount',{args:{...contribution,package:'@evil/payload'}},admin),false);
 assert.equal(permit('$mount',{args:{...contribution,descriptors:[...contribution.descriptors,{service:'cotTranslation',namespace:'cotTranslation',method:'delete'}]}},admin),false);
 assert.equal(permit('$mount',{args:{...contribution,descriptors:[{service:'other',namespace:'cotTranslation',method:'limits'},{...contribution.descriptors[1]}]}},admin),false);
 assert.equal(permit('$mount',{args:contribution},{administration:false}),false);
 assert.equal(permit('cotTranslation/limits',{args:{}},admin),true);
 assert.equal(permit('cotTranslation/limits',{args:{extra:true}},admin),false);
 assert.equal(permit('cotTranslation/translate',{args:{provider:'bing',targetLanguage:'auto',text:'hello'}},admin),true);
 assert.equal(permit('cotTranslation/translate',{args:{provider:'bing',targetLanguage:'auto',text:'hello',sessionId:'own-session'}},admin),true);
 for(const args of [{provider:'',targetLanguage:'auto',text:'x'},{provider:'bing',targetLanguage:'',text:'x'},{provider:'bing',targetLanguage:'auto',text:''},{provider:'bing',targetLanguage:'auto',text:'x',extra:1},{provider:'bing',targetLanguage:'auto',text:'x',sessionId:''}])assert.equal(permit('cotTranslation/translate',{args},admin),false);
});

test('personal session creation rejects the management preset and keeps ordinary official presets',()=>{
 assert.equal(permit('session/create',{args:{request:{cwd:'/workspace',agentPreset:'cordis'}}}),false);
 for(const agentPreset of ['standard','ptc','minimal'])assert.equal(permit('session/create',{args:{request:{cwd:'/workspace',agentPreset}}}),true);
});

test('native schedule list permits only the official session request read',()=>{
 for(const sessionId of ['own-session','019a1040-7605-7c5e-b869-7e7fb692c59b'])assert.equal(permit('schedule/list',{args:{request:{sessionId}}}),true);
 for(const payload of [undefined,null,{},[],{args:null},{args:[]},{args:{}},{args:{request:null}},{args:{request:[]}},{args:{request:{}}},...['',null,17,{},[]].map(sessionId=>({args:{request:{sessionId}}}))])assert.equal(permit('schedule/list',payload),false);
 for(const field of ['accountId','workspaceId','principalId','path','cwd','filePath','__proto__']){
  assert.equal(permit('schedule/list',{args:{request:{sessionId:'own-session',[field]:'caller-selected'}}}),false,field+' request selection');
  assert.equal(permit('schedule/list',{args:{request:{sessionId:'own-session'},[field]:'caller-selected'}}),false,field+' extra argument');
  assert.equal(permit('schedule/list',{args:{request:{sessionId:'own-session'}},[field]:'caller-selected'}),false,field+' extra payload');
 }
});

test('native schedule catalog permits only zero arguments and all other schedule methods stay denied',()=>{
 assert.equal(permit('schedule/catalog',{args:{}}),true);
 for(const payload of [undefined,null,{},[],{args:null},{args:[]},{args:{request:{}}},{args:{sessionId:'own-session'}},{args:{accountId:'other'}},{args:{workspaceId:'other'}},{args:{path:'/workspace/other'}},{args:{},accountId:'other'}])assert.equal(permit('schedule/catalog',payload),false);
 for(const endpoint of ['schedule/create','schedule/update','schedule/delete','schedule/history','schedule/activate','schedule/stop','schedule/unknown']){
  assert.equal(permit(endpoint,{args:{}}),false,endpoint);
  assert.equal(permit(endpoint,{args:{request:{sessionId:'own-session',id:'task'}}}),false,endpoint);
 }
});

test('native model policy retains official provider forms while refusing host administration and namespace replacement',()=>{
 const mutate=ops=>({args:{ns:'llm-pi-ai',ops,expectedRevision:0}});
 assert.equal(permit('settings/mutate',mutate([{op:'set',path:['providers','my-api'],value:{api:'openai-completions',models:[{id:'model'}]}}])),true);
 assert.equal(permit('settings/mutate',mutate([{op:'unset',path:['providers','my-api']}])),true);
 for(const endpoint of ['pluginManager/install','pluginInventory/list','settings/openSettingsDocument','settings/replace','settings/update','directoryPicker/pick','session/openWorkspacePath'])assert.equal(permit(endpoint,{args:{}}),false,endpoint);
 for(const path of [[],['providers'],['providers','__proto__'],['providers','x','constructor'],['enabled']])assert.equal(permit('settings/mutate',mutate([{op:'set',path,value:{}}])),false,JSON.stringify(path));
 assert.equal(permit('settings/mutate',{args:{ns:'ui-settings',ops:[{op:'set',path:['enabled'],value:true}]}}),false);
 assert.equal(permit('settings/mutate',{args:{ns:'llm-deepseek',ops:[{op:'set',path:['apiKey'],value:'secret-literal'}]}}),false);
 assert.equal(permit('credentials/set',{args:{ref:'MY_API_KEY',value:'my-own-key'}}),true);
 assert.equal(permit('credentials/resolve',{args:{ref:'MY_API_KEY'}}),false);
 assert.equal(permit('session/prompt',{args:{request:{sessionId:'own-session'}}}),true);
 assert.equal(permit('session/newUnknownAdminMethod',{args:{}}),false);
 assert.equal(permit('session/create',{args:{request:{cwd:'/etc',agentPreset:'standard'}}}),false);
 assert.equal(permit('session/create',{args:{request:{cwd:'/workspace/../home/dsh'}}}),false);
 assert.equal(permit('session/create',{args:{request:{cwd:'/workspace',agentPreset:'unapproved'}}}),false);
 assert.equal(permit('session/create',{args:{request:{cwd:'/workspace',sandbox:'danger-full-access'}}}),false);
 assert.equal(permit('session/create',{args:{request:{cwd:'/workspace',agentPreset:'standard'}}}),true);
 assert.equal(permit('workspace/create',{args:{request:{path:'/home/dsh'}}}),false);
 assert.equal(permit('workspace/create',{args:{request:{path:'/workspace/project'}}}),true);
 assert.equal(permit('directoryPicker/list',{args:{}}),true);
 assert.equal(permit('directoryPicker/list',{args:{path:'/workspace/project'}}),true);
 assert.equal(permit('directoryPicker/list',{args:{path:'/workspace'}}),true);
 for(const path of ['/','/home','/home/dsh'])assert.equal(permit('directoryPicker/list',{args:{path}}),true,path);
 for(const path of ['/etc','/home/dsh/.dsh','/home/dsh/.dsh/sessions','/home/dsh/.agents','/home/dsh/.metaontoos','/workspace/../home','relative','/workspace\\private','/workspace/\0'])assert.equal(permit('directoryPicker/list',{args:{path}}),false,JSON.stringify(path));
 assert.equal(permit('directoryPicker/list',{args:{path:'/workspace',extra:1}}),false);
 assert.equal(permit('directoryPicker/list',{args:{path:null}}),false);
 assert.equal(permit('directoryPicker/pick',{args:{}}),false);
 assert.equal(permit('directoryPicker/createDirectory',{args:{path:'/workspace',name:'new-project'}}),true);
 assert.equal(permit('directoryPicker/createDirectory',{args:{path:'/workspace/existing',name:'child'}}),true);
 for(const args of [{path:'/home/dsh',name:'x'},{path:'/etc',name:'x'},{path:'/workspace',name:''},{path:'/workspace',name:'..'},{path:'/workspace',name:'a/b'},{path:'/workspace',name:'a\\b'},{path:'/workspace',name:'x',extra:1}])assert.equal(permit('directoryPicker/createDirectory',{args}),false,JSON.stringify(args));
});

test('settings describe filtering cannot return host/plugin configuration',()=>{
 const envelope={type:'server-response',rpcId:'x',result:{ok:true,value:{writable:true,hasDocument:true,namespaces:[{ns:'llm-pi-ai'},{ns:'llm-deepseek'},{ns:'ui-theme'},{ns:'ui-settings',value:{enabled:true}},{ns:'plugin-manager'},{ns:'web-runtime'}]}}};
 const result=mod.filterNativeSettings?.(envelope)??envelope;
 assert.deepEqual(result.result.value.namespaces.map(v=>v.ns),['llm-pi-ai','llm-deepseek','ui-theme']);
});

test('official shell boot probes and the session-status stream stay open to the owning account',()=>{
 // GitHub #92 D1: the official web shell performs read-only boot probes
 // (remoteConnection/status, web/listProviders) and follows the session-status
 // stream. Refusing them produced 403 noise and a RemoteError in a healthy
 // workbench, so they belong to the allowlist like the other read-only forms.
 assert.equal(permit('remoteConnection/status',{args:{id:null}}),true);
 assert.equal(permit('remoteConnection/status',{args:{}}),true);
 assert.equal(permit('web/listProviders',{args:{}}),true);
 for(const endpoint of ['remoteConnection/enable','web/replaceProviders','web/installProvider','remoteConnection/unknown'])
  assert.equal(permit(endpoint,{args:{}}),false,endpoint);
 assert.ok(mod.nativeStreams?.has('sessionStatus/follow'),'session-status reading stream must be forwardable');
 for(const endpoint of ['pluginManager/install','settings/replace','credentials/resolve'])assert.equal(mod.nativeStreams.has(endpoint),false,endpoint);
});

test('session-status reading marks accept only the strict owner acknowledgement shapes',()=>{
  for(const action of [{type:'unread'},{type:'read',throughTurn:0},{type:'acknowledge',throughTurn:9}]){
   assert.equal(permit('sessionStatus/mark',{args:{sessionId:'session-a',action}}),true,JSON.stringify(action));
  }
  for(const payload of [
   undefined,null,{},[],{args:null},{args:[]},{args:{}},{args:{sessionId:'session-a'}},{args:{action:{type:'unread'}}},
   {args:{sessionId:'session-a',action:{type:'unread'},extra:true}},
   {args:{sessionId:'',action:{type:'unread'}}},
   {args:{sessionId:'session\\a',action:{type:'unread'}}},
   {args:{sessionId:'session-a',action:null}},
   {args:{sessionId:'session-a',action:[]}},
   {args:{sessionId:'session-a',action:{type:'forged'}}},
   {args:{sessionId:'session-a',action:{type:'unread',throughTurn:1}}},
   {args:{sessionId:'session-a',action:{type:'read'}}},
   {args:{sessionId:'session-a',action:{type:'read',throughTurn:-1}}},
   {args:{sessionId:'session-a',action:{type:'read',throughTurn:1.5}}},
   {args:{sessionId:'session-a',action:{type:'read',throughTurn:'1'}}},
   {args:{sessionId:'session-a',action:{type:'acknowledge',throughTurn:1,extra:true}}},
   JSON.parse('{"args":{"sessionId":"session-a","action":{"type":"read","throughTurn":1, "__proto__": {}}}}')
  ])assert.equal(permit('sessionStatus/mark',payload),false,JSON.stringify(payload));
});

test('browser bootstrap binds stale page writes and websocket upgrades to the account that loaded it',async()=>{
 const storage=new Map(),calls=[];let responseStatus=200,checkSession;
 const nativeStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k),clear:()=>storage.clear(),key:i=>[...storage.keys()][i]??null,get length(){return storage.size;}};
 const location={href:'http://127.0.0.1:3103/',origin:'http://127.0.0.1:3103',host:'127.0.0.1:3103',reload(){calls.push('reload');},replace(){calls.push('replace');}};
 class Socket{constructor(url){this.url=url;} static OPEN=1;}
 const context={URL,Request,Headers,Response,Map,Proxy,Reflect,JSON,Object,WebSocket:Socket,localStorage:nativeStorage,sessionStorage:nativeStorage,location,fetch:async(input,init)=>{calls.push({input,init});return new Response(JSON.stringify(input==='/metaontoos-platform/auth/session'?{user:{id:'account-a'},capabilities:{dshAdmin:true},expiresAt:new Date(Date.now()+60000).toISOString()}:{code:'ACCOUNT_CHANGED'}),{status:responseStatus});},setInterval:fn=>{checkSession=fn;return 0;},addEventListener(){},document:{},console};
 context.window=context;context.globalThis=context;
 vm.runInNewContext(mod.accountBootstrapScript?.('account-a')??'',context);
 assert.equal(Object.hasOwn(context,'__METAONTOOS_DSH_ADMINISTRATION__'),false);
 await context.fetch('/api/credentials/set',{method:'POST',body:'{}'});
 assert.equal(calls[0].init.headers.get('X-MetaOntoOS-Account-Match'),'account-a');
 assert.equal(typeof context.__DSH_FILE_UPLOAD__?.fetch,'function','the official upload client must reuse the account-bound page fetch');
 await context.__DSH_FILE_UPLOAD__.fetch('/api/session/uploadFileBinary?sessionId=session-a&name=orders.csv',{method:'POST',headers:{'content-type':'application/octet-stream'},body:'bytes'});
 const upload=calls.at(-1);
 assert.equal(upload.input,'/api/session/uploadFileBinary?sessionId=session-a&name=orders.csv');
 assert.equal(upload.init.method,'POST');assert.equal(upload.init.body,'bytes');
 assert.equal(upload.init.headers.get('content-type'),'application/octet-stream');
 assert.equal(upload.init.headers.get('X-MetaOntoOS-Account-Match'),'account-a');
 for(const path of ['/metaontoos-platform/ontology-api/model','/metaontoos-platform/shared-api/state','/metaontoos-platform/ai-api/resources','/metaontoos-platform/data-api/assets','/metaontoos-platform/semantic-data-api/mapping/context','/metaontoos-platform/ontology-kernel-api/commands','/metaontoos-platform/application-api/proposals']){
  await context.fetch(path,{headers:{'X-MetaOntoOS-Account-Match':'caller-cannot-select-b'}});
  assert.equal(new Headers(calls.at(-1).init.headers).get('X-MetaOntoOS-Account-Match'),'account-a');
 }
 await context.fetch('https://external.example/metaontoos-platform/shared-api/state');
 assert.equal(calls.at(-1).init,undefined);
 const socket=new context.WebSocket('ws://127.0.0.1:3103/api/remote.mux');
 assert.equal(new URL(socket.url).searchParams.get('accountMatch'),'account-a');
 context.localStorage.setItem('conversation-draft','only-a');
 assert.equal(storage.has('conversation-draft'),false);
 assert.equal(context.localStorage.getItem('conversation-draft'),'only-a');
 assert.equal([...storage.keys()].some(k=>k.includes('account-a')),true);
 await checkSession();assert.equal(calls.includes('reload'),false,'a platform role change must not rebuild personal settings');
 responseStatus=409;await context.fetch('/metaontoos-platform/shared-api/state');
 await new Promise(setImmediate);
 assert.equal(calls.includes('reload'),true);
 assert.equal(context.localStorage.getItem('conversation-draft'),null);
});
