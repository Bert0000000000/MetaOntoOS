import {randomUUID} from 'node:crypto';
import {DomainError,assertRevision,type OntologyModel} from '../ontology/domain.ts';
import {keys,adoptRecognitionCandidates} from './domain.ts';
import {validRecognitionReviewDraft,validRecognitionDraftRanges,recognitionReviewSelections} from '../../../frontend/packages/workbench/src/contracts/recognition-draft.ts';
import type {RecognitionTask,RecognitionWorkflow,SaveRecognitionDraftInput} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
export function resetRecognitionWorkflow(task:RecognitionTask,step:1|2|3):RecognitionWorkflow{return {status:'draft',step,instructions:task.workflow?.instructions??'',ranges:step===1?task.selections:task.workflow?.ranges,adoptedCandidateIds:[]};}
export function recognitionDraft(task:RecognitionTask,input:SaveRecognitionDraftInput,model:OntologyModel,modelRevision:number,aliases:ReadonlyMap<string,string>=new Map()):RecognitionWorkflow {
 keys(input,['revision','step','instructions','ranges','review','modelRevision','acknowledgeModelChange']);
 if(![1,2,3,4].includes(input.step)||typeof input.instructions!=='string'||input.instructions.length>4000||JSON.stringify(input).length>512*1024)throw new DomainError('识别草稿格式无效或内容超限。');
 if(task.status==='running')throw new DomainError('AI 正在分析，当前进度已保存，请等待或取消。',409,'TASK_STATE');
 if(input.step>=2&&task.files.some(f=>f.status!=='parsed'))throw new DomainError('请先完成文档解析。',409,'TASK_STATE');
 if(input.step>=3&&(task.status!=='ready'||!task.candidates.length))throw new DomainError('请先完成 AI 分析。',409,'TASK_STATE');
 if(input.ranges!==undefined&&(!validRecognitionDraftRanges(input.ranges)||input.ranges.some(r=>!task.files.some(f=>f.id===r.fileId&&f.availableSheets.some(s=>s.sheet===r.sheet)))||new Set(input.ranges.map(r=>r.fileId+'\0'+r.sheet)).size!==input.ranges.length))throw new DomainError('草稿中的文档范围无效。');
 if(input.acknowledgeModelChange!==undefined&&typeof input.acknowledgeModelChange!=='boolean')throw new DomainError('模型变化确认格式无效。');
 const generation=[...task.runs].reverse().find(r=>r.status==='succeeded')?.id;
 if(input.review!==undefined){
  keys(input.review,['resultGeneration','edits','selected','decisions']);
  if(input.review.resultGeneration!==generation)throw new DomainError('AI 分析结果已更新，请重新读取草稿。',409,'RESULT_CHANGED');
  if(!validRecognitionReviewDraft(input.review,task.candidates))throw new DomainError('人工确认草稿格式无效。');
 }
 const workflow:RecognitionWorkflow={status:'draft',step:input.step,instructions:input.instructions,ranges:structuredClone(input.ranges??task.workflow?.ranges??[]),review:structuredClone(input.review),adoptedCandidateIds:task.workflow?.adoptedCandidateIds??[]};
 if(input.step===4){
  assertRevision(modelRevision,input.modelRevision!);
  if(task.targetModelRevision!==modelRevision&&input.acknowledgeModelChange!==true)throw new DomainError('本体已变化，请核对当前定义后重新人工确认。',409,'MODEL_CHANGED');
  const confirmation={requestId:randomUUID(),revision:task.revision+1,modelRevision,...(input.acknowledgeModelChange===true?{acknowledgeModelChange:true}:{}),selections:input.review?recognitionReviewSelections(input.review):[]};
  adoptRecognitionCandidates(task,confirmation,model,aliases);workflow.confirmation=confirmation;
 }
 return workflow;
}
