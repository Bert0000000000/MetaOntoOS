/** Acceptance must never target the daily ontology, including when CI is set locally. */
export function assertRecognitionAcceptanceScope({optIn,workspaceId,apiPort,origin}) {
  if(optIn===true&&/^test-recognition-ui-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(workspaceId)&&apiPort===3134&&origin==='http://127.0.0.1:3133')return;
  throw new Error('Recognition acceptance requires explicit opt-in and a UUID test workspace on owned3133/3134.');
}

export function assertRecognitionDatabaseTarget({applicationUrl,adminUrl}) {
  const application=new URL(applicationUrl),admin=new URL(adminUrl);
  for(const target of [application,admin])if(!['postgres:','postgresql:'].includes(target.protocol)||!['127.0.0.1','localhost'].includes(target.hostname)||target.port!=='56422'||target.pathname!=='/postgres')throw Error('Unexpected recognition acceptance database target.');
  if(application.hostname!==admin.hostname)throw Error('Acceptance application and cleanup must use the exact same database hostname.');
  if(application.username!=='metaontoos_ontology_app')throw Error('Acceptance application must use its restricted runtime database role.');
}
