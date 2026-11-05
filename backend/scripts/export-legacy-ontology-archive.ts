/**
 * Read-only export of the frozen legacy ontology archive (Phase 4 §6.2).
 *
 * Writes only to `.local/archive/` (gitignored): one gzipped JSON payload plus a sha256 manifest.
 * PostgreSQL runs in a read-only transaction and the Neo4j active-pointer read is rolled back.
 *
 * Usage: npx tsx backend/scripts/export-legacy-ontology-archive.ts [--out=<dir>] [--api-config=<file>] [--no-kernel]
 */
import {createHash} from 'node:crypto';
import {writeFileSync,mkdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {resolve,join} from 'node:path';
import {ARCHIVE_TOOL,buildArchiveManifest,buildArchivePayload,type ArchiveKernelCheck} from '../src/ontology-kernel/legacy-archive.ts';
import {loadRuntimeConfig,readArchiveRows,readKernelActive} from './legacy-archive-read.ts';

function arg(name:string,fallback?:string):string|undefined{const index=process.argv.indexOf(name);return index>=0?process.argv[index+1]??fallback:fallback;}
function has(name:string):boolean{return process.argv.includes(name);}

async function main():Promise<void>{
 const {path:configPath,config}=loadRuntimeConfig(arg('--api-config'));
 const workspaceId=config.workspaceId;
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(workspaceId))throw new Error('运行配置 workspaceId 格式无效。');
 const outDir=resolve(arg('--out')??'.local/archive');
 console.log('读取运行配置：'+configPath+'（workspace='+workspaceId+'；内核 origin 来自配置，不打印）');
 const {rowsByTable,snapshot}=await readArchiveRows(config,workspaceId);
 const kernel:(ArchiveKernelCheck|null)=config.ontologyKernel&&!has('--no-kernel')?await readKernelActive(config.ontologyKernel,workspaceId):null;
 const payload=buildArchivePayload({workspaceId,rowsByTable,kernel});
 const generatedAt=payload.generatedAt.replaceAll(':','-').replaceAll('.','-');
 const base='ontology-archive-'+generatedAt;
 const targetDir=join(outDir,workspaceId.replace(/[^A-Za-z0-9_-]/g,'_'));
 mkdirSync(targetDir,{recursive:true});
 const archiveName=base+'.json.gz';
 const archivePath=join(targetDir,archiveName);
 const archiveBytes=gzipSync(Buffer.from(JSON.stringify(payload),'utf8'),{level:9});
 writeFileSync(archivePath,archiveBytes);
 const sha256=createHash('sha256').update(archiveBytes).digest('hex');
 const manifest=buildArchiveManifest(payload,{name:archiveName,sha256,bytes:archiveBytes.length},kernel);
 const manifestPath=join(targetDir,base+'.manifest.json');
 writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');
 console.log('归档工具：'+ARCHIVE_TOOL);
 console.log('源 revision='+payload.source.revision+' snapshotDigest='+payload.source.snapshotDigest.slice(0,16)+'… snapshotBytes='+payload.source.snapshotBytes);
 for(const table of payload.tables)console.log('  '+table.name+': '+table.count+' 行 sha256='+table.contentSha256.slice(0,16)+'…');
 console.log('对象存储引用：'+payload.objectReferences.length+' 条（附件 original 字节不复制）');
 console.log('内核校验：'+(kernel?kernel.result+' / '+kernel.detail:'skipped（运行配置未连接内核或 --no-kernel）'));
 console.log('归档：'+archivePath+'（'+archiveBytes.length+' B）');
 console.log('清单：'+manifestPath);
 const blocked=payload.checks.some(check=>check.level==='block')||kernel?.result==='blocked';
 process.exitCode=blocked?2:0;
}

main().catch(error=>{console.error('归档导出失败：'+(error instanceof Error?error.message:String(error)));process.exitCode=3;});
