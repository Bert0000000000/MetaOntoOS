import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, readFile, readdir, copyFile, writeFile, stat } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve, relative, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { verifyActiveSnapshot } from '../../integrations/dsh-workbench/src/snapshot.mjs';
import { dshRuntimePatch } from '../../integrations/dsh-workbench/src/dsh-runtime-patch.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const suite = process.argv[2];
const suites = {
  'prototype-ontology': [
    'docs/prototypes/tests/browser-check.cjs',
    'docs/prototypes/tests/ontology-workbench-browser.cjs',
    'docs/prototypes/tests/ontology-object-creation-browser.cjs',
    'docs/prototypes/tests/ontology-entity-list-browser.cjs',
    'docs/prototypes/tests/ontology-context-browser.cjs',
  ],
  'prototype-application': [
    'docs/prototypes/tests/application-browser.cjs',
    'docs/prototypes/tests/application-api-browser.cjs',
    'docs/prototypes/tests/application-storage-browser.cjs',
    'docs/prototypes/tests/application-ownership-browser.cjs',
    'docs/prototypes/tests/application-ownership-edge-browser.cjs',
  ],
  'prototype-data-shared': [
    'docs/prototypes/tests/data-workbench-browser.cjs',
    'docs/prototypes/tests/shared-browser.cjs',
    'docs/prototypes/tests/dsh-embed-browser.cjs',
  ],
  'prototype-ai': [
    'docs/prototypes/tests/ai-browser.cjs',
    'docs/prototypes/tests/ai-corrupt-storage-browser.cjs',
  ],
  platform: [
    'frontend/tests/account-auth.browser.mjs',
    'frontend/tests/bootstrap-continuation.browser.mjs',
    'frontend/tests/entry-routing.browser.mjs',
    'frontend/tests/website-browser.mjs',
    'integrations/dsh-workbench/scripts/test-platform-browser.mjs',
    'integrations/dsh-workbench/scripts/test-ontology-persistence-browser.mjs',
    'frontend/packages/workbench/tests/ontology-modal-keyboard.browser.mjs',
    'frontend/packages/workbench/tests/dsh-runtime-browser.mjs',
    'integrations/dsh-workbench/scripts/test-floating-input-browser.mjs',
    'integrations/dsh-workbench/scripts/test-orbit-home-browser.mjs',
    'integrations/dsh-workbench/scripts/test-orbit-state-browser.mjs',
    'integrations/dsh-workbench/scripts/test-orbit-effects-browser.mjs',
    'integrations/dsh-workbench/scripts/test-orbit-globe-browser.mjs',
    'integrations/dsh-workbench/scripts/test-orbit-layout-browser.mjs',
    'integrations/dsh-workbench/scripts/test-orbit-performance-browser.mjs',
    'frontend/tests/motion-browser.mjs',
    'frontend/tests/motion-preference-browser.mjs',
    'frontend/tests/login-background-browser.mjs',
    'integrations/dsh-workbench/scripts/test-ontology-modeling-browser.mjs',
    'integrations/dsh-workbench/scripts/test-shared-service-browser.mjs',
  ],
};
if (!Object.hasOwn(suites, suite)) throw new Error(`Unknown browser suite: ${suite}`);

