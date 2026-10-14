(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.OntologyObjectDrafts=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const clone=value=>JSON.parse(JSON.stringify(value));
  const text=value=>String(value??'').trim();
  const now=()=>new Date().toISOString();
  const uid=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,11);
  const ok=extra=>({ok:true,errors:[],...extra});
  const fail=(...errors)=>({ok:false,errors:errors.flat()});
  const steps=['基本信息','层级与身份','生命周期与语义','核对完成'];
  const editable=role=>role==='editor'||role==='no-publish';
  const get=(box,id)=>box.drafts.find(draft=>draft.id===id);
  function createBox(){return {schemaVersion:1,drafts:[]};}
  function makeDraft(preset={}){
    const suffix=uid();
    return {id:'object-draft-'+suffix,revision:0,status:'draft',step:1,maxStep:1,createdAt:now(),updatedAt:now(),completionRequested:false,data:{id:'object-create-'+suffix,name:'',key:'',description:'',parentId:text(preset.parentId),identifier:'统一对象标识',lifecycle:['有效','停用'],semanticRefs:[],properties:[]}};
  }
  function normalize(data,id){
    return {id,name:String(data.name??''),key:String(data.key??''),description:String(data.description??''),parentId:text(data.parentId),identifier:String(data.identifier??''),lifecycle:Array.isArray(data.lifecycle)?data.lifecycle.map(text).filter(Boolean):[],semanticRefs:Array.isArray(data.semanticRefs)?data.semanticRefs.map(ref=>({semanticId:text(ref.semanticId),version:text(ref.version)})):[],properties:[]};
  }
  function current(box,id,revision,role){
    if(!editable(role))return fail('当前模拟身份只允许查看草稿。');
    const draft=get(box,id);
    if(!draft)return fail('创建草稿不存在。');
    if(draft.status!=='draft')return fail('该条目已离开创建草稿箱。');
    if(draft.revision!==revision)return fail('此草稿已被另一页面修改，当前输入仍保留。可以另存为新草稿。');
    return ok({draft});
  }
  function save(box,record,revision=0,role='editor'){
    if(!editable(role))return fail('当前模拟身份只允许查看草稿。');
    const existing=get(box,record.id);
    if(existing){const state=current(box,record.id,revision,role);if(!state.ok)return state;}
    else if(revision!==0)return fail('创建草稿已被移除，请另存为新草稿。');
    const base=existing||{...clone(record),status:'draft',step:1,maxStep:1,completionRequested:false};
    const saved={...base,data:normalize(record.data,base.data.id),revision:(existing?.revision||0)+1,updatedAt:now()};
    if(existing)box.drafts[box.drafts.indexOf(existing)]=saved;else box.drafts.push(saved);
    return ok({draft:clone(saved)});
  }
  function issues(draft,model,through=3){
    const errors=[],data=draft.data,objects=model?.working?.objects||[];
    if(through>=1){
      if(!text(data.name))errors.push('第一步：请填写对象名称。');
      if(!text(data.key))errors.push('第一步：请填写对象标识。');
      if(objects.some(object=>object.id!==data.id&&text(object.key)===text(data.key)))errors.push('第一步：对象标识已存在，请更换标识。');
    }
    if(through>=2){
      if(!text(data.identifier))errors.push('第二步：请填写对象身份说明。');
      if(data.parentId===data.id)errors.push('第二步：对象不能把自己设为上级。');
      else if(data.parentId&&!objects.some(object=>object.id===data.parentId))errors.push('第二步：上级对象已不可用，请重新选择。');
    }
    if(through>=3){
      if(new Set(data.lifecycle).size!==data.lifecycle.length)errors.push('第三步：生命周期状态不能重复。');
      for(const ref of data.semanticRefs)if(!model?.semantics?.items?.some(item=>item.id===ref.semanticId&&item.versions.some(version=>version.version===ref.version)))errors.push('第三步：关联语义的固定发布版本不可用，请重新选择。');
    }
    return errors;
  }
  function go(box,id,step,revision,model,role='editor'){
    const state=current(box,id,revision,role);if(!state.ok)return state;
    const draft=state.draft;
    if(!Number.isInteger(step)||step<1||step>4||step>draft.maxStep+1)return fail('请按顺序完成前一步。');
    if(step>draft.step){const errors=issues(draft,model,step-1);if(errors.length)return fail(errors);}
    draft.step=step;draft.maxStep=Math.max(draft.maxStep,step);draft.revision++;draft.updatedAt=now();
    return ok({draft:clone(draft)});
  }
  function requestCompletion(box,id,revision,model,role='editor'){
    const state=current(box,id,revision,role);if(!state.ok)return state;
    const draft=state.draft;
    if(draft.step!==4||draft.maxStep!==4)return fail('请先完成前三步并进入第四步核对。');
    const errors=issues(draft,model);if(errors.length)return fail(errors);
    draft.completionRequested=true;draft.revision++;draft.updatedAt=now();
    const data=normalize(draft.data,draft.data.id);data.name=text(data.name);data.key=text(data.key);data.identifier=text(data.identifier);
    return ok({draft:clone(draft),data});
  }
  function complete(box,id,objectId){
    const draft=get(box,id);
    if(!draft?.completionRequested||draft.data.id!==objectId)return fail('尚未完成对象创建，继续保留草稿。');
    draft.status='completed';draft.objectId=objectId;draft.revision++;draft.updatedAt=now();return ok({draft:clone(draft)});
  }
  function moveToRemoved(box,id,revision,role='editor'){
    const state=current(box,id,revision,role);if(!state.ok)return state;
    state.draft.status='removed';state.draft.revision++;state.draft.updatedAt=now();return ok({draft:clone(state.draft)});
  }
  function restore(box,id,role='editor'){
    if(!editable(role))return fail('当前模拟身份只允许查看草稿。');
    const draft=get(box,id);if(draft?.status!=='removed')return fail('没有可恢复的草稿。');
    draft.status='draft';draft.completionRequested=false;draft.revision++;draft.updatedAt=now();return ok({draft:clone(draft)});
  }
  return {clone,steps,createBox,makeDraft,get,save,go,issues,requestCompletion,complete,moveToRemoved,restore};
});
