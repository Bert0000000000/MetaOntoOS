import {chmod,readFile,rename,rm,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parseDocument} from 'yaml';

/**
 * DSH 0.2.x saved official plugin rows inside the profile's preset snapshots.
 * DSH 0.3.0-rc.4 renamed these two built-in packages and their row ids; the
 * old package names are no longer installed under the rc.4 dependency tree.
 * Only the exact, still-canonical legacy pairs are rewritten. Custom rows,
 * comments, expressions and all other profile content are left untouched.
 */
export const LEGACY_PRESET_RENAMES=Object.freeze([
 Object.freeze({fromId:'tool-office',fromPackage:'@deepseek-ai/dsh-tool-office',toId:'tool-document',toPackage:'@deepseek-ai/dsh-tool-document'}),
 Object.freeze({fromId:'tool-executor-ptc',fromPackage:'@deepseek-ai/dsh-tool-executor-ptc',toId:'tool-registry-ptc',toPackage:'@deepseek-ai/dsh-tool-registry-ptc'}),
]);

/** Rewrite canonical legacy rows in profile patch text without reserializing YAML. */
export function migrateLegacyPresetText(source){
 if(typeof source!=='string')throw new TypeError('Profile patch source must be a string.');
 const document=parseDocument(source,{keepSourceTokens:true});
 if(document.errors.length)throw new Error('Personal profile YAML cannot be migrated safely.');
 const changes=[];
 const visit=node=>{
  if(!node||typeof node!=='object')return;
  if(node.constructor?.name==='YAMLMap'){
   const id=node.items.find(pair=>pair.key?.value==='id')?.value;
   const name=node.items.find(pair=>pair.key?.value==='name')?.value;
   if(typeof id?.value==='string'&&typeof name?.value==='string'){
    const rename=LEGACY_PRESET_RENAMES.find(item=>item.fromId===id.value&&item.fromPackage===name.value);
    if(rename){
     id.value=rename.toId;
     name.value=rename.toPackage;
     changes.push({fromId:rename.fromId,fromPackage:rename.fromPackage,toId:rename.toId,toPackage:rename.toPackage});
    }
   }
   for(const pair of node.items)visit(pair.value);
  }else if(node.constructor?.name==='YAMLSeq'){
   for(const item of node.items)visit(item);
  }
 };
 visit(document.contents);
 if(!changes.length)return {text:source,changes};
 const eol=source.includes('\r\n')?'\r\n':'\n';
 const text=String(document).replace(/\r?\n/g,eol);
 const check=parseDocument(text);
 if(check.errors.length)throw new Error('Migrated personal profile YAML is invalid.');
 return {text,changes};
}

/** Atomically migrate one saved profile file; a missing file is a no-op. */
export async function migrateLegacyPresetProfile(file){
 let source;
 try{source=await readFile(file,'utf8');}catch(error){
  if(error.code==='ENOENT')return {file,changed:false,changes:[]};
  throw error;
 }
 const {text,changes}=migrateLegacyPresetText(source);
 if(!changes.length)return {file,changed:false,changes};
 const metadata=await stat(file);
 const temporary=`${file}.metaontoos-${process.pid}.tmp`;
 try{
  await writeFile(temporary,text,{encoding:'utf8',mode:metadata.mode&0o777,flag:'wx'});
  await chmod(temporary,metadata.mode&0o777);
  await rename(temporary,file);
 }catch(error){
  await rm(temporary,{force:true}).catch(()=>{});
  throw error;
 }
 return {file,changed:true,changes};
}

/** Called by the personal runtime before the official profile loader parses saved rows. */
export async function migratePersonalProfile(env,{warn=console.warn}={}){
 const file=join(env.DSH_HOME,'profiles','web','cordis.patch.yml');
 const result=await migrateLegacyPresetProfile(file);
 if(result.changed){
  warn(`[metaontoos] Migrated ${result.changes.length} legacy DSH preset plugin row(s) for this runtime.`);
  for(const change of result.changes)warn(`[metaontoos] ${change.fromId} (${change.fromPackage}) -> ${change.toId} (${change.toPackage})`);
 }
 return result;
}
