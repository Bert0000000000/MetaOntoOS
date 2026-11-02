import {createOntologyApiHandler,readOntologyApiConfig} from './ontology-api-host.mjs';
const prefix='/metaontoos-platform/knowledge-api';
// Document ingest carries up to the backend's 1M-character text; search stays a small POST.
const METHODS=[[/^\/search$/,['POST']],[/^\/similar$/,['POST']],[/^\/combined$/,['POST']],[/^\/documents$/,['GET','POST']]];
const queryParameters=(path,query,method)=>{
 if(method!=='GET'||path!=='/documents')return false;
 if([...query.keys()].some(key=>!['page','pageSize'].includes(key)))return false;
 return [...query].every(([,value])=>/^[1-9][0-9]*$/.test(value)&&value.length<=7);
};
export function createKnowledgeApiHandler(options){return createOntologyApiHandler({...options,pathPrefix:prefix,upstreamPrefix:'/api/knowledge',maxBytes:2*1024*1024,responseBytes:2*1024*1024,methods:METHODS,queryParameters});}
export async function registerKnowledgeApiHost(ctx,{packageRoot,config:providedConfig}){const config=providedConfig===undefined?await readOntologyApiConfig(packageRoot):providedConfig;const handler=createKnowledgeApiHandler({config,authorize:req=>ctx.connection.requestRejection(req),origin:`http://127.0.0.1:${ctx.webServer.port}`});ctx.effect(()=>ctx.webServer.register({kind:'prefix',path:prefix,handler}));return Boolean(config);}
