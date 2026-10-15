/** Explicit isolated browser fixture. Never imported by the production entrypoint. */
import {setTimeout as delay} from 'node:timers/promises';
import type {RecognitionAnalyzer} from '../src/recognition/service.ts';
import type {RecognitionEvidence} from '../../frontend/packages/workbench/src/contracts/recognition.ts';

export const recognitionBrowserFixture:RecognitionAnalyzer=async(task,_snapshot,signal)=>{
  if(task.files.some(file=>file.name==='inference-failure.csv'))throw new Error('Isolated acceptance inference failure.');
  await delay(task.files.some(file=>file.name==='inference-cancel.csv')?30000:200,undefined,{signal});
  const file=task.files.find(file=>file.status==='parsed'&&(file.tables[0]?.rows.length||file.blocks[0]?.text.length));
  if(!file)throw new Error('Fixture requires parsed evidence.');
  const table=file.tables[0],row=table?.rows[0],block=file.blocks[0];
  const evidence:RecognitionEvidence={fileId:file.id,sha256:file.sha256,kind:'inference',explanation:'隔离验收建议；不是实际模型输出。',...(table&&row?{location:{kind:'table' as const,sheet:table.sheet,rowStart:row.row,rowEnd:row.row,columnStart:table.columnStart,columnEnd:table.columnStart},quote:row.values[table.columnStart-1]??''}:{location:{kind:'text' as const,blockId:block!.id,start:0,end:Math.min(20,block!.text.length)},quote:block!.text.slice(0,20)})};
  const suffix=task.id.slice(-12),deviceId='fixture-device-'+suffix,locationId='fixture-location-'+suffix;
  const base={evidence:[evidence],rationale:'仅用于可重复的浏览器审核验收。',questions:['请人工确认业务含义。']};
  return {candidates:[
    {...base,id:'candidate-device',kind:'object',definition:{id:deviceId,name:'设备候选',key:'fixture_device_'+suffix,parentId:'',description:'隔离验收设备',identifier:'设备编码',lifecycle:[],semanticRefs:[],properties:[{id:'property-code-'+suffix,name:'设备编码',key:'device_code',type:'string',origin:'source',required:true,description:'文档中的设备标识'}]}},
    {...base,id:'candidate-location',kind:'object',definition:{id:locationId,name:'位置候选',key:'fixture_location_'+suffix,parentId:'',description:'隔离验收位置',identifier:'位置编码',lifecycle:[],semanticRefs:[],properties:[]}},
    {...base,id:'candidate-relation',kind:'relation',definition:{id:'fixture-relation-'+suffix,name:'设备位于位置',key:'fixture_at_'+suffix,from:deviceId,to:locationId,direction:'unidirectional',cardinality:'n:1',description:'待人工核对的关系'}},
    {...base,id:'candidate-semantic',kind:'semantic',definition:{id:'fixture-semantic-'+suffix,name:'设备含义',key:'fixture_concept_'+suffix,kind:'concept',definition:'隔离验收中的设备业务概念',scope:'隔离验收',settings:{},changeNote:'文件识别候选'}}
  ],questions:['以下候选来自隔离测试fixture。'],execution:{provider:'isolated-browser-fixture',model:'controlled-result',runId:'fixture-'+task.id}};
};
