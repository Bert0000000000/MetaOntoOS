import type {AiCreateInput,AiSaveInput,AiModelResource,ModelRegistrationConfig,ModelConstraints,ModelExecutionPolicy} from '../../contracts/ai.ts';
import {parseModelConfig,defaultModelConstraints,defaultModelExecution} from '../../contracts/model-config.ts';
export interface ModelEdit extends ModelRegistrationConfig,ModelConstraints,ModelExecutionPolicy {key:string;name:string;revision?:number}
export function newModelEdit():ModelEdit{return {key:'',name:'',description:'',mode:'external',protocol:'openai-completions',modelId:'deepseek-flash',endpoint:'https://api.deepseek.com',credentialRef:'',capabilities:['text'],...defaultModelConstraints(),...defaultModelExecution()};}
export function modelEditFromResource(resource:AiModelResource):ModelEdit{const config=parseModelConfig(resource.draft);if(!config)throw Error('模型草稿内容无效。');return {key:resource.key,name:resource.name,revision:resource.revision,...defaultModelConstraints(),...defaultModelExecution(),...config};}
export function modelEditInput(edit:ModelEdit):AiCreateInput|AiSaveInput{
 const {key,name,revision,...raw}=edit,config=parseModelConfig(raw);
 if(!config)throw Error('请核对接入配置、能力、任务范围与调用参数：上下文须为256–2000000的整数，输出须为1至上下文上限的整数，Temperature 留空或为0–2，任务至少一项。');
 if(!name.trim()||name.length>100)throw Error('请填写模型名称，最多100字。');
 if(revision!==undefined)return {revision,name:name.trim(),config};
 if(!/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(key))throw Error('标识以字母开头，仅含字母、数字、下划线和短横线，最多80位。');
 return {key,kind:'model',name:name.trim(),config};
}
