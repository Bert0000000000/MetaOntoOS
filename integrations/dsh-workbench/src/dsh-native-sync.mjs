// 0.2.3 ships the official Agent Team service and UI from dsh-base and
// dsh-web-app, so no plugin-page bundle switch can express the `agentTeams`
// flag. Published feature policy still governs the per-Agent Team tools.
/** Shared capability flags that have a direct official-plugin switch. */
export const nativeFeatureBindings=Object.freeze(new Map());

/** A few official plugin rows are the same capability switch as a shared flag. */
export const nativePluginBindings=Object.freeze(new Map([
  ['include:subagent','subagents'],
]));

export function boundFeatureForBundle(name){
  return nativeFeatureBindings.get(name);
}

export function boundFeatureForPlugin(id){
  return nativePluginBindings.get(id);
}

/** Make the official bundle list read the same published capability state. */
export function overlayBundleEnvelope(envelope,flags){
  const value=envelope?.result?.value;
  if(!Array.isArray(value)||!flags)return envelope;
  return {...envelope,result:{...envelope.result,value:value.map(bundle=>{
    const feature=boundFeatureForBundle(bundle?.name);
    return feature&&typeof flags[feature]==='boolean'?{...bundle,enabled:flags[feature]}:bundle;
  })}};
}

/** Make the official plugin row list read the same published capability state. */
export function overlayPluginEnvelope(envelope,flags){
  const value=envelope?.result?.value;
  if(!Array.isArray(value)||!flags)return envelope;
  return {...envelope,result:{...envelope.result,value:value.map(plugin=>{
    const feature=boundFeatureForPlugin(plugin?.entryId);
    return feature&&typeof flags[feature]==='boolean'?{...plugin,enabled:flags[feature]}:plugin;
  })}};
}

/** The official plugin page expects a ChangeResult inside a server-response. */
export function boundChangeEnvelope(rpcId,name,enabled){
  return {type:'server-response',rpcId,result:{ok:true,value:{changed:true,application:'applied',stage:'enable',target:name,enabled}}};
}
