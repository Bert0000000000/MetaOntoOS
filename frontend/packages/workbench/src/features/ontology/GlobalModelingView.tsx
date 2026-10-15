import React from 'react';
export type GlobalModelingSubview='actions'|'rules';
export function GlobalModelingView({view,onView,children}:{view:GlobalModelingSubview;onView:(view:GlobalModelingSubview)=>void;children:(view:GlobalModelingSubview)=>React.ReactNode}){
  return <><div role="tablist" aria-label="全局动作与规则" className="moo-object-tabs"><button role="tab" aria-selected={view==='actions'} onClick={()=>onView('actions')}>动作与语义编排</button><button role="tab" aria-selected={view==='rules'} onClick={()=>onView('rules')}>规则与取值</button></div>{children(view)}</>;
}
