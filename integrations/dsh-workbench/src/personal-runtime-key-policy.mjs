// Read the official provider directory and settings; never introduce a second model configuration.
const keyProtocols=new Set(['openai-completions','openai-responses','anthropic-messages']);
const rejected=code=>Object.assign(new Error(code==='PERSONAL_KEY_REQUIRED'?'请先在个人配置→模型填写本人的 API Key。':'当前个人实例仅支持使用 API Key 的模型协议。'),{code});
export async function requirePersonalModelKey({options,providers,settings,builtinModels,resolve}){
 const route=providers.find(row=>row.provider===options.provider);
 if(!route||!['llm-pi-ai','llm-deepseek'].includes(route.settingsNs))throw rejected('PERSONAL_KEY_REQUIRED');
 const view=settings.find(row=>row.ns===route.settingsNs);
 const profile=(route.settingsPath??[]).reduce((value,key)=>value?.[key],view?.value);
 const ref=profile?.apiKeyEnv;
 if(typeof ref!=='string'||!ref.trim())throw rejected('PERSONAL_KEY_REQUIRED');
 if(route.settingsNs==='llm-pi-ai'){
  const protocol=profile.api??builtinModels(options.provider).find(model=>model.id===options.model)?.api;
  if(!keyProtocols.has(protocol))throw rejected('PERSONAL_API_PROTOCOL_REQUIRED');
 }
 const credential=await resolve(ref);
 if(typeof credential?.value!=='string'||!credential.value.trim())throw rejected('PERSONAL_KEY_REQUIRED');
}
