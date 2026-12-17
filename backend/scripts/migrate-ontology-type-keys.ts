/**
 * L-01: audit and atomically migrate ontology instance keys to the typed namespace.
 *
 * Default is a read-only audit inside a rolled-back transaction. `--apply` first audits, refuses on
 * every issue, writes a rollback backup, then rewrites and verifies in one Neo4j transaction.
 *
 * Usage:
 *   npx tsx backend/scripts/migrate-ontology-type-keys.ts [--dry-run] [--api-config=<file>] [--workspace=<id>] [--report=<file>]
 *   npx tsx backend/scripts/migrate-ontology-type-keys.ts --apply --backup=<new-file> [...scope/report flags]
 *   npx tsx backend/scripts/migrate-ontology-type-keys.ts --rollback=<backup-file> [...scope/report flags]
 */
import {existsSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {Neo4jClient} from '../src/ontology-kernel/neo4j/client.ts';
import {applyTypeKeyMigration,inspectTypeKeyMigration,rollbackTypeKeyMigration,type KeyMigrationChange,type KeyMigrationPlan} from '../src/ontology-kernel/neo4j/type-key-migration.ts';

type KernelConfig={origin:string;username:string;password:string;namespace:string};
type RuntimeConfigLike={workspaceId:string;operatorId?:string;ontologyKernel?:KernelConfig};
type Args={mode:'audit'|'apply'|'rollback';apiConfig?:string;workspace?:string;report?:string;backup?:string;rollback?:string};
type PlanReport={namespace:string;plannedChanges:number;issueCount:number;issues:KeyMigrationPlan['issues'];summary:KeyMigrationPlan['summary']};
type Backup={version:1;kind:'ontology-type-key-migration';generatedAt:string;namespace:string;workspaceId:string;changes:KeyMigrationChange[]};
const planReport=(plan:KeyMigrationPlan):PlanReport=>({namespace:plan.namespace,plannedChanges:plan.changes.length,issueCount:plan.issues.length,issues:plan.issues.slice(0,100),summary:plan.summary});

function help(){console.log('用法: npx tsx backend/scripts/migrate-ontology-type-keys.ts [--dry-run|--apply --backup=<file>|--rollback=<file>] [--api-config=<file>] [--workspace=<id>] [--report=<file>]');}
export function parseTypeKeyMigrationArgs(argv:string[]):Args{
  const args:Args={mode:'audit'};let selected=false;
  for(const raw of argv){
    if(raw==='--help'||raw==='-h'){help();process.exit(0);}
    else if(raw==='--dry-run'){if(args.mode!=='audit')throw new Error('一次只能选择一个迁移模式');}
    else if(raw==='--apply'){if(selected)throw new Error('一次只能选择一个迁移模式');args.mode='apply';selected=true;}
    else if(raw.startsWith('--rollback=')){if(selected)throw new Error('一次只能选择一个迁移模式');args.mode='rollback';args.rollback=raw.slice('--rollback='.length);selected=true;}
    else if(raw.startsWith('--api-config='))args.apiConfig=raw.slice('--api-config='.length);
    else if(raw.startsWith('--workspace='))args.workspace=raw.slice('--workspace='.length);
    else if(raw.startsWith('--report='))args.report=raw.slice('--report='.length);
    else if(raw.startsWith('--backup='))args.backup=raw.slice('--backup='.length);
    else throw new Error('未知参数：'+raw);
  }
  if(args.mode==='apply'&&!args.backup)throw new Error('--apply 必须显式指定新的 --backup=<file> 回滚备份；未写入任何数据');
  if(args.mode!=='apply'&&args.backup)throw new Error('--backup 只能与 --apply 一起使用');
  return args;
}
function defaultConfigPaths():string[]{
 return [process.env.METAONTOOS_API_CONFIG??'','D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json',resolve(import.meta.dirname,'../.local/runtime-config.json')].filter(Boolean);
}
function loadConfig(explicit?:string):{path:string;config:RuntimeConfigLike}{
 const candidates=explicit?[explicit]:defaultConfigPaths();
 for(const path of candidates){
  if(!existsSync(path))continue;
  const config=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,'')) as RuntimeConfigLike;
  if(typeof config.workspaceId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(config.workspaceId)||!config.ontologyKernel||typeof config.ontologyKernel.origin!=='string'||typeof config.ontologyKernel.namespace!=='string')throw new Error('运行配置缺少 workspaceId 或 ontologyKernel，无法审计。');
  return {path,config};
 }
 throw new Error('未找到运行配置（可用 --api-config 或 METAONTOOS_API_CONFIG 指定）。');
}
function writeReport(path:string|undefined,report:unknown){if(!path)return;const target=resolve(path);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,JSON.stringify(report,null,2)+'\n');console.log('报告：'+target);}
function printPlan(label:string,plan:KeyMigrationPlan){
 console.log(label+'：计划迁移 '+plan.changes.length+' 个节点；待处理问题 '+plan.issues.length+' 个');
 const s=plan.summary;
 console.log('对象容器 old/new='+s.objects.legacyContainers+'/'+s.objects.containers+'，对象版本 old/new='+s.objects.legacyRevisions+'/'+s.objects.revisions+'；关系容器 old/new='+s.relations.legacyContainers+'/'+s.relations.containers+'，关系版本 old/new='+s.relations.legacyRevisions+'/'+s.relations.revisions);
 for(const issue of plan.issues.slice(0,12))console.log('  ['+issue.code+'] '+issue.target+' — '+issue.detail);
 if(plan.issues.length>12)console.log('  …其余 '+(plan.issues.length-12)+' 条见报告 JSON');
}

