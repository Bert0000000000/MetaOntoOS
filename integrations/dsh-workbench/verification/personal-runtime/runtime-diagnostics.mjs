/** Observes original lifecycle calls; never gates/drains/reorders production work. */
export function createRuntimeGeneration(report,currentCheck) {
 const rows=report.runtimeGenerations??=[],record={id:rows.length+1,startedAt:Date.now(),readyAt:null,closingAt:null,closedAt:null,poolClosingAt:null,poolClosedAt:null,milestones:[]};
 rows.push(record);report.runtimeGenerations=rows;
 const mark=phase=>record.milestones.push({phase,at:Date.now(),check:currentCheck()});mark('runtime-start');
 return {record,pool(pool){return {...pool,async close(){record.poolClosingAt=Date.now();mark('pool-close-start');try{return await pool.close();}finally{record.poolClosedAt=Date.now();mark('pool-close-end');}}};},runtime(runtime){record.readyAt=Date.now();mark('runtime-ready');return {...runtime,async close(){record.closingAt??=Date.now();mark('runtime-close-start');try{return await runtime.close();}finally{record.closedAt=Date.now();mark('runtime-close-end');}}};}};
}
export function unexpectedPoolFailures(generations=[],events=[]) {
 return events.filter(event=>{
  if(!event.failure)return false;
  const generation=generations.find(value=>value.id===event.generation);
  return !(event.failure.code==='PERSONAL_RUNTIME_POOL_CLOSED'&&Number.isFinite(generation?.closingAt)&&Number.isFinite(generation?.poolClosingAt)&&generation.closingAt<=generation.poolClosingAt&&event.endedAt>=generation.poolClosingAt);
 });
}
