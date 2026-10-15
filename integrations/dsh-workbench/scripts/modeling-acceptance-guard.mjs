/** Local opt-in cannot authorize mutations to the daily workspace. */
export function assertModelingMutationScope({readonly,ci,optIn,workspaceId,port,origin}){
  const testScope=/^test-modeling-ui-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(workspaceId);
  if(readonly||ci===true||optIn===true&&testScope&&port===3114&&origin==='http://127.0.0.1:3113')return;
  throw Error('Mutations require disposable CI or explicitly opted-in UUID test-modeling-ui workspace on owned3113/3114.');
}
