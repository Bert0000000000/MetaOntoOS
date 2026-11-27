const net=require('node:net');
function probe(host){return new Promise(resolve=>{const s=net.connect(3080,host);s.setTimeout(2000);s.on('connect',()=>{s.end();resolve({host,connected:true})});s.on('timeout',()=>{s.destroy();resolve({host,connected:false,error:'timeout'})});s.on('error',e=>resolve({host,connected:false,error:e.code}))})}
(async()=>{console.log(JSON.stringify([await probe('127.0.0.1'),await probe('172.27.0.2')]));})()
