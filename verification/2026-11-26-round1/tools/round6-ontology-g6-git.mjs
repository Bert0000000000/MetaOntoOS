// Round 6 G6 — git hygiene evidence: branch, porcelain status, recent commit subjects
// (Conventional Commits), the two pre-existing untracked scripts, and a scan of the captured
// runtime responses/evidence for secrets. Read-only: no git write commands are executed.
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import {ensureOut,outDir,readBackendConfig,readAccount,writeJson} from './round6-ontology-lib.mjs';

const repo=resolve(outDir,'..','..','..','..','..');
const started=new Date().toISOString();
function git(args,encoding='utf8'){return execFileSync('git',args,{cwd:repo,encoding,windowsHide:true}).trim();}
function safeGit(args){try{return {ok:true,value:git(args)}}catch(error){return {ok:false,error:String(error&&error.message||error)}}}
function walk(dir){const out=[];for(const name of readdirSync(dir)){const path=resolve(dir,name);const stat=statSync(path);if(stat.isDirectory())out.push(...walk(path));else out.push(path);}return out;}
const CONVENTIONAL=/^(feat|fix|docs|test|chore|refactor|perf|build|ci|style|revert)(\([^)]+\))?!?: .+/;

async function main(){
  await ensureOut();
  const evidence={started,repo};
  const porcelain=safeGit(['status','--porcelain']);
  evidence.git={branch:safeGit(['rev-parse','--abbrev-ref','HEAD']).value,head:safeGit(['rev-parse','HEAD']).value,porcelain:porcelain.value||'',porcelainLines:(porcelain.value||'').split('\n').filter(Boolean)};
  evidence.git.lastCommits=safeGit(['log','-12','--format=%h%x09%ad%x09%s','--date=iso-strict']).value?.split('\n')||[];
  evidence.git.commitSubjects=evidence.git.lastCommits.map(line=>{const [hash,date,subject]=line.split('\t');return {hash,date,subject,conventional:CONVENTIONAL.test(subject||'')};});
  evidence.git.instance=JSON.parse(readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/instance.json','utf8'));

  // The two untracked scripts that pre-date round 6 and must not be deleted.
  const expected=['backend/scripts/rehearse-g5-models.ts','scripts/verify-phase5-local.ps1'];
  evidence.preexistingUntracked=expected.map(path=>({path,presentInPorcelain:evidence.git.porcelainLines.some(line=>line.trim()===('?? '+path))}));

  // Tracked modifications would indicate product-code edits by this round (we must have none).
  evidence.trackedChanges=evidence.git.porcelainLines.filter(line=>!line.startsWith('??'));
  evidence.untrackedPaths=evidence.git.porcelainLines.filter(line=>line.startsWith('??')).map(line=>line.slice(3).trim());

  // Scan captured runtime evidence (API responses, logs) for secrets.
  const config=await readBackendConfig();
  const account=await readAccount();
  const secrets=[{name:'backend apiToken',value:config.apiToken},{name:'account password',value:account.password}].filter(x=>x.value);
  const files=walk(outDir).filter(path=>/\.(json|txt|log|md)$/i.test(path));
  const patterns=[
    {name:'apiToken literal',test:text=>secrets.some(s=>s.value&&text.includes(s.value))},
    {name:'account password literal',test:text=>Boolean(account.password)&&text.includes(account.password)},
    {name:'session cookie value',test:text=>/metaontoos_session=[A-Za-z0-9._-]{8,}/.test(text)},
    {name:'Bearer token',test:text=>/Bearer\s+[A-Za-z0-9._-]{24,}/.test(text)},
    {name:'authorization header field',test:text=>/"authorization"\s*:\s*"(?!<redacted>)[^"]+"/i.test(text)},
    {name:'password field',test:text=>/"(password|passwd|secret)"\s*:\s*"(?!<redacted>)[^"]{4,}"/i.test(text)},
  ];
  const secretHits=[];
  for(const file of files){
    const text=readFileSync(file,'utf8');
    for(const pattern of patterns)if(pattern.test(text))secretHits.push({file:file.replace(repo+'\\',''),pattern:pattern.name});
  }
  evidence.secretScan={filesScanned:files.length,patterns:patterns.map(p=>p.name),hits:secretHits};

  // Untracked paths that look like secret material in the working tree.
  evidence.secretLooksInStatus=evidence.untrackedPaths.filter(path=>/(^|\/)(\.env|\.env\..*|.*\.pem|.*\.key|id_rsa|credentials[^/]*)$/i.test(path));

  const criteria={
    branchMatches:'audit/round1-2026-11-26'===evidence.git.branch,
    porcelainCaptured:Boolean(porcelain.ok),
    noTrackedModifications:evidence.trackedChanges.length===0,
    noDeletions:!evidence.git.porcelainLines.some(line=>/^(\s?D|D\s)/.test(line)),
    preexistingScriptsPresent:evidence.preexistingUntracked.every(x=>x.presentInPorcelain),
    conventionalCommits:evidence.git.commitSubjects.every(c=>c.conventional),
    noSecretsInEvidence:secretHits.length===0,
    noSecretLikeUntrackedFiles:evidence.secretLooksInStatus.length===0,
    headMatchesRunningInstance:evidence.git.head===evidence.git.instance.revision,
    workingTreeOnlyRound6Files:evidence.untrackedPaths.every(path=>path.startsWith('verification/2026-11-26-round1/')||expected.includes(path)),
  };
  evidence.criteria=criteria;
  evidence.note='按任务要求本轮未提交 git，因此“只提交本轮文件”无法用提交内容验证；此处验证工作树仅含本轮 verification 产物与两个既有未跟踪脚本。实例运行版本与分支 HEAD 是否一致单独记录（不改动实例）。';
  evidence.pass=['branchMatches','porcelainCaptured','noTrackedModifications','noDeletions','preexistingScriptsPresent','conventionalCommits','noSecretsInEvidence','noSecretLikeUntrackedFiles','workingTreeOnlyRound6Files'].every(key=>criteria[key]);
  evidence.partial=evidence.pass&&!criteria.headMatchesRunningInstance;
  evidence.finished=new Date().toISOString();
  console.log(JSON.stringify({pass:evidence.pass,partial:evidence.partial,criteria,branch:evidence.git.branch,head:evidence.git.head,instanceRevision:evidence.git.instance.revision,porcelain:evidence.git.porcelainLines,commits:evidence.git.commitSubjects.slice(0,5),secretHits,untrackedPaths:evidence.untrackedPaths},null,2));
  await writeJson('g6-git-hygiene.json',evidence);
  process.exitCode=evidence.pass?0:(evidence.partial?3:2);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
