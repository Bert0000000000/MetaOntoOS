/** Pool activation objects are stable during a launch; Docker names are reusable. */
export function createActivationInspector(inspect) {
 const inspected=new WeakMap();
 return activation=>{
  let pending=inspected.get(activation);
  if(!pending){pending=Promise.resolve().then(()=>inspect(activation));inspected.set(activation,pending);}
  return pending;
 };
}
