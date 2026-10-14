(function(root,factory){
  'use strict';
  const model=typeof module==='object'&&module.exports?require('./ontology-state.js'):root.OntologyState;
  const api=factory(model);
  if(typeof module==='object'&&module.exports)module.exports=api;else root.OntologyEntityList=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(M){
  'use strict';
  const display=value=>value===null||value===undefined?'—':typeof value==='object'?JSON.stringify(value):String(value);
  function query(store,objectId,options={}){
    const summary=M.entitySummary(store,objectId),definition=store.releases.at(-1)?.snapshot.objects.find(object=>object.id===objectId);
    const columns=definition?.properties||[],search=String(options.search||'').trim().toLocaleLowerCase('zh-CN');
    const records=summary.recordIds.slice().sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true})).map(id=>M.queryObject(store,objectId,id));
    const matches=search?records.filter(row=>[row.recordId,...row.values.map(value=>value.adoptedValue)].some(value=>value!==null&&value!==undefined&&display(value).toLocaleLowerCase('zh-CN').includes(search))):records;
    const requested=options.size==='auto'?options.capacity:Number(options.size),size=Math.max(1,Math.min(20,Math.floor(Number(requested)||5)));
    const total=matches.length,pageCount=Math.max(1,Math.ceil(total/size)),page=Math.max(1,Math.min(pageCount,Math.floor(Number(options.page)||1)));
    return {summary,columns,total,page,pageCount,size,start:total?(page-1)*size+1:0,end:Math.min(page*size,total),rows:matches.slice((page-1)*size,page*size)};
  }
  return {query,display};
});
