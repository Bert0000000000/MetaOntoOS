import {ontologyObjectFromHash} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';
/** Restrict chart navigation to the existing ontology panel and our exact object fragment. */
export function observeOntologyObjectNavigation(target,selectPanel){
 const changed=()=>{if(ontologyObjectFromHash(target.location.hash))selectPanel('metaontoos-center-ONTO');};
 const clicked=event=>{
  if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const anchor=event.target?.closest?.('a[href]');if(!anchor||anchor.hasAttribute('download'))return;
  let url;try{url=new URL(anchor.getAttribute('href'),target.location.origin);}catch{return;}
  if(!['http:','https:'].includes(url.protocol)||url.origin!==target.location.origin||url.username||url.password||url.pathname!=='/'||url.search||!ontologyObjectFromHash(url.hash))return;
  event.preventDefault();event.stopImmediatePropagation();
  if(target.location.hash===url.hash)target.dispatchEvent(new Event('hashchange'));else target.location.hash=url.hash;
 };
 target.addEventListener('hashchange',changed);target.addEventListener('click',clicked,{capture:true});changed();
 return()=>{target.removeEventListener('hashchange',changed);target.removeEventListener('click',clicked,{capture:true});};
}
