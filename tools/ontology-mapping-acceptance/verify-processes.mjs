import {assertRunning} from './runtime.mjs';
for(const name of ['fixture','backend','workbench']){const p=await assertRunning(name);console.log(JSON.stringify({name,pid:p.pid,exactArguments:true,ownedLoopbackListener:true}));}
