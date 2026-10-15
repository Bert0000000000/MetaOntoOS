import type {AiCreateInput,AiSaveInput,AiModelResource,ModelConfig} from '../../contracts/ai.ts';
import {parseModelConfig} from '../../contracts/model-config.ts';
export interface ModelEdit extends ModelConfig {key:string;name:string;revision?:number}
export function newModelEdit():ModelEdit{return {key:'',name:'',description:'',mode:'external',protocol:'openai-completions',modelId:'deepseek-flash',endpoint:'https://api.deepseek.com',credentialRef:'',capabilities:['text']};}
export function modelEditFromResource(resource:AiModelResource):ModelEdit{const config=parseModelConfig(resource.draft);if(!config)throw Error('模型草稿内容无效。');return {key:resource.key,name:resource.name,revision:resource.revision,...config};}
export function modelEditInput(edit:ModelEdit):AiCreateInput|AiSaveInput{
 const {key,name,revision,...raw}=edit,config=parseModelConfig(raw);
 if(!config)throw Error('请核对接入方式、协议、提供方模型 ID、服务 API 基址、共享凭据引用和能力声明。');
 if(!name.trim()||name.length>100)throw Error('请填写模型名称，最多100字。');
 if(revision!==undefined)return {revision,name:name.trim(),config};
 if(!/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(key))throw Error('标识以字母开头，仅含字母、数字、下划线和短横线，最多80位。');
 return {key,kind:'model',name:name.trim(),config};
}
