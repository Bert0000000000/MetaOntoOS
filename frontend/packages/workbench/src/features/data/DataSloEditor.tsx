import React from 'react';
import type {DataSloConfig} from '../../contracts/data-integration.ts';
import {Field,useWorkbenchUI} from '../../ui/WorkbenchUI';

/** Editable text form; numbers stay strings until submit so invalid input is reported, not dropped. */
export interface DataSloDraft {
  freshness:boolean;maxAgeMinutes:string;
  volume:boolean;minRowsPerRun:string;maxDropPercent:string;
  schema:boolean;maxBreakingChanges:string;
  quality:boolean;maxIssueCount:string;
}
export const emptySloDraft=():DataSloDraft=>({
  freshness:false,maxAgeMinutes:'60',
  volume:false,minRowsPerRun:'1',maxDropPercent:'50',
  schema:false,maxBreakingChanges:'0',
  quality:false,maxIssueCount:'0',
});
export function sloDraftFromConfig(config:DataSloConfig|undefined):DataSloDraft{
  const draft=emptySloDraft();
  if(!config)return draft;
  return {
    freshness:Boolean(config.freshness),maxAgeMinutes:String(config.freshness?.maxAgeMinutes??draft.maxAgeMinutes),
    volume:Boolean(config.volume),minRowsPerRun:String(config.volume?.minRowsPerRun??draft.minRowsPerRun),maxDropPercent:String(config.volume?.maxDropPercent??draft.maxDropPercent),
    schema:Boolean(config.schema),maxBreakingChanges:String(config.schema?.maxBreakingChanges??draft.maxBreakingChanges),
    quality:Boolean(config.quality),maxIssueCount:String(config.quality?.maxIssueCount??draft.maxIssueCount),
  };
}
function threshold(value:string,min:number,max:number,what:string):number|string{
  const text=value.trim();
  if(!/^(?:0|[1-9]\d*)$/.test(text))return what+'须为非负整数。';
  const parsed=Number(text);
  if(!Number.isSafeInteger(parsed)||parsed<min||parsed>max)return what+'须为 '+min+' 至 '+max+' 的整数。';
  return parsed;
}
/**
 * Build the request value. Undefined means "no SLO" and the key must be omitted, not sent as `{}`.
 * A string is a validation error; the caller must keep the draft and show it instead of saving.
 */
export function buildSloConfig(draft:DataSloDraft):DataSloConfig|undefined|string{
  if(!draft.freshness&&!draft.volume&&!draft.schema&&!draft.quality)return undefined;
  const config:DataSloConfig={};
  if(draft.freshness){
    const value=threshold(draft.maxAgeMinutes,1,525600,'新鲜度上限（分钟）');if(typeof value==='string')return value;
    config.freshness={maxAgeMinutes:value};
  }
  if(draft.volume){
    const minRows=threshold(draft.minRowsPerRun,0,1_000_000_000,'每次运行最小行数');if(typeof minRows==='string')return minRows;
    const drop=threshold(draft.maxDropPercent,0,100,'允许的最大行数下降百分比');if(typeof drop==='string')return drop;
    config.volume={minRowsPerRun:minRows,maxDropPercent:drop};
  }
  if(draft.schema){
    const value=threshold(draft.maxBreakingChanges,0,1000,'允许的最大破坏性变更数');if(typeof value==='string')return value;
    config.schema={maxBreakingChanges:value};
  }
  if(draft.quality){
    const value=threshold(draft.maxIssueCount,0,1_000_000_000,'允许的最大质量问题数');if(typeof value==='string')return value;
    config.quality={maxIssueCount:value};
  }
  return config;
}

export function DataSloEditor({draft,onChange,disabled}:{draft:DataSloDraft;onChange:(draft:DataSloDraft)=>void;disabled?:boolean}){
  const {Input}=useWorkbenchUI();
  const set=<K extends keyof DataSloDraft>(key:K,value:DataSloDraft[K])=>onChange({...draft,[key]:value});
  return <fieldset className="moo-data-fields moo-data-slo-editor" aria-label="资产级 SLO">
    <legend>资产级 SLO（可选，至少一项）</legend>
    <p className="moo-data-muted">阈值为含边界的上限/下限；未评估不会当作通过。SLO 只用于衡量，不阻断同步（阻断仍由质量策略与数据契约负责）。</p>
    <div className="moo-data-slo-grid">
      <div>
        <label className="moo-data-inline"><input type="checkbox" name="slo-freshness-enabled" disabled={disabled} checked={draft.freshness} onChange={event=>set('freshness',event.target.checked)}/> 新鲜度</label>
        {draft.freshness&&<Field label="最大年龄（分钟）" hint="1–525600"><Input name="slo-max-age" type="number" min={1} max={525600} disabled={disabled} value={draft.maxAgeMinutes} onChange={event=>set('maxAgeMinutes',event.target.value)}/></Field>}
      </div>
      <div>
        <label className="moo-data-inline"><input type="checkbox" name="slo-volume-enabled" disabled={disabled} checked={draft.volume} onChange={event=>set('volume',event.target.checked)}/> 行数</label>
        {draft.volume&&<>
          <Field label="每次运行最小行数" hint="0–1000000000"><Input name="slo-min-rows" type="number" min={0} max={1_000_000_000} disabled={disabled} value={draft.minRowsPerRun} onChange={event=>set('minRowsPerRun',event.target.value)}/></Field>
          <Field label="允许下降（%）" hint="0–100"><Input name="slo-max-drop" type="number" min={0} max={100} disabled={disabled} value={draft.maxDropPercent} onChange={event=>set('maxDropPercent',event.target.value)}/></Field>
        </>}
      </div>
      <div>
        <label className="moo-data-inline"><input type="checkbox" name="slo-schema-enabled" disabled={disabled} checked={draft.schema} onChange={event=>set('schema',event.target.checked)}/> 结构</label>
        {draft.schema&&<Field label="允许破坏性变更数" hint="0–1000"><Input name="slo-max-breaking" type="number" min={0} max={1000} disabled={disabled} value={draft.maxBreakingChanges} onChange={event=>set('maxBreakingChanges',event.target.value)}/></Field>}
      </div>
      <div>
        <label className="moo-data-inline"><input type="checkbox" name="slo-quality-enabled" disabled={disabled} checked={draft.quality} onChange={event=>set('quality',event.target.checked)}/> 质量</label>
        {draft.quality&&<Field label="允许质量问题数" hint="0–1000000000"><Input name="slo-max-issues" type="number" min={0} max={1_000_000_000} disabled={disabled} value={draft.maxIssueCount} onChange={event=>set('maxIssueCount',event.target.value)}/></Field>}
      </div>
    </div>
  </fieldset>;
}
