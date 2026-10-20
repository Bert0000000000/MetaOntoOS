const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function proposalHash(id){if(!uuid.test(id))throw Error('提案标识无效。');return '#application-proposal='+id;}
export function proposalFromHash(hash){const id=typeof hash==='string'&&hash.startsWith('#application-proposal=')?hash.slice(22):'';return uuid.test(id)?id:null;}
/** A link selects a panel only. AppPage must read under the current account. */
export function observeProposalNavigation(target,selectPanel){
 const changed=()=>{if(proposalFromHash(target.location.hash))selectPanel('metaontoos-center-APP');};
 const clicked=event=>{
  if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const anchor=event.target?.closest?.('a[href]');if(!anchor||anchor.hasAttribute('download')||anchor.getAttribute('target')==='_blank')return;
  const href=anchor.getAttribute('href');if(typeof href!=='string'||href.includes('%')||href.includes('\\'))return;
  let url;try{url=new URL(href,target.location.origin);}catch{return;}
  if(!['http:','https:'].includes(url.protocol)||url.origin!==target.location.origin||url.username||url.password||url.pathname!=='/'||url.search||!proposalFromHash(url.hash))return;
  event.preventDefault();event.stopImmediatePropagation();
  if(target.location.hash===url.hash)target.dispatchEvent(new Event('hashchange'));else target.location.hash=url.hash;
 };
 target.addEventListener('hashchange',changed);target.addEventListener('click',clicked,{capture:true});changed();
 return()=>{target.removeEventListener('hashchange',changed);target.removeEventListener('click',clicked,{capture:true});};
}
