import {setTimeout as delay} from 'node:timers/promises';

/** Retain the actual child handle before any fallible ownership/readiness inspection. */
export async function withDevelopmentChildren(action) {
  const children=[];
  try { const result=await action(child=>{children.push(child);return child;});for(const child of children)child.unref();return result; }
  catch(error) {
    for(const child of children) if(child.pid&&child.exitCode===null&&child.signalCode===null) child.kill();
    const until=Date.now()+10000;
    while(children.some(child=>child.pid&&child.exitCode===null&&child.signalCode===null)&&Date.now()<until)await delay(100);
    throw error;
  }
}
