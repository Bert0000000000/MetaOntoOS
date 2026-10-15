import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {recognitionBrowserFixture} from './recognition-fixture.ts';
import {assertRecognitionAcceptanceScope} from '../../scripts/recognition-acceptance-scope.mjs';

try {
  const config=await readConfig();
  assertRecognitionAcceptanceScope({optIn:process.env.METAONTOOS_ACCEPTANCE_MUTATIONS==='true',workspaceId:config.workspaceId,apiPort:config.port,origin:config.webOrigin});
  if(process.env.METAONTOOS_RECOGNITION_ACCEPTANCE_MODE!=='fixture')throw new Error('Explicit fixture mode required.');
  const app=await createApp(config,{recognitionAnalyzer:recognitionBrowserFixture});
  await app.listen(config.port,'127.0.0.1');
  console.log('Isolated recognition fixture API ready.');
  for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,()=>{void app.close().then(()=>process.exit(0));});
}catch{console.error('Isolated recognition fixture API could not start.');process.exitCode=1;}
