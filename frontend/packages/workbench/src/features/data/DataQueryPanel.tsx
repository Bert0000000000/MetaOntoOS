import React,{useState} from 'react';
import type {DataAsset,DataColumn,DataQueryOperator,DataQueryResult,DataService} from '../../contracts/data.ts';
import {DataRowsView} from './DataAssetViews';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';

const operators:[DataQueryOperator,string][]=[['eq','等于'],['contains','包含'],['gt','大于'],['gte','大于等于'],['lt','小于'],['lte','小于等于'],['notEmpty','非空']];
type AggregateKind='count'|'sum'|'avg'|'min'|'max';
const aggregateNames:Record<string,string>={count:'计数',sum:'求和',avg:'平均',min:'最小',max:'最大'};

export function DataQueryPanel({service,asset,columns}:{service:DataService;asset:DataAsset;columns:DataColumn[]}){
 const {Button,Input}=useWorkbenchUI();
 const [filters,setFilters]=useState<{columnId:string;op:DataQueryOperator;value:string}[]>([]);
 const [sortColumn,setSortColumn]=useState(''),[sortDirection,setSortDirection]=useState<'asc'|'desc'>('asc');
 const [kind,setKind]=useState(''),[aggregateColumn,setAggregateColumn]=useState('');
 const [result,setResult]=useState<DataQueryResult|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const changeFilter=(index:number,patch:Partial<{columnId:string;op:DataQueryOperator;value:string}>)=>setFilters(values=>values.map((value,i)=>i===index?{...value,...patch}:value));
 async function run(page:number){
  setBusy(true);setError('');
  try{
   const query={
    filters:filters.filter(filter=>filter.columnId&&(filter.op==='notEmpty'||filter.value.trim())).map(filter=>({columnId:filter.columnId,op:filter.op,...(filter.op==='notEmpty'?{}:{value:filter.value})})),
    ...(sortColumn?{sort:{columnId:sortColumn,direction:sortDirection}}:{}),
    ...(kind?{aggregate:{kind:kind as AggregateKind,...(kind!=='count'?{columnId:aggregateColumn}:{})}}:{}),
    page,pageSize:20,
   };
   setResult(await service.query(asset.id,query));
  }catch(e){setError(e instanceof Error?e.message:'查询失败，请核对过滤与聚合列。');}finally{setBusy(false);}
 }
 return <details className="moo-data-query" data-metaontoos-input-bounds>
  <summary>按需查询与计算</summary>
  <p className="moo-data-muted">过滤、排序与聚合作用于全部已保存记录；隐藏字段不能参与查询。非数值单元格不计入数值聚合，并单独报出数量。</p>
  {error&&<p role="alert" className="moo-data-error">{error}</p>}
  <div className="moo-data-query-grid">
   <fieldset><legend>过滤</legend>
    {filters.map((filter,index)=><div className="moo-data-query-row" key={index}>
      <select aria-label={`过滤列 ${index+1}`} value={filter.columnId} onChange={event=>changeFilter(index,{columnId:event.target.value})}><option value="">选择列</option>{columns.map(column=><option key={column.id} value={column.id}>{column.name||`第 ${column.column} 列`}</option>)}</select>
      <select aria-label={`过滤方式 ${index+1}`} value={filter.op} onChange={event=>changeFilter(index,{op:event.target.value as DataQueryOperator})}>{operators.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
      {filter.op!=='notEmpty'&&<Input aria-label={`过滤值 ${index+1}`} value={filter.value} onChange={event=>changeFilter(index,{value:event.target.value})}/>}
      <Button size="sm" variant="ghost" onClick={()=>setFilters(values=>values.filter((_,i)=>i!==index))}>移除</Button>
    </div>)}
    {filters.length<5&&<Button size="sm" variant="outline" onClick={()=>setFilters(values=>[...values,{columnId:'',op:'contains',value:''}])}>添加过滤</Button>}
   </fieldset>
   <fieldset><legend>排序</legend>
    <select aria-label="排序列" value={sortColumn} onChange={event=>setSortColumn(event.target.value)}><option value="">不排序</option>{columns.map(column=><option key={column.id} value={column.id}>{column.name||`第 ${column.column} 列`}</option>)}</select>
    <select aria-label="排序方向" value={sortDirection} onChange={event=>setSortDirection(event.target.value as 'asc'|'desc')}><option value="asc">升序</option><option value="desc">降序</option></select>
   </fieldset>
   <fieldset><legend>聚合</legend>
    <select aria-label="聚合方式" value={kind} onChange={event=>setKind(event.target.value)}><option value="">不聚合</option><option value="count">计数</option><option value="sum">求和</option><option value="avg">平均</option><option value="min">最小</option><option value="max">最大</option></select>
    {kind&&kind!=='count'&&<select aria-label="聚合列" value={aggregateColumn} onChange={event=>setAggregateColumn(event.target.value)}><option value="">选择数值列</option>{columns.map(column=><option key={column.id} value={column.id}>{column.name||`第 ${column.column} 列`}</option>)}</select>}
   </fieldset>
  </div>
  <Button variant="primary" disabled={busy} onClick={()=>void run(1)}>{busy?'正在查询…':'执行查询'}</Button>
  {result&&<div className="moo-data-query-result">
   <p className="moo-data-muted">共 {result.pagination.total} 条匹配；第 {result.pagination.page} / {result.pagination.totalPages} 页{result.aggregate?`；${aggregateNames[result.aggregate.kind]} ${result.aggregate.value===null?'无有效数值':result.aggregate.value}${result.aggregate.invalidRows?`（${result.aggregate.invalidRows} 行非数值未计入）`:''}`:''}</p>
   <DataRowsView asset={asset} page={result}/>
   <div className="moo-dc-pager"><Button size="sm" variant="outline" disabled={busy||result.pagination.page<=1} onClick={()=>void run(result.pagination.page-1)}>上一页</Button><Button size="sm" variant="outline" disabled={busy||result.pagination.page>=result.pagination.totalPages} onClick={()=>void run(result.pagination.page+1)}>下一页</Button></div>
  </div>}
 </details>;
}
