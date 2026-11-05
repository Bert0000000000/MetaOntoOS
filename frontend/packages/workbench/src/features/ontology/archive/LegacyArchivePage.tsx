import React,{useEffect,useState} from 'react';
import type {OntologyService,OntologySnapshot} from '../../../contracts/ontology.ts';
import type {ObjectCreationDraft,ObjectDraftService} from '../../../contracts/object-drafts.ts';
import type {RecognitionService,RecognitionTask} from '../../../contracts/recognition.ts';
import {normalizeOntologyModel} from '../../../services/modeling-helpers.ts';

/**
 * Read-only archive of the legacy modeling center (Phase 1 Task 1.7 skeleton, plan §2.5).
 *
 * The legacy page keeps its data in PostgreSQL only as a read-only archive after `readonly` mode is
 * switched on; this page is the explicit archive entry. It intentionally renders no write control:
 * the user write APIs answer 410 LEGACY_MODELING_RETIRED and the export/consistency scripts arrive
 * in Phase 4. Summary counts are derived from the same snapshot the legacy page reads, so the
 * archive never presents a second source of truth.
 */

export interface LegacyArchiveSummary {
  revision: number; updatedAt: string;
  objects: number; properties: number; relations: number;
  actions: number; flows: number; bindings: number;
  rules: number; identityRules: number; valueRules: number;
  semantics: number; releases: number; sources: number;
  drafts: number; recognitionTasks: number;
}

export type LegacyArchiveSnapshot = Pick<OntologyService,'load'>;
export type LegacyArchiveDrafts = Pick<ObjectDraftService,'list'>;
export type LegacyArchiveRecognition = Pick<RecognitionService,'list'>;

/** Pure summary so the archive counts can be asserted without rendering. */
export function summarizeLegacyArchive(snapshot:Pick<OntologySnapshot,'model'|'revision'|'updatedAt'>,drafts:ObjectCreationDraft[]=[],tasks:RecognitionTask[]=[]):LegacyArchiveSummary {
  const model=normalizeOntologyModel(snapshot.model),working=model.working;
  return {
    revision:snapshot.revision,
    updatedAt:snapshot.updatedAt,
    objects:working.objects.length,
    properties:working.objects.reduce((total,object)=>total+(Array.isArray(object.properties)?object.properties.length:0),0),
    relations:working.relations.length,
    actions:working.actions.length,
    flows:working.flows.length,
    bindings:working.bindings.length,
    rules:working.rules.length,
    identityRules:working.identityRules.length,
    valueRules:working.valueRules.length,
    semantics:Array.isArray(model.semantics?.items)?model.semantics.items.length:0,
    releases:Array.isArray(model.releases)?model.releases.length:0,
    sources:Array.isArray(model.sources)?model.sources.length:0,
    drafts:drafts.length,
    recognitionTasks:tasks.length,
  };
}

function statusCounts<T extends string>(items:Array<{status:T}>,statuses:readonly T[]):string {
  const parts=statuses.map(status=>`${status} ${items.filter(item=>item.status===status).length}`);
  return parts.join(' / ');
}

const SUMMARY_ROWS:Array<[keyof LegacyArchiveSummary,string]>=[
  ['objects','业务对象'],['properties','对象属性'],['relations','关系类型'],
  ['actions','动作'],['flows','编排'],['bindings','数据源绑定'],
  ['rules','规则'],['identityRules','身份规则'],['valueRules','取值规则'],
  ['semantics','语义'],['releases','对象级发布'],['sources','来源'],
  ['drafts','创建草稿'],['recognitionTasks','识别任务'],
];

