import {createOntologyApiHandler,readOntologyApiConfig} from './ontology-api-host.mjs';
const prefix='/metaontoos-platform/shared-api';
export function createSharedApiHandler(options) {
  return createOntologyApiHandler({...options,pathPrefix:prefix,upstreamPrefix:'/api/shared',methods:[
    [/^\/(?:state|history)$/,['GET']],[/^\/(?:commands|evaluate|credentials\/check)$/,['POST']],
    [/^\/parameters\/(?:SHARED|ONTO|DATA|AI|APP)\/[A-Za-z]+$/,['GET']]
  ]});
}
export async function registerSharedApiHost(ctx,{packageRoot,config:providedConfig}) {
  const config=providedConfig === undefined ? await readOntologyApiConfig(packageRoot) : providedConfig;
  const handler=createSharedApiHandler({config,authorize:req=>ctx.connection.requestRejection(req),origin:`http://127.0.0.1:${ctx.webServer.port}`});
  ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:prefix,handler}));
  return Boolean(config);
}
