const reservedPorts=new Set([3099,3101,3103,3104,5174,8770]);
const disposableWorkspace=/^test-ai-ui-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const usablePort=value=>Number.isInteger(value)&&value>=1024&&value<=65535&&!reservedPorts.has(value);

export function assertAiAcceptanceScope({optIn,workspaceId,apiPort,origin}){
  if(optIn!==true||typeof workspaceId!=='string'||!disposableWorkspace.test(workspaceId)||!usablePort(apiPort))throw Error('Explicit disposable AI acceptance scope is required.');
  const url=new URL(origin);
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.origin!==origin||!usablePort(Number(url.port))||Number(url.port)===apiPort)throw Error('AI acceptance must use separate unreserved loopback ports.');
}

export function assertAiDatabaseTarget({applicationUrl,adminUrl}){
  const application=new URL(applicationUrl),admin=new URL(adminUrl);
  const name=process.env.METAONTOOS_TEST_DATABASE_NAME;
  const expectedPath=process.env.NODE_ENV==='test'&&/^metaontoos_personal_ai_[a-f0-9]{10}$/.test(name??'')?'/'+name:'/postgres';
  for(const url of [application,admin]){
    if(!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!=='127.0.0.1'||url.port!=='56422'||url.pathname!==expectedPath||url.search||url.hash)throw Error('AI acceptance database target rejected.');
  }
  if(application.username!=='metaontoos_ontology_app'||admin.username!=='postgres')throw Error('AI acceptance requires the restricted application role and verified admin target.');
}
