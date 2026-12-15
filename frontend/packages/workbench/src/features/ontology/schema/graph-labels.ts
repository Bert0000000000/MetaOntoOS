/** Fit a business object name into the compact graph card without clipping ordinary ten-character names. */
export function schemaNodeTitle(name:string,maxLength=13):string{
 const characters=[...name];
 return characters.length>maxLength?`${characters.slice(0,Math.max(1,maxLength-1)).join('')}…`:name;
}

/** Make the graph header distinguish filtered object types from relation instances. */
export function schemaGraphCountLabel(shown:number,total:number,relations:number):string{
 return `显示 ${shown} / 共 ${total} 个对象类型 · ${relations} 条关系`;
}
