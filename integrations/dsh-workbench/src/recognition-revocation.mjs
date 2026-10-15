// Private integration-owned revocation bus; no reach into the native gate's state.
const registries=new WeakMap();
export function onRecognitionRevocation(root,listener){let set=registries.get(root);if(!set)registries.set(root,set=new Set());set.add(listener);return ()=>set.delete(listener);}
export function revokeRecognition(root,cookie){for(const listener of registries.get(root)??[])listener(cookie);}
