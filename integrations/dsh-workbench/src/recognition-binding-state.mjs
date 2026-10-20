// Only public codes may cross this boundary. Never forward upstream messages,
// cookies or arbitrary diagnostic strings to the workbench.
const codes=new Set(['BINDING_NOT_READY','BINDING_REQUIRED','BINDING_UNAUTHORIZED','BINDING_EXPIRED','BINDING_FORBIDDEN','BINDING_CONFLICT','BINDING_REVOKED','BINDING_UNAVAILABLE','UNAUTHORIZED','SAME_ORIGIN_REQUIRED','INVALID_SESSION','CALLER_IDENTITY_FORBIDDEN','JSON_REQUIRED','METHOD_NOT_ALLOWED','NOT_FOUND']);
export function bindingFailure(httpStatus,rawCode){
 const code=codes.has(rawCode)?rawCode:httpStatus===409&&rawCode==null?'BINDING_NOT_READY':'BINDING_UNAVAILABLE';
 let status='unavailable';
 if(code!=='BINDING_UNAVAILABLE'&&code!=='BINDING_REVOKED'){
  if(httpStatus===401&&['BINDING_REQUIRED','BINDING_UNAUTHORIZED','BINDING_EXPIRED'].includes(code))status='login-required';
  else if(httpStatus===403||code==='BINDING_CONFLICT')status='forbidden';
  else if(httpStatus===409&&code==='BINDING_NOT_READY')status='not-ready';
 }
 const message={
  'login-required':'登录已失效，请重新登录后重试会话绑定。',
  forbidden:'当前账号无法绑定此会话，请检查权限或切换会话后重试。',
  'not-ready':'当前会话尚未准备就绪。',
  unavailable:'会话绑定服务暂不可用。',
 }[status];
 return {status,code,...(Number.isInteger(httpStatus)?{httpStatus}:{}),message};
}
