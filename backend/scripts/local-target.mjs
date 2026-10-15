import { execFileSync } from 'node:child_process';
export const runtimeWorkdir = 'D:\\Hermes\\Runtime\\MetaOntoOS\\desktop';
export function verifyTarget() {
  const info=JSON.parse(execFileSync('docker',['inspect','supabase_db_metaontoos'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}))[0];
  const labels=info?.Config?.Labels,ports=info?.NetworkSettings?.Ports?.['5432/tcp'];
  if(labels?.['com.supabase.cli.project']!=='metaontoos'||labels?.['com.docker.compose.project']!=='metaontoos'||labels?.['com.supabase.cli.workdir']!==runtimeWorkdir||ports?.length!==1||ports[0]?.HostIp!=='127.0.0.1'||ports[0]?.HostPort!=='56422'||!info.State.Running) throw new Error('TARGET_REJECTED');
}
export function captureStatus() {
  verifyTarget();
  const args=['status','--workdir',runtimeWorkdir,'--output','json'];
  const raw=process.platform==='win32'
    ? execFileSync(process.env.ComSpec||'cmd.exe',['/d','/s','/c',`supabase status --workdir ${runtimeWorkdir} --output json`],{encoding:'utf8',stdio:['ignore','pipe','pipe']})
    : execFileSync('supabase',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const status=JSON.parse(raw),url=new URL(status.DB_URL);
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.port!=='56422'||url.pathname!=='/postgres') throw new Error('DB_TARGET_REJECTED');
  return status;
}
