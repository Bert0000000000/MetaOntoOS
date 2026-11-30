import {createOntologyApiHandler,readOntologyApiConfig} from './ontology-api-host.mjs';
const prefix='/metaontoos-platform/shared-api';
const sharedQueryParameters=(path,query)=>{
  const keys=[...query.keys()];
  if(path==='/history'){
    const limit=query.get('limit');
    return keys.length===1&&keys[0]==='limit'&&limit!==null&&/^[1-9][0-9]{0,2}$/u.test(limit)&&Number(limit)<=500;
  }
  return keys.length===0;
};
export function createSharedApiHandler(options) {
  return createOntologyApiHandler({...options,pathPrefix:prefix,upstreamPrefix:'/api/shared',queryParameters:sharedQueryParameters,methods:[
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
