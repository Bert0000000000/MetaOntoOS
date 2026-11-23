import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import definition from '../../../frontend/packages/workbench/src/contracts/metaontoos-agent.json' with {type:'json'};
import {contextRoot} from './context-root.mjs';

const declaration='@deepseek-ai/dsh-agent-preset',persona='@deepseek-ai/dsh-persona';
const entryId='metaontoos-managed-agent-preset';
/** Every operational section shown in the built-in employee is also consumed
 * by its native Agent. Skill ordering follows the canonical definition. */
const personaPrefix=(()=>{
 const employee=definition.employee;
 return [
  `角色：${employee.role}`,
  `职责：\n${employee.responsibilities.map(value=>`- ${value}`).join('\n')}`,
  employee.instructions,
  `能力边界：\n${employee.boundaries.map(value=>`- ${value}`).join('\n')}`,
  `输入要求：\n${employee.inputRequirements}`,
  `输出要求：\n${employee.outputRequirements}`,
  `技能：\n${employee.skills.map(skill=>`${skill.name}\n${skill.description}\n${skill.content}`).join('\n\n')}`,
 ].join('\n\n');
})();
/** Derive from the live raw Standard composition, retaining policy baselines and !!js selectors. */
function presetFrom(standard,personaModule){
 if(!standard||!Array.isArray(standard.plugins))throw new Error('Standard preset composition is unavailable.');
 const next=structuredClone(standard);
 next.id=definition.id;next.name=definition.name;next.description=definition.description;
 const isPersona=row=>row.name===persona||row.name===personaModule;
 const replace=rows=>rows.map(row=>isPersona(row)?{...row,disabled:false,config:{...row.config,prefix:personaPrefix}}:row.group&&Array.isArray(row.config)?{...row,config:replace(row.config)}:row);
 let personaCount=0;
 const count=rows=>{for(const row of rows){if(isPersona(row))personaCount++;if(row.group&&Array.isArray(row.config))count(row.config);}};
 count(next.plugins);
 if(personaCount>1)throw new Error('Standard preset has ambiguous persona rows.');
 next.plugins=replace(next.plugins);
 if(!personaCount){if(next.plugins.some(row=>row.id==='metaontoos-persona'))throw new Error('MetaOntoOS persona row conflicts.');next.plugins.push({id:'metaontoos-persona',name:persona,config:{prefix:personaPrefix}});}
 return next;
}

/** Owned, ephemeral Loader declaration. No profile/home writes and no default/model changes. */
export function registerMetaOntoOSPreset(ctx,{packageRoot}){
 const require=createRequire(resolve(packageRoot,'.local/package.json'));
 const moduleUrl=name=>pathToFileURL(require.resolve(name)).href;
 const personaModule=moduleUrl(persona);
 let tree,pending,stopped=false,ownsIdentity=false;
 const entries=()=>tree?[...tree.entries()].filter(entry=>entry.options.id===entryId):[];
 const dispose=async()=>{
  ownsIdentity=false;
  if(!tree)return;
  await Promise.allSettled([...tree.entries()].map(entry=>entry.fiber?.dispose()));
  tree.root.stop();
 };
 async function run(){
  if(stopped)throw new Error('MetaOntoOS preset owner is stopped.');
  const editor=ctx.get('configEditor'),registry=ctx.get('agentPresets');
  if(!editor||!registry)throw new Error('Official preset services are not ready.');
  const raw=editor.entries();
  if(raw.some(entry=>entry.options.name===declaration&&entry.options.config?.id===definition.id))throw new Error('MetaOntoOS preset identity conflicts with a user declaration.');
  const candidates=raw.filter(entry=>!entry.disabled&&entry.options.name===declaration&&entry.options.config?.id==='standard');
  if(candidates.length!==1)throw new Error('A unique active Standard preset is required.');
  const config=presetFrom(candidates[0].options.config,personaModule);
  const roster=await registry.list();
  if(stopped)throw new Error('MetaOntoOS preset owner is stopped.');
  const previous=entries()[0],listed=roster.find(preset=>preset.id===definition.id);
  if(listed&&(!previous||previous.fiber?.state!==2))throw new Error('MetaOntoOS preset identity conflicts with another owner.');
  if(previous?.fiber?.state===2&&listed&&!listed.broken&&isDeepStrictEqual(previous.options.config,config)){ownsIdentity=true;return;}
  if(!tree){
   const {EntryTree}=await import(moduleUrl('@deepseek-ai/cordis-plugin-loader'));
   class OwnedPresetTree extends EntryTree{write(){}}
   // A separate tree rooted in the Host realm must not replace the Host entry's
   // subtree (Teams has its own tree). Cleanup still belongs to this Host plugin.
   tree=new OwnedPresetTree(contextRoot(ctx).extend({baseUrl:ctx.baseUrl}));
  }
  if(previous&&(!listed||listed.broken||previous.fiber?.state!==2))await dispose();
  ownsIdentity=false;
  await tree.root.update([{id:entryId,name:moduleUrl(declaration),config}]);await tree.await();
  if(stopped){await dispose();throw new Error('MetaOntoOS preset owner is stopped.');}
  if(entries()[0]?.fiber?.state!==2){await dispose();throw new Error('MetaOntoOS preset declaration activation failed.');}
  const active=(await registry.list()).find(preset=>preset.id===definition.id);
  if(!active||active.broken){await dispose();throw new Error('MetaOntoOS preset composition activation failed.');}
  ownsIdentity=true;
 }
 const manager={
  entries,
  matches(){
   const raw=ctx.get('configEditor')?.entries()??[];
   if(raw.some(entry=>entry.options.name===declaration&&entry.options.config?.id===definition.id))return false;
   const source=raw.filter(entry=>!entry.disabled&&entry.options.name===declaration&&entry.options.config?.id==='standard');
   return source.length===1&&entries()[0]?.fiber?.state===2&&isDeepStrictEqual(entries()[0].options.config,presetFrom(source[0].options.config,personaModule));
  },
  /** Synchronous, bounded projection for the protected runtime endpoint. A
   * roster identity alone is never evidence that this Host owns its persona. */
  status(){
   const unavailable={id:definition.id,managed:false,ready:false};
   try{
    if(stopped||!ownsIdentity||entries()[0]?.fiber?.state!==2)return unavailable;
    const raw=ctx.get('configEditor')?.entries()??[];
    if(raw.some(entry=>entry.options.name===declaration&&entry.options.config?.id===definition.id))return unavailable;
    return {id:definition.id,managed:true,ready:manager.matches()};
   }catch{return unavailable;}
  },
  refresh(){if(stopped)return Promise.reject(new Error('MetaOntoOS preset owner is stopped.'));return pending??=run().catch(error=>{ownsIdentity=false;throw error;}).finally(()=>{pending=undefined;});},
  async stop(){stopped=true;await pending?.catch(()=>{});await dispose();},
 };
 ctx.effect(()=>()=>manager.stop(),'metaontoos.agentPreset');
 return manager;
}
