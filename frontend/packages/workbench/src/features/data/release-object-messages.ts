export interface ReleaseObjectFailure{text:string;code?:string;status?:number}
/** Business copy for the object-release data plane; the raw code stays in technical details. */
export function releaseObjectFailure(error:unknown):ReleaseObjectFailure{
 const candidate=error as {message?:string;code?:string;status?:number};
 const code=candidate?.code,status=candidate?.status;
 if(code==='RELEASE_NOT_FOUND')return {text:'该对象发布版本不存在或已归档，请选择其他发布版本。',code,status};
 if(code==='RELEASE_VERSION_MISMATCH')return {text:'对象发布数据返回的版本与所选发布版本不一致，请重新读取。',code,status};
 if(code==='BOUND_SOURCE_UNAVAILABLE')return {text:'该发布版本绑定的来源数据暂不可读，请联系管理员核对来源与绑定。',code,status};
 if(code==='OBJECT_NOT_FOUND')return {text:'该对象类型在当前定义中不存在，可能已被删除或版本已切换。',code,status};
 if(status===403||code==='FORBIDDEN')return {text:'当前身份没有读取该对象发布数据的权限。',code,status};
 if(code==='MODEL_NOT_ACTIVE')return {text:'当前工作区还没有生效本体版本，无法读取对象发布数据。',code,status};
 return {text:candidate?.message||'对象发布数据暂不可用，请重新读取。',code,status};
}