async function main():Promise<void>{
 const args=parseTypeKeyMigrationArgs(process.argv.slice(2));
 const {path:configPath,config}=loadConfig(args.apiConfig);
 const workspaceId=args.workspace??config.workspaceId;
 if(workspaceId!==config.workspaceId)throw new Error('--workspace 与运行配置的 workspaceId 不一致；跨工作区迁移不在本工具范围。');
 const kernel=config.ontologyKernel!;const namespace=kernel.namespace;const client=new Neo4jClient(kernel),scope={namespace,workspaceId};
 console.log('运行配置：'+configPath+'（workspace='+workspaceId+'，namespace='+namespace+'，内核 origin 不打印）');
 if(args.mode==='audit'){
  const plan=await client.transaction(tx=>inspectTypeKeyMigration(tx,scope),{readOnly:true});
  printPlan('只读审计',plan);
  const report={kind:'ontology-type-key-migration',generatedAt:new Date().toISOString(),mode:'audit',writesPerformed:0,workspaceId,namespace,...planReport(plan)};
  writeReport(args.report,report);
  if(plan.issues.length){process.exitCode=2;return;}
  console.log(plan.changes.length?'结论：可以执行迁移（尚未写入任何数据）。':'结论：全部节点已是类型化键，无需迁移。');
  return;
 }
 if(args.mode==='apply'){
  const backupPath=resolve(args.backup!);
  if(existsSync(backupPath))throw new Error('回滚备份路径已存在，拒绝覆盖：'+backupPath);
  const startedAt=new Date().toISOString();
  const outcome=await client.transaction(async tx=>{
   const before=await inspectTypeKeyMigration(tx,scope);
   if(before.issues.length)return {kind:'blocked' as const,before};
   if(!before.changes.length)return {kind:'noop' as const,before};
   const backup:Backup={version:1,kind:'ontology-type-key-migration',generatedAt:startedAt,namespace,workspaceId,changes:before.changes};
   mkdirSync(dirname(backupPath),{recursive:true});writeFileSync(backupPath,JSON.stringify(backup,null,2)+'\n',{flag:'wx',encoding:'utf8'});
   const applied=await applyTypeKeyMigration(tx,before);
   const after=await inspectTypeKeyMigration(tx,scope);
   if(after.issues.length||after.changes.length)throw new Error('迁移后复核失败：仍有 '+after.changes.length+' 个待迁移节点、'+after.issues.length+' 个问题，事务已回滚。'+after.issues.slice(0,3).map(issue=>' ['+issue.code+'] '+issue.target+' — '+issue.detail).join(''));
   return {kind:'applied' as const,before,after,applied};
  });
  if(outcome.kind==='blocked'){
   printPlan('迁移前审计',outcome.before);
   const report={kind:'ontology-type-key-migration',generatedAt:startedAt,mode:'apply',result:'blocked',writesPerformed:0,workspaceId,namespace,before:planReport(outcome.before)};
   writeReport(args.report,report);process.exitCode=2;return;
  }
  if(outcome.kind==='noop'){
   printPlan('迁移前审计',outcome.before);
   const report={kind:'ontology-type-key-migration',generatedAt:startedAt,mode:'apply',result:'already-current',writesPerformed:0,workspaceId,namespace,before:planReport(outcome.before)};
   writeReport(args.report,report);console.log('无需迁移，未写入备份或数据。');return;
  }
  const report={kind:'ontology-type-key-migration',generatedAt:startedAt,mode:'apply',result:'migrated',writesPerformed:outcome.applied.updated,workspaceId,namespace,before:planReport(outcome.before),after:planReport(outcome.after),backupPath};
  printPlan('迁移前',outcome.before);printPlan('迁移后复核',outcome.after);
  console.log('已提交：更新 '+outcome.applied.updated+' 个节点；回滚备份：'+backupPath);
  writeReport(args.report,report);return;
 }
 const backupPath=resolve(args.rollback!);
 if(!existsSync(backupPath))throw new Error('回滚备份不存在：'+backupPath);
 const backup=JSON.parse(readFileSync(backupPath,'utf8')) as Backup;
  if(backup.version!==1||backup.kind!=='ontology-type-key-migration'||!Array.isArray(backup.changes)||backup.namespace!==namespace||backup.workspaceId!==workspaceId)throw new Error('回滚备份格式、namespace 或 workspace 不匹配。');
  const rolled=await client.transaction(async tx=>{
   const before=await inspectTypeKeyMigration(tx,scope);
   if(before.issues.length)throw new Error('回滚前审计发现 '+before.issues.length+' 个问题，未改写任何节点。');
   // A failed apply transaction rolls back its data but can leave the wx backup file behind.
   // Recognizing the exact pre-apply legacy plan makes recovery idempotent without masking a
   // partial or foreign rewrite.
   const expected=new Map(backup.changes.map(change=>[change.label+'\u0000'+change.workspaceId+'\u0000'+change.oldKey,change]));
   const alreadyLegacy=before.changes.length===backup.changes.length&&before.changes.every(change=>{
    const saved=expected.get(change.label+'\u0000'+change.workspaceId+'\u0000'+change.oldKey);
    return saved!==undefined&&saved.namespace===namespace&&saved.newKey===change.newKey;
   });
   const updated=alreadyLegacy?0:(await rollbackTypeKeyMigration(tx,namespace,backup.changes)).updated;
   const after=await inspectTypeKeyMigration(tx,scope);
   const summary=after.summary;
   const typedRemainder=(summary.objects.containers-summary.objects.legacyContainers)+(summary.objects.revisions-summary.objects.legacyRevisions)+(summary.relations.containers-summary.relations.legacyContainers)+(summary.relations.revisions-summary.relations.legacyRevisions);
   if(after.issues.length||typedRemainder>0)throw new Error('回滚后复核发现 '+after.issues.length+' 个问题、'+typedRemainder+' 个仍为类型化键的节点；可能已有新版本写入，事务已回滚并保留类型化数据。');
   return {updated,alreadyLegacy,after};
  });
  const report={kind:'ontology-type-key-migration',generatedAt:new Date().toISOString(),mode:'rollback',result:'rolled-back',writesPerformed:rolled.updated,alreadyLegacy:rolled.alreadyLegacy,workspaceId,namespace,backupPath,after:planReport(rolled.after)};
  console.log(rolled.alreadyLegacy?'图已是迁移前的旧键，无需回写；之后可重启旧构建。':'已回滚 '+rolled.updated+' 个节点到迁移前键；之后需重启旧构建。');
 printPlan('回滚后审计',rolled.after);writeReport(args.report,report);
}

if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
 main().catch(error=>{console.error('类型键迁移失败：'+(error instanceof Error?error.message:String(error)));process.exitCode=3;});
}
