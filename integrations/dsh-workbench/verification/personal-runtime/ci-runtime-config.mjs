/** Disposable CI graph-target contract for the personal native employee acceptance. */
export function explicitCiOntologyKernel({origin,password,username='neo4j'}={}) {
  if(typeof origin!=='string'||!origin||typeof password!=='string'||password.length<8||typeof username!=='string'||!username){
    throw new Error('Explicit disposable CI Neo4j fixture configuration is required.');
  }
  let url;
  try{url=new URL(origin);}catch{throw new Error('CI Neo4j fixture origin is invalid.');}
  if(url.origin!==origin||url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||url.port!=='56643'||url.username||url.password||url.pathname!=='/'||url.search||url.hash){
    throw new Error('CI Neo4j fixture must use the isolated loopback HTTP test endpoint.');
  }
  return {provider:'neo4j',origin,username,password,namespace:'metaontoos_ci_personal'};
}
