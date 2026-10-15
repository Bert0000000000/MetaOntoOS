/** Executed read-only inside one already label-verified acceptance container. Emits metadata only. */
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
let stage='public-modules';
try{
 const require=createRequire('/opt/dsh/package.json'),load=async name=>import(pathToFileURL(require.resolve(name)).href);
 const boot=await load('@deepseek-ai/dsh-app-boot'),{resolveConfig}=await load('@deepseek-ai/cordis');
 stage='profile-composition';
 const dir='/home/dsh/.dsh/profiles/web',installAnchor='/opt/dsh/package.json',profile=boot.loadProfileDirectory('personal-policy-projection',dir,installAnchor),context={dir,patchPath:profile.patchPath,installAnchor,home:'/home/dsh/.dsh',overlays:boot.loadOverlayPatches('personal-policy-projection','/run/dsh/personal.patch.yml')};
 const flatten=rows=>rows.flatMap(row=>[row,...row.group&&Array.isArray(row.config)?flatten(row.config):[]]),rows=flatten(boot.composeEntries([boot.readProfilePatches('personal-policy-projection',context,profile)]));
 const presetRows=rows.filter(row=>row.name==='@deepseek-ai/dsh-agent-preset'),disabledPresets=presetRows.filter(row=>row.disabled===true).map(row=>row.config?.id??row.id),presets=presetRows.filter(row=>row.disabled!==true).map(row=>{const policy=row.config?.plugins?.find(plugin=>plugin.id==='metaontoos-dsh-feature-policy');return {id:row.config?.id??row.id,entryId:row.id,hasManagedPolicy:!!policy,policyVersion:policy?.config?.version??null,flags:Object.fromEntries(Object.entries(policy?.config?.flags??{}).filter(([,value])=>typeof value==='boolean')),policyInject:policy?.inject??[]};});
 stage='session-log-schema';
 const log=rows.find(row=>row.name==='@deepseek-ai/dsh-session-log-deepseek'),logRuntime=await load('@deepseek-ai/dsh-session-log-deepseek'),logReference=log?resolveConfig(logRuntime,log.config??{}).enabled:null,logEnabled=typeof logReference?.get==='function'?logReference.get():logReference;
 stage='personal-host-dependencies';
 const host=await import('/opt/metaontoos/host.mjs');
 process.stdout.write(JSON.stringify({presets,disabledPresets,logEnabled,hostInject:host.inject,entries:rows.filter(row=>/config-editor|agent-preset|session-persistence|settings|^tools$/.test(row.id??'')).map(row=>({id:row.id,enabled:row.disabled!==true,inject:row.inject??[]}))}));
}catch{
 process.stdout.write(JSON.stringify({code:'PERSONAL_POLICY_PROJECTION_UNAVAILABLE',stage}));process.exitCode=1;
}
