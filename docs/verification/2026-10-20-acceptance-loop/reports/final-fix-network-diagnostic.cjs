const original=globalThis.fetch;
globalThis.fetch=async function(input,options){
 const path=typeof input==='string'?new URL(input,'http://relative.invalid').pathname:input instanceof URL?input.pathname:new URL(input.url).pathname;
 const observe=path.endsWith('/objects/query');const started=Date.now();
 try{const response=await original.call(this,input,options);if(observe)console.error(JSON.stringify({diagnostic:'query-fetch',pid:process.pid,path,status:response.status,ms:Date.now()-started}));return response;}
 catch(error){if(observe)console.error(JSON.stringify({diagnostic:'query-fetch',pid:process.pid,path,name:error.name,code:error.code,causeCode:error.cause?.code,ms:Date.now()-started}));throw error;}
};
process.on('exit',code=>console.error(JSON.stringify({diagnostic:'process-exit',pid:process.pid,code})));
