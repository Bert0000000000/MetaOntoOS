/**
 * Read-only verification of a legacy ontology archive against the live database and kernel pointer
 * (Phase 4 §6.2). Never writes to PostgreSQL or Neo4j.
 *
 * Usage: npx tsx backend/scripts/verify-legacy-ontology-archive.ts <manifest-or-archive.json(.gz)> [--api-config=<file>]
 */
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {resolve,dirname,basename} from 'node:path';
import {verifyArchive,type ArchiveManifest,type ArchivePayload,type LiveArchiveView,projectSnapshotDigest,buildArchiveTables,jsonSafe} from '../src/ontology-kernel/legacy-archive.ts';
import {loadRuntimeConfig,readArchiveRows,readKernelActive} from './legacy-archive-read.ts';

function arg(name:string):string|undefined{const index=process.argv.indexOf(name);return index>=0?process.argv[index+1]:undefined;}

async function main():Promise<void>{
 const input=process.argv[2];
 if(!input||input.startsWith('--'))throw Object.assign(new Error('用法：verify-legacy-ontology-archive.ts <manifest-or-archive.json(.gz)> [--api-config=<file>]'),{exitCode:2});
 const inputPath=resolve(input);
 if(!existsSync(inputPath))throw Object.assign(new Error('归档文件不存在：'+inputPath),{exitCode:2});
 const manifestPath=inputPath.endsWith('.manifest.json')?inputPath:inputPath.replace(/\.json\.gz$/,'.manifest.json').replace(/\.json$/,'.manifest.json');
 if(!existsSync(manifestPath))throw Object.assign(new Error('清单文件不存在：'+manifestPath),{exitCode:2});
 const manifest=JSON.parse(readFileSync(manifestPath,'utf8')) as ArchiveManifest;
 const archivePath=inputPath.endsWith('.manifest.json')?resolve(dirname(inputPath),manifest.files[0]?.name??''):inputPath;
 if(!manifest.files[0]||!existsSync(archivePath))throw Object.assign(new Error('清单引用的归档文件不存在：'+archivePath),{exitCode:2});
 const archiveBytes=readFileSync(archivePath);
 const sha256=createHash('sha256').update(archiveBytes).digest('hex');
 if(sha256!==manifest.files[0].sha256||archiveBytes.length!==manifest.files[0].bytes)throw Object.assign(new Error('归档文件 sha256/大小与清单不一致。'),{exitCode:2});
 const payload=JSON.parse(gunzipSync(archiveBytes).toString('utf8')) as ArchivePayload;
 const {path:configPath,config}=loadRuntimeConfig(arg('--api-config'));
 if(payload.workspaceId!==config.workspaceId)throw Object.assign(new Error('归档 workspaceId 与运行配置不一致：'+payload.workspaceId+' != '+config.workspaceId),{exitCode:2});
 console.log('校验归档：'+basename(archivePath)+'（workspace='+payload.workspaceId+'；配置 '+configPath+'）');
 const {rowsByTable,snapshot}=await readArchiveRows(config,payload.workspaceId);
 const liveDigests:Record<string,string>={},liveCounts:Record<string,number>={};
 const liveTables=buildArchiveTables(jsonSafe(rowsByTable));
 for(const table of liveTables){liveCounts[table.name]=table.count;liveDigests[table.name]=table.contentSha256;}
 const projected=projectSnapshotDigest(snapshot,payload.workspaceId);
 const kernel=config.ontologyKernel?await readKernelActive(config.ontologyKernel,payload.workspaceId):{namespace:'',active:null,result:'skipped' as const,detail:'运行配置未连接内核'};
 const live:LiveArchiveView={workspaceId:payload.workspaceId,counts:liveCounts,tableDigests:liveDigests,source:{revision:Number(snapshot.revision),snapshotRevision:Number.isSafeInteger(snapshot.revision)?snapshot.revision:null,snapshotUpdatedAt:typeof snapshot.updatedAt==='string'?snapshot.updatedAt:null,snapshotDigest:projected.digest},kernel};
 const verification=verifyArchive(payload,manifest,live);
 console.log('文件 sha256：'+sha256.slice(0,16)+'…（清单一致）');
 for(const table of payload.tables)console.log('  '+table.name+': 归档='+table.count+' 行 / DB='+liveCounts[table.name]+' 行 digest='+(table.contentSha256===liveDigests[table.name]?'一致':'不一致'));
 console.log('源快照 digest='+payload.source.snapshotDigest.slice(0,16)+'… DB='+projected.digest.slice(0,16)+'…');
 console.log('内核 active 校验：'+kernel.result+' / '+(kernel.active?kernel.active.version+'@'+kernel.active.digest.slice(0,16)+'…':kernel.detail));
 if(verification.warnings.length)console.log('警告：'+verification.warnings.join(', '));
 if(!verification.ok){console.error('校验失败：'+verification.issues.join(', '));process.exitCode=2;return;}
 console.log('校验通过：归档与只读数据库视图、清单 sha256、对象引用及内核 active digest 一致。');
 process.exitCode=0;
}

main().catch(error=>{console.error('归档校验失败：'+(error instanceof Error?error.message:String(error)));process.exitCode=typeof (error as {exitCode?:unknown}).exitCode==='number'?(error as {exitCode:number}).exitCode:3;});
