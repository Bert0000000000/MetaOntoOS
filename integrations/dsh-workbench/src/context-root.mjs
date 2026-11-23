/**
 * Resolve the application root context.
 *
 * Cordis 4 keeps the root context under the global `cordis.root` symbol; the
 * plain `ctx.root` property that older builds exposed is gone and now throws
 * "cannot get property \"root\" without inject". Test doubles still pass a plain
 * `root` property, so fall back to it when the symbol is absent.
 */
export function contextRoot(ctx){
 const root=ctx?.[Symbol.for('cordis.root')];
 if(root)return root;
 try{return ctx.root??ctx;}catch{return ctx;}
}
