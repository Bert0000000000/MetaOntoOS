const show=async(label,url,init={})=>{const r=await fetch(url,{redirect:"manual",...init});const t=await r.text();console.log(label,r.status,JSON.stringify(Object.fromEntries([...r.headers].filter(([k])=>!["date","connection","keep-alive"].includes(k)))),t.slice(0,300));return r;};
await show("config", "http://127.0.0.1:3103/metaontoos-platform/auth/config");
await show("session-noCookie", "http://127.0.0.1:3103/metaontoos-platform/auth/session");
await show("devlogin-1", "http://127.0.0.1:3103/metaontoos-platform/auth/dev-login");
await show("devlogin-2", "http://127.0.0.1:3103/metaontoos-platform/auth/dev-login");