export function LegacyArchivePage({service,draftService,recognition,mode='readonly'}:{
  service:LegacyArchiveSnapshot;draftService:LegacyArchiveDrafts;recognition?:LegacyArchiveRecognition;mode?:'readonly'|'retired';
}){
  const [snapshot,setSnapshot]=useState<OntologySnapshot|null>(null);
  const [drafts,setDrafts]=useState<ObjectCreationDraft[]>([]);
  const [tasks,setTasks]=useState<RecognitionTask[]>([]);
  const [error,setError]=useState('');
  useEffect(()=>{let active=true;
    void Promise.all([service.load(),draftService.list(),recognition?recognition.list():Promise.resolve([] as RecognitionTask[])]).then(
      ([loaded,draftList,taskList])=>{if(!active)return;setSnapshot(loaded);setDrafts(draftList);setTasks(taskList);},
      reason=>{if(active)setError(reason instanceof Error?reason.message:'归档数据读取失败，请稍后重试。');},
    );
    return()=>{active=false;};
  },[service,draftService,recognition]);
  const heading=<header className="moo-object-workspace-heading"><div><h1>旧建模归档</h1><p className="moo-object-notice" role="note">只读归档：既有建模的用户写入通道已冻结，数据保留用于查阅与导出，不能在此修改。</p>{mode==='retired'&&<p className="moo-object-notice" role="note">旧建模已退役：入口默认隐藏，仅导出脚本与只读归档数据可用。</p>}</div></header>;
  if(error)return <section className="moo-ontology moo-legacy-archive" aria-label="旧建模只读归档" data-testid="legacy-archive">{heading}<p className="moo-object-notice" role="alert">归档数据读取失败：{error}</p></section>;
  if(!snapshot)return <section className="moo-ontology moo-legacy-archive" aria-label="旧建模只读归档" data-testid="legacy-archive">{heading}<p role="status">正在读取旧建模归档…</p></section>;
  const summary=summarizeLegacyArchive(snapshot,drafts,tasks);
  const releases=Array.isArray(snapshot.model.releases)?snapshot.model.releases:[];
  const draftBreakdown=statusCounts(drafts,['draft','completed','removed'] as const);
  const taskBreakdown=statusCounts(tasks,['parsed','running','ready','failed','cancelled','interrupted','parse-failed'] as const);
  return <section className="moo-ontology moo-legacy-archive" aria-label="旧建模只读归档" data-testid="legacy-archive">
    {heading}
    <section aria-label="归档计数摘要">
      <h2>归档摘要</h2>
      <p>当前归档修订 {summary.revision} · 更新于 {summary.updatedAt}。</p>
      <dl className="moo-archive-summary">
        {SUMMARY_ROWS.map(([key,label])=><React.Fragment key={key}><dt>{label}</dt><dd>{summary[key]}</dd></React.Fragment>)}
      </dl>
    </section>
    <section aria-label="对象级发布与版本（只读）">
      <h2>对象级发布与版本</h2>
      {releases.length?<ul>{releases.map((release,index)=><li key={`${release.version}-${release.objectId??index}`}>{release.version} · {release.objectId??'整模型'} · {release.publication??'历史'} · {release.publishedAt??'无发布时间'}</li>)}</ul>:<p>没有对象级发布记录。</p>}
    </section>
    <section aria-label="创建草稿摘要（只读）">
      <h2>创建草稿</h2>
      {drafts.length?<p>共 {drafts.length} 份：{draftBreakdown}。</p>:<p>没有创建草稿记录。</p>}
    </section>
    <section aria-label="识别任务摘要（只读）">
      <h2>识别任务</h2>
      {tasks.length?<p>共 {tasks.length} 个：{taskBreakdown}。</p>:<p>没有识别任务记录。</p>}
    </section>
    <section aria-label="导出说明">
      <h2>导出与一致性清单</h2>
      <p>旧建模数据不删除。只读导出脚本（Phase 4）将输出当前与历史工作模型快照、模型历史、创建草稿、识别元数据与对象存储引用，并生成包含表行数、digest 与对象/release/草稿/识别引用计数的清单文件。</p>
      <p>归档页与导出脚本都只读；恢复与回滚按运维手册执行，不在本页操作。</p>
    </section>
  </section>;
}
