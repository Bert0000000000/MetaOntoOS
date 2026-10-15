import { createApp } from './app.ts';
import { readConfig } from './config.ts';
try {
  const config=await readConfig(),app=await createApp(config);
  await app.listen(config.port,'127.0.0.1');
  console.log(`Local platform API ready at 127.0.0.1:${config.port}; Supabase persistence enabled.`);
  for(const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,()=>{void app.close().then(()=>process.exit(0));});
} catch {console.error('Local ontology API could not start. Inspect private configuration and database readiness.');process.exitCode=1;}
