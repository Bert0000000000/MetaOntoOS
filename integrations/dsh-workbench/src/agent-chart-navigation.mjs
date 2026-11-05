import {ontologyObjectFromHash,businessObjectFromHash} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';
/** The frozen legacy archive lives inside the ontology center; its explicit hash must select it. */
export const legacyArchiveHash=hash=>typeof hash==='string'&&/^#ontology-archive(?:[?#]|$)/.test(hash.trim());
/** Restrict chart/data navigation to the existing ontology/data centers and our exact fragments. */
export function observeOntologyObjectNavigation(target,selectPanel){
 const panelFor=hash=>ontologyObjectFromHash(hash)?'metaontoos-center-ONTO':businessObjectFromHash(hash)?'metaontoos-center-DATA':legacyArchiveHash(hash)?'metaontoos-center-ONTO':null;
 const changed=()=>{const panel=panelFor(target.location.hash);if(panel)selectPanel(panel);};
 const clicked=event=>{
  if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const anchor=event.target?.closest?.('a[href]');if(!anchor||anchor.hasAttribute('download'))return;
  let url;try{url=new URL(anchor.getAttribute('href'),target.location.origin);}catch{return;}
  if(!['http:','https:'].includes(url.protocol)||url.origin!==target.location.origin||url.username||url.password||url.pathname!=='/'||url.search||!panelFor(url.hash))return;
  event.preventDefault();event.stopImmediatePropagation();
  if(target.location.hash===url.hash)target.dispatchEvent(new Event('hashchange'));else target.location.hash=url.hash;
 };
 target.addEventListener('hashchange',changed);target.addEventListener('click',clicked,{capture:true});changed();
 return()=>{target.removeEventListener('hashchange',changed);target.removeEventListener('click',clicked,{capture:true});};
}
