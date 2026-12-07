const r=await fetch("http://127.0.0.1:3103/metaontoos-platform/auth/dev-login",{redirect:"manual"});
const cookie=(r.headers.getSetCookie?.()??[]).map(c=>c.split(";")[0]).join("; ");
const url="http://127.0.0.1:3103/metaontoos-platform/data-api/columnar";
const h={Cookie:cookie,"x-metaontoos-account-match":"0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e"};
const seq=[];let fails=0;
for(let i=0;i<40;i++){try{const x=await fetch(url,{headers:h});const t=await x.text();seq.push(x.status);if(x.status!==200)fails++;}catch(e){fails++;seq.push("ERR:"+String(e.cause?.code??e.message));}}
const done=[];for(let k=0;k<8;k++){done.push(Promise.all(Array.from({length:5},async()=>{try{const x=await fetch(url,{headers:h});return x.status;}catch(e){return "ERR:"+String(e.cause?.code??e.message);}})));}
const par=(await Promise.all(done)).flat();
const tally=a=>a.reduce((m,v)=>(m[String(v)]=(m[String(v)]||0)+1,m),{});
console.log(JSON.stringify({sequential:tally(seq),parallel:tally(par),seqFails:fails},null,1));
