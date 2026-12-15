import React from 'react';
import type {OntologyModel} from '../../../../../contracts/ontology.ts';
import {ModelingGraph} from '../../../ModelingGraph';
import {recordLabel,recordOwnerId} from '../record-templates.ts';

/** 本体图谱: the existing schema graph plus the relation contract list it always had. */
export function DefinitionsPage({model,onObject,typeNames={}}:{model:OntologyModel;onObject:(id:string)=>void;typeNames?:Record<string,string>}){
 const label=(id:unknown,fallback:string)=>model.working.objects.find(object=>object.id===id)?.name||typeNames[String(id??'')]||fallback;
 const fromLabel=(id:unknown)=>label(id,'未选择起点');
 const toLabel=(id:unknown)=>label(id,'未选择终点');
 return <div className="moo-ontology-graph-page">
  <ModelingGraph model={model} onObject={onObject}/>
  <section className="moo-modeling-panel moo-relation-panel">
   <div className="moo-object-section-heading"><h3>关系定义 <span className="moo-modeling-count">{model.working.relations.length}</span></h3></div>
   <p className="moo-object-muted">关系归起点本体维护和发布；传入关系属于另一对象。</p>
   {model.working.relations.length===0&&<p className="moo-object-muted">尚无关系定义。可在本体目录的关系页签中创建。</p>}
   {model.working.relations.map((relation,index)=><article key={String(relation.id??index)} className="moo-modeling-card">
    <h4>{recordLabel(relation)}</h4>
    <p>{fromLabel(relation.from)} → {toLabel(relation.to)} · {String(relation.cardinality||'未定义数量约束')}</p>
    <p className="moo-object-muted">发布归属：{fromLabel(relation.from)}（起点）</p>
    <div className="moo-object-actions"><button type="button" className="model-secondary" onClick={()=>onObject(recordOwnerId(relation))}>查看起点对象</button></div>
   </article>)}
  </section>
 </div>;
}