const started = Date.now();
const output = resolve(root, '.github/ci/results', suite);
const env = {
  ...process.env,
  METAONTOOS_PLAYWRIGHT_PACKAGE: resolve(root, '.github/ci/package.json'),
  METAONTOOS_WEBSITE_ORIGIN: 'http://127.0.0.1:3101',
  METAONTOOS_DSH_PORT: '3101',
};
// Local filters must not turn a complete CI suite into a partial pass.
for (const key of Object.keys(env)) if (key.endsWith('_FILTER')) delete env[key];
for (const key of ['METAONTOOS_SUPABASE_URL', 'METAONTOOS_SUPABASE_PUBLISHABLE_KEY']) delete env[key];
await mkdir(resolve(root, '.local'), { recursive: true });
const modelingSources = resolve(root, '.local/ci-modeling-sources.json');
await writeFile(modelingSources, JSON.stringify([{id:'ci-source',name:'CI 来源',status:'available',entities:[{id:'rows',fields:['id','name'],keyField:'id',records:[{id:'1',name:'样例'}]}]}]));
env.METAONTOOS_MODELING_SOURCE_FILE = modelingSources;
const services = [];
let ontologyService;
const ontologyArgs = [resolve(root, 'backend/node_modules/tsx/dist/cli.mjs'), resolve(root, 'backend/src/main.ts')];
const results = [];
let serviceLog = '';
const redact = text => text.replace(/([?&](?:token|secret|key|password|auth)[^=\s]*=)[^&\s"'<>]+/gi, '$1[REDACTED]');

function start(args, cwd = root, service = false, extraEnv = {}) {
  const child = spawn(process.execPath, args, { cwd, env: { ...env, ...extraEnv }, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let buffered = '';
  const log = data => {
    buffered += data.toString();
    const lines = buffered.split('\n');
    buffered = lines.pop();
    for (const line of lines) {
      const safe = redact(line) + '\n';
      if (service) serviceLog += safe;
      else process.stdout.write(safe);
    }
  };
  child.stdout.on('data', log);
  child.stderr.on('data', log);
  child.on('error', error => { child.startError = error; });
  child.on('close', () => { if (buffered) log('\n'); });
  return child;
}

async function stop(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    await new Promise(done => {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
      killer.on('error', done);
      killer.on('close', done);
    });
  } else {
    try { process.kill(-child.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    const exited = () => child.exitCode !== null || child.signalCode !== null;
    for (let attempt = 0; attempt < 50 && !exited(); attempt++) await delay(100);
    if (!exited()) {
      try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
      for (let attempt = 0; attempt < 10 && !exited(); attempt++) await delay(100);
    }
    if (!exited()) throw new Error('Owned CI process did not stop; refuse to start a conflicting replacement.');
  }
}

async function assertFree(port) {
  await new Promise((done, reject) => {
    const probe = createServer();
    probe.on('error', () => reject(new Error(`Port ${port} is occupied; keep the existing service and use a disposable CI checkout.`)));
    probe.listen(port, '127.0.0.1', () => probe.close(done));
  });
}

async function waitForServices() {
  for (let attempt = 0; attempt < 180; attempt++) {
    for (const child of services) {
      if (child.startError || child.exitCode !== null || child.signalCode !== null) throw new Error('A CI service exited before readiness.');
    }
    try {
      const receiptPath = resolve(root, 'integrations/dsh-workbench/.local/platform/runtime.json');
      const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
      const responses = await Promise.all([
        fetch('http://127.0.0.1:3101/website/', { signal: AbortSignal.timeout(1000) }),
        fetch('http://127.0.0.1:5174/website/', { signal: AbortSignal.timeout(1000) }),
        fetch('http://127.0.0.1:3104/health', { signal: AbortSignal.timeout(1000) }),
      ]);
      if ((await stat(receiptPath)).mtimeMs >= started && receipt.origin === env.METAONTOOS_WEBSITE_ORIGIN && responses.every(response => response.ok)) return;
    } catch { /* Retry only while our own processes are alive. */ }
    await delay(500);
  }
  throw new Error('CI services did not become ready within 90 seconds.');
}

async function collect(folder) {
  const entries = await readdir(folder, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const entry of entries) {
    const source = resolve(folder, entry.name);
    if (entry.isDirectory()) { await collect(source); continue; }
    if (!entry.isFile() || !['.json', '.png'].includes(extname(source))) continue;
    if ((await stat(source)).mtimeMs < started) continue;
    const target = resolve(output, relative(root, source));
    await mkdir(resolve(target, '..'), { recursive: true });
    if (extname(source) === '.json') await writeFile(target, redact(await readFile(source, 'utf8')));
    else await copyFile(source, target);
  }
}

try {
  await mkdir(output, { recursive: true });
  if (suite === 'platform') {
    await assertFree(3101);
    await assertFree(5174);
    await assertFree(3104);
    ontologyService = start(ontologyArgs, resolve(root, 'backend'), true, { METAONTOOS_PREVIEW_BOOTSTRAP: 'true' });
    services.push(ontologyService);
    const integration = resolve(root, 'integrations/dsh-workbench');
    const home = resolve(integration, '.local/platform/home');
    const runtimeRequire=createRequire(resolve(integration,'.local/package.json'));
    const {initProfile}=await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/dsh-app-boot')).href);
    initProfile(resolve(home,'profiles/web'),['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','@deepseek-ai/dsh-experimental-agent-team-profile']);
    const documents = resolve(home, 'documents');
    const snapshot = await verifyActiveSnapshot({ localRoot: resolve(integration, '.local') });
    await mkdir(documents, { recursive: true });
    const patch = resolve(integration, '.local/platform/ci.patch.yml');
    const host = pathToFileURL(resolve(integration, '.local/platform/plugin/host.mjs')).href;
    await writeFile(patch, `${dshRuntimePatch()}- id: web-runtime\n  config:\n    openBrowser: false\n    printUrl: false\n    surfaceContext: false\n- id: workspace-controller\n  config:\n    documentsDirectory: ${JSON.stringify(documents)}\n- insert:\n    - id: metaontoos-workbench\n      name: ${JSON.stringify(host)}\n`);
    services.push(start([resolve(integration, '.local/node_modules/@deepseek-ai/dsh/lib/bin.js'), '--profile', 'web', '--patch', patch, '--host', '127.0.0.1', '--port', '3101', '--no-open'], root, true, { DSH_HOME: home, METAONTOOS_PLATFORM_INSTANCE: 'true', METAONTOOS_PROTOTYPE_DIGEST: snapshot.digest }));
    services.push(start([resolve(root, 'frontend/node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5174', '--strictPort'], resolve(root, 'frontend/apps/website'), true));
    await waitForServices();
    console.log('Isolated official dsh and Vite services are ready.');
  }
  for (const script of suites[suite]) {
    console.log(`Running ${script}`);
    const child = start([resolve(root, script)]);
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; void stop(child); }, 240_000);
    const code = await new Promise(done => { child.on('error', () => done(1)); child.on('close', code => done(code)); });
    clearTimeout(timeout);
    results.push({ script, code, timedOut });
    if (code !== 0 || timedOut) process.exitCode = 1;
    if ((script.endsWith('test-ontology-persistence-browser.mjs') || script.endsWith('test-ontology-modeling-browser.mjs')) && code === 0 && !timedOut) {
      if(script.endsWith('test-ontology-persistence-browser.mjs')){
      const focused = start([resolve(root, script), '--final-fix-readback']);
      let focusedTimedOut = false;
      const focusedTimeout = setTimeout(() => { focusedTimedOut = true; void stop(focused); }, 240_000);
      const focusedCode = await new Promise(done => { focused.on('error', () => done(1)); focused.on('close', done); });
      clearTimeout(focusedTimeout);
      results.push({ script: script + ' --final-fix-readback', code: focusedCode, timedOut: focusedTimedOut });
      if (focusedCode !== 0 || focusedTimedOut) process.exitCode = 1;
      }
      const beforePid = ontologyService.pid;
      await stop(ontologyService);
      ontologyService = start(ontologyArgs, resolve(root, 'backend'), true);
      services.push(ontologyService);
      await waitForServicesAfterOntologyRestart();
      const proofFolder=script.endsWith('test-ontology-modeling-browser.mjs')?'ontology-modeling':'ontology-persistence';
      await writeFile(resolve(root, 'integrations/dsh-workbench/verification', proofFolder, 'restart-proof.json'), JSON.stringify({ beforePid, afterPid: ontologyService.pid, scope: 'disposable CI ontology API restart after '+proofFolder, at: new Date().toISOString() }, null, 2));
      const resumed = start([resolve(root, script), '--restart-readback']);
      let resumedTimedOut = false;
      const resumedTimeout = setTimeout(() => { resumedTimedOut = true; void stop(resumed); }, 240_000);
      const resumedCode = await new Promise(done => { resumed.on('error', () => done(1)); resumed.on('close', done); });
      clearTimeout(resumedTimeout);
      results.push({ script: script + ' --restart-readback', code: resumedCode, timedOut: resumedTimedOut });
      if (resumedCode !== 0 || resumedTimedOut) process.exitCode = 1;
    }
    if(script.endsWith('test-shared-service-browser.mjs')&&code===0&&!timedOut){
      const beforePid=ontologyService.pid;
      await stop(ontologyService);ontologyService=start(ontologyArgs,resolve(root,'backend'),true);services.push(ontologyService);await waitForServicesAfterOntologyRestart();
      await writeFile(resolve(root,'integrations/dsh-workbench/verification/shared-service/restart-proof.json'),JSON.stringify({beforePid,afterPid:ontologyService.pid,at:new Date().toISOString(),scope:'disposable CI API restart'},null,2));
      const resumed=start([resolve(root,script),'--restart-readback']);
      const resumedTimeout=setTimeout(()=>void stop(resumed),120_000);const resumedCode=await new Promise(done=>{resumed.on('error',()=>done(1));resumed.on('close',done);});clearTimeout(resumedTimeout);
      results.push({script:script+' --restart-readback',code:resumedCode});if(resumedCode!==0)process.exitCode=1;
      await stop(ontologyService);
      const privateFile=resolve(root,'backend/.local/runtime-config.json'),privateConfig=JSON.parse(await readFile(privateFile,'utf8'));
      await writeFile(privateFile,JSON.stringify({...privateConfig,sharedReadOnly:true}),{mode:0o600});
      try{
        ontologyService=start(ontologyArgs,resolve(root,'backend'),true);services.push(ontologyService);await waitForServicesAfterOntologyRestart();
        const readonly=start([resolve(root,script),'--read-only']);const readonlyTimeout=setTimeout(()=>void stop(readonly),120_000);const readonlyCode=await new Promise(done=>{readonly.on('error',()=>done(1));readonly.on('close',done);});clearTimeout(readonlyTimeout);
        results.push({script:script+' --read-only',code:readonlyCode});if(readonlyCode!==0)process.exitCode=1;
      }finally{await writeFile(privateFile,JSON.stringify(privateConfig),{mode:0o600});}
    }
  }
} catch (error) {
  process.exitCode = 1;
  results.push({ error: redact(error.message) });
  console.error(redact(error.message));
} finally {
  await Promise.all(services.map(stop));
  for (const folder of ['frontend/verification', 'integrations/dsh-workbench/verification', 'docs/prototypes/verification', '.local/bootstrap-continuation', '.local/entry-routing/verification']) await collect(resolve(root, folder));
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, 'summary.json'), JSON.stringify({ suite, startedAt: new Date(started).toISOString(), ok: process.exitCode !== 1, results }, null, 2) + '\n');
  if (serviceLog) await writeFile(resolve(output, 'services.log'), serviceLog);
}

async function waitForServicesAfterOntologyRestart() {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (ontologyService.exitCode !== null || ontologyService.signalCode !== null || ontologyService.startError) throw new Error('Owned CI ontology service failed to restart.');
    try { if ((await fetch('http://127.0.0.1:3104/health', { signal: AbortSignal.timeout(1000) })).ok) return; } catch { /* Wait only for the owned restart. */ }
    await delay(500);
  }
  throw new Error('Owned CI ontology service did not become ready after restart.');
}
