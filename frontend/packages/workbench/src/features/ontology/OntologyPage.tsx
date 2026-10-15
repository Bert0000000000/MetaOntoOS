import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { OntologyObject, OntologyProperty, OntologyService, OntologySnapshot } from '../../contracts/ontology.ts';
import { objectDependencies, propertyDependencies } from '../../services/ontology-service.ts';
import { useWorkbenchUI } from '../../ui/WorkbenchUI';
import { ObjectEditor } from './ObjectEditor';
import { ObjectTree } from './ObjectTree';
import { PropertyEditor, propertyOriginNames, propertyTypeNames } from './PropertyEditor';
import { semanticOptions } from './semantic-options';
import { previewEditRecovery } from './edit-recovery';
import type { OntologyEdit as Edit, EditRecovery } from './edit-recovery';
import { EditRecoveryDialog } from './EditRecoveryDialog';
import type { ObjectCreationDraft, ObjectDraftService } from '../../contracts/object-drafts.ts';
import { ObjectCreation } from './ObjectCreation';
import { ObjectDraftInbox } from './ObjectDraftInbox';
import { resolveObjectSelection } from './object-selection';

type Delete = { kind: 'object'; objectId: string; name: string; revision: number; dependencies: string[] } | { kind: 'property'; objectId: string; propertyId: string; name: string; revision: number; dependencies: string[] };
const copy = <T,>(value: T): T => structuredClone(value);
const errorText = (error: unknown) => error instanceof Error ? error.message : '操作未完成，请重试。';
function OntologyNavIcon({ index }: { index: number }) {
  const paths = ['M8 1 14 4.5v7L8 15l-6-3.5v-7L8 1Zm-6 3.5 6 3.5 6-3.5M8 8v7', 'M6 1h4v4H6zM1 11h4v4H1zM11 11h4v4h-4zM8 5v3M3 11V8h10v3', 'M1 2h6v12H1zM9 2h6v12H9zM3 5h2M3 8h2M11 5h2M11 8h2', 'M6 1h4v4H6zM1 11h4v4H1zM6 11h4v4H6zM11 11h4v4h-4zM8 5v3M3 11V8h10v3M8 8v3', 'M6 10 10 6M5 11l-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0M11 5l1-1a3 3 0 0 1 4 4l-4 4a3 3 0 0 1-4 0', 'M2 5V1M2 5h4M2 5a6.5 6.5 0 1 1-1 4M8 4v4l3 2'];
  return <svg width="18" height="18" viewBox="-1 -1 18 18" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[index]} /></svg>;
}
function restoreBuffer(key: string): Edit | null {
  try {
    const raw = window.sessionStorage.getItem(key); if (raw === null) return null;
    const value = JSON.parse(raw) as Edit;
    if (!['object', 'property'].includes(value.kind) || !value.value || typeof value.value.id !== 'string'
      || typeof value.value.name !== 'string' || typeof value.value.key !== 'string' || typeof value.value.description !== 'string'
      || typeof value.isNew !== 'boolean' || !Number.isInteger(value.revision) || value.revision < 0) return null;
    if (value.kind === 'object' && (!Array.isArray(value.value.lifecycle) || !Array.isArray(value.value.semanticRefs) || !Array.isArray(value.value.properties))) return null;
    if (value.kind === 'property' && (typeof value.ownerId !== 'string' || typeof value.value.type !== 'string' || typeof value.value.origin !== 'string')) return null;
    return value;
  } catch { return null; }
}

export function OntologyPage({ service, draftService, sessionId = 'workspace', onOpenPrototype }: { service: OntologyService; draftService: ObjectDraftService; sessionId?: string; onOpenPrototype: () => void }) {
  const { Button, Input, Modal } = useWorkbenchUI();
  const bufferKey = `metaontoos-ontology-edit-buffer-v1:${encodeURIComponent(sessionId)}`;
  const selectionKey = `${bufferKey}:selection`;
  const [snapshot, setSnapshot] = useState<OntologySnapshot | null>(null), [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true), [attempt, setAttempt] = useState(0), [query, setQuery] = useState('');
  const [selectedId, select] = useState(() => { try { return window.sessionStorage.getItem(selectionKey) || ''; } catch { return ''; } });
  const [tab, setTab] = useState<'overview' | 'properties'>('overview');
  const [mode, setMode] = useState<'editor' | 'readonly'>('editor');
  const [edit, setEdit] = useState<Edit | null>(() => restoreBuffer(bufferKey)), [deleting, setDeleting] = useState<Delete | null>(null);
  const [formError, setFormError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState<EditRecovery | null>(null);
  const [creation, setCreation] = useState<ObjectCreationDraft | null>(null), [inbox, setInbox] = useState(false), [draftCount, setDraftCount] = useState(0);
  const [draftAttempt, setDraftAttempt] = useState(0);
  const background = useRef<HTMLDivElement>(null), returnFocus = useRef<HTMLElement | null>(null);
  const flowOpen = Boolean(creation || inbox);
  const rememberLauncher = () => { if (!flowOpen) returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; };
  const openPrototype = () => { if (!flowOpen && !busy) onOpenPrototype(); };
  const openInbox = () => { if (flowOpen || busy || !snapshot) return; rememberLauncher(); setInbox(true); };
  const active = useRef(true), writeAbort = useRef<AbortController | null>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; writeAbort.current?.abort(); }; }, []);
  useEffect(() => {
    const abort = new AbortController(); setLoading(true); setLoadError('');
    service.load(abort.signal).then(value => {
      if (abort.signal.aborted) return;
      setSnapshot(value); select(current => resolveObjectSelection(value.model.working.objects, current));
    }).catch(error => { if (!abort.signal.aborted) { setSnapshot(null); setLoadError(errorText(error)); } }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [service, attempt]);
  useEffect(() => { try { window.sessionStorage.setItem(selectionKey, selectedId); } catch { /* Selection remains available in this page. */ } }, [selectionKey, selectedId]);
  useEffect(() => { const abort = new AbortController(); draftService.list(abort.signal).then(value => { if (!abort.signal.aborted) setDraftCount(value.filter(item => item.status === 'draft').length); }).catch(() => {}); return () => abort.abort(); }, [draftService, draftAttempt]);
  const objects = snapshot?.model.working.objects || [];
  // Render valid saved selection immediately, even while state follows a new snapshot.
  const effectiveSelectedId = resolveObjectSelection(objects, selectedId);
  const selected = objects.find(item => item.id === effectiveSelectedId);
  const own = (collection: 'actions' | 'flows' | 'bindings') => selected ? snapshot?.model.working[collection].filter(item => item.objectId === selected.id) || [] : [];
  const ownActions = own('actions'), ownFlows = own('flows'), ownBindings = own('bindings');
  const relationCount = selected ? snapshot?.model.working.relations.filter(item => item.from === selected.id || item.to === selected.id).length || 0 : 0;
  const sources: Record<string, unknown>[] = Array.isArray(snapshot?.model.sources) ? snapshot.model.sources.filter(item => item && typeof item === 'object') : [];
  const sourceName = (id: unknown) => String(sources.find(item => item.id === id)?.name || '未选择来源');
  const options = useMemo(() => snapshot ? semanticOptions(snapshot.model) : [], [snapshot]);
  const readonly = mode === 'readonly';
  function updateEdit(next: Edit | null) {
    setEdit(next);
    try { if (next) window.sessionStorage.setItem(bufferKey, JSON.stringify(next)); else window.sessionStorage.removeItem(bufferKey); }
    catch { setNotice('未提交输入暂时只保留在此页面，浏览器未能保存编辑缓冲。'); }
  }
  function beginObject(value?: OntologyObject, parentId = '') {
    if (!snapshot || readonly || busy || flowOpen) return;
    if (!value) { void startCreation(parentId); return; }
    setFormError('');
    updateEdit({ kind: 'object', value: value ? copy(value) : { id: `object-${crypto.randomUUID()}`, name: '', key: '', parentId, description: '', identifier: '', lifecycle: ['active', 'inactive'], semanticRefs: [], properties: [] }, base: value ? copy(value) : undefined, isNew: !value, revision: snapshot.revision });
  }
  async function startCreation(parentId = '') {
    if (!snapshot || readonly || busy || creation) return;
    rememberLauncher();
    setBusy(true); setNotice('');
    try { const draft = await draftService.create(parentId); if (active.current) { setCreation(draft); setInbox(false); setDraftAttempt(value => value + 1); } }
    catch (error) { if (active.current) setNotice(errorText(error)); }
    finally { if (active.current) setBusy(false); }
  }
  function beginProperty(value?: OntologyProperty) {
    if (!snapshot || !selected || readonly || busy || flowOpen) return;
    setFormError('');
    updateEdit({ kind: 'property', ownerId: selected.id, value: value ? copy(value) : { id: `property-${crypto.randomUUID()}`, name: '', key: '', type: 'string', origin: 'source', required: false, description: '' }, base: value ? copy(value) : undefined, isNew: !value, revision: snapshot.revision });
  }
  function cancelEdit() { if (busy) return; updateEdit(null); setFormError(''); }
  async function reviewLatest() {
    if (!edit || readonly || busy) return;
    const abort = new AbortController(); writeAbort.current = abort; setBusy(true);
    try { const latest = await service.load(abort.signal); if (active.current) setRecovery(previewEditRecovery(edit, latest)); }
    catch (error) { if (active.current && !abort.signal.aborted) setFormError(errorText(error)); }
    finally { if (active.current) setBusy(false); writeAbort.current = null; }
  }
  async function recoverObjectAsDraft(value: OntologyObject) {
    if (readonly || busy) return;
    setBusy(true); setFormError('');
    try {
      const draft = await draftService.copy({ ...copy(value), properties: [] });
      if (active.current) { updateEdit(null); setRecovery(null); setCreation(draft); setInbox(false); setDraftAttempt(value => value + 1); }
    } catch (error) { if (active.current) setFormError(errorText(error)); }
    finally { if (active.current) setBusy(false); }
  }
  function acceptRecovery(asNew = false) {
    if (!recovery) return;
    let next = copy(recovery.edit);
    if (asNew && next.kind === 'object') { setSnapshot(recovery.latest); void recoverObjectAsDraft(next.value); return; }
    if (asNew) {
      next.isNew = true; next.value.id = `${next.kind}-${crypto.randomUUID()}`;
      const keys = next.kind === 'object' ? recovery.latest.model.working.objects.map(item => item.key) : recovery.latest.model.working.objects.find(item => next.kind === 'property' && item.id === next.ownerId)?.properties.map(item => item.key) || [];
      const original = `${next.value.key}_copy`; let key = original, index = 1; while (keys.includes(key)) key = `${original}_${++index}`; next.value.key = key;
      if (next.kind === 'object') next.value.properties = [];
    }
    setSnapshot(recovery.latest); select(current => resolveObjectSelection(recovery.latest.model.working.objects, current)); updateEdit(next); setRecovery(null); setFormError('');
  }
  function requestDelete(property?: OntologyProperty) {
    if (!snapshot || !selected || readonly || busy || flowOpen) return;
    setFormError('');
    setDeleting(property ? { kind: 'property', objectId: selected.id, propertyId: property.id, name: property.name, revision: snapshot.revision, dependencies: propertyDependencies(snapshot.model, selected.id, property.id) }
      : { kind: 'object', objectId: selected.id, name: selected.name, revision: snapshot.revision, dependencies: objectDependencies(snapshot.model, selected.id) });
  }
  async function commit(action: 'edit' | 'delete' | 'import') {
    if (!snapshot || readonly || busy || flowOpen) return;
    const model = copy(snapshot.model), editing = edit, removal = deleting;
    // A restored legacy new-object buffer also enters the persisted four-step flow.
    if (action === 'edit' && editing?.kind === 'object' && editing.isNew) { await recoverObjectAsDraft(editing.value); return; }
    let revision = snapshot.revision, nextId = selectedId;
    if (action === 'edit' && editing) {
      revision = editing.revision;
      if (editing.kind === 'object') {
        const index = model.working.objects.findIndex(item => item.id === editing.value.id);
        if (index < 0 && !editing.isNew) { setFormError('对象已被移除，请保留输入并刷新目录核对。'); return; }
        if (index < 0) model.working.objects.push(copy(editing.value)); else model.working.objects[index] = copy(editing.value);
        nextId = editing.value.id;
      } else {
        const object = model.working.objects.find(item => item.id === editing.ownerId);
        if (!object) { setFormError('当前对象已被移除，请保留输入并刷新目录核对。'); return; }
        const index = object.properties.findIndex(item => item.id === editing.value.id);
        if (index < 0 && !editing.isNew) { setFormError('属性已被移除，请保留输入并刷新目录核对。'); return; }
        if (index < 0) object.properties.push(copy(editing.value)); else object.properties[index] = copy(editing.value);
        nextId = object.id;
      }
    } else if (action === 'delete' && removal) {
      revision = removal.revision;
      if (removal.dependencies.length) return;
      if (removal.kind === 'object') { model.working.objects = model.working.objects.filter(item => item.id !== removal.objectId); nextId = model.working.objects[0]?.id || ''; }
      else { const object = model.working.objects.find(item => item.id === removal.objectId); if (object) object.properties = object.properties.filter(item => item.id !== removal.propertyId); }
    }
    const abort = new AbortController(); writeAbort.current = abort; setBusy(true); setFormError('');
    try {
      const saved = action === 'import' ? await service.importPrototype(revision, abort.signal) : await service.save(model, revision, abort.signal);
      if (!active.current) return;
      setSnapshot(saved); select(current => resolveObjectSelection(saved.model.working.objects, action === 'import' ? current : nextId)); updateEdit(null); setDeleting(null);
      setNotice(action === 'import' ? '原型工作副本已导入 Supabase，示例定义已明确标记。' : action === 'delete' ? '删除已保存至 Supabase。' : '模型草稿已保存至 Supabase，可刷新读回。');
      if (editing?.kind === 'object') setTab('overview');
      document.dispatchEvent(new CustomEvent('metaontoos-ontology-frontend-changed'));
    } catch (error) { if (active.current && !abort.signal.aborted) { if (action === 'import') setNotice(errorText(error)); else setFormError(errorText(error)); } }
    finally { if (active.current) setBusy(false); writeAbort.current = null; }
  }
  const path: string[] = [];
  const ancestors = new Set<string>();
  let ancestor = selected;
  while (ancestor && !ancestors.has(ancestor.id)) { ancestors.add(ancestor.id); path.unshift(ancestor.name); ancestor = objects.find(item => item.id === ancestor?.parentId); }
  const stale = Boolean(edit && snapshot && edit.revision !== snapshot.revision);
  const editError = formError || (stale ? '编辑缓冲来自旧修订，请核对最新修订后继续编辑。' : '');
  const canRecover = stale || formError.includes('修订冲突') || formError.includes('已被移除');
  return <section className="moo-ontology" data-testid="ontology-frontend" data-metaontoos-main="ONTO" data-metaontoos-editing={Boolean(edit || deleting || creation || inbox) ? 'true' : 'false'}>
    <div ref={background} className="moo-ontology-background" data-ontology-background>
    <header className="moo-object-topbar">
      <div className="moo-directory-route"><button type="button" className="moo-directory-return" onClick={openPrototype}>返回对象建模 · 原型参考</button>
      <nav aria-label="面包屑"><span>本体中心</span><span aria-hidden="true">/</span><span>对象目录</span>{selected && <><span aria-hidden="true">/</span><strong title={path.join(' / ')}>{selected.name}</strong></>}</nav>
      </div>
      <Button size="sm" onClick={openPrototype} disabled={busy}>原型参考</Button>
    </header>
    <div className="moo-object-storage-banner"><div><strong>{snapshot?.source === 'database' ? '本地开发工作区 · Supabase持久化' : '正在连接业务工作区'}</strong>{snapshot?.model.exampleData === true && <span>示例定义 · 已持久化</span>}</div>
        <div className="moo-object-toolbar">
          <label>编辑模式<select aria-label="编辑模式" value={mode} disabled={Boolean(edit || deleting || creation || inbox)} onChange={event => setMode(event.target.value as 'editor' | 'readonly')}><option value="editor">编辑工作区</option><option value="readonly">只读工作区</option></select></label>
          <Button size="sm" onClick={() => { if (!flowOpen) { setAttempt(value => value + 1); setNotice(''); } }} disabled={busy}>刷新目录</Button>
          <Button size="sm" disabled={readonly || busy || !snapshot || snapshot.revision > 0 || objects.length > 0} title="仅向空数据库工作区显式导入已有原型定义，示例定义保留标记。" onClick={() => { void commit('import'); }}>导入原型工作副本</Button>
          {snapshot && <span className="moo-object-muted">{snapshot.source === 'database' ? '数据库工作区' : '业务工作区'} · 修订 {snapshot.revision}</span>}
        </div>
    </div>
    <div className="moo-ontology-business-layout">
      <aside className="moo-ontology-business-nav"><p>业务模型与对象 <span>本体中心</span></p><nav aria-label="本体业务导航">{['对象目录', '本体图谱', '语义与口径', '动作与编排', '数据源绑定', '版本与发布'].map((name, index) => <button key={name} className={index === 0 ? 'is-active' : ''} onClick={index === 0 ? undefined : openPrototype} title={index === 0 ? '对象目录' : `${name} · 原型参考`}><span><OntologyNavIcon index={index} /></span>{name}</button>)}</nav><div className="moo-ontology-nav-note"><span className="moo-object-tag">一体化建模</span><p>围绕同一业务对象维护含义、结构、动作、来源和版本。</p><small>其余模块提供明确标记的原型参考。</small></div></aside>
      <main className="moo-object-content" data-metaontoos-scroll="ontology">
        <header className="moo-workbench-heading"><div><p className="moo-object-eyebrow">ONTOLOGY WORKBENCH</p><h1>本体工作台</h1><p>从业务对象出发，定义含义、结构、业务运转与数据对应。</p></div><div className="moo-object-actions"><Button variant="outline" onClick={openPrototype}>自然语言建模 · 原型参考</Button><Button variant="primary" onClick={openPrototype}>核对与发布 · 原型参考</Button></div></header>
        {notice && <p className="moo-object-notice" role="status">{notice}</p>}
        <div className="moo-object-workspace">
        <aside className="moo-object-sidebar"><div className="moo-object-sidebar-heading"><h2>本体对象 <span>{objects.length}</span></h2><Button size="sm" variant="primary" onClick={() => beginObject()} disabled={readonly || loading || busy || !snapshot}>+ 创建</Button></div><Button size="sm" variant="outline" onClick={openInbox} disabled={loading || busy || !snapshot}>查看草稿箱 <span>{draftCount}</span></Button><div className="moo-object-list-body"><Input placeholder="搜索本体对象" aria-label="搜索对象" value={query} onChange={event => setQuery(event.target.value)} /><p className="moo-object-muted">父子组织层级</p><ObjectTree objects={objects} selectedId={effectiveSelectedId} query={query} onSelect={id => { if (!flowOpen) { select(id); setTab('overview'); } }} /></div><p className="moo-object-sidebar-note">父子归属不继承属性与动作。</p></aside>
        <div className="moo-object-definition" data-metaontoos-input-bounds>
        {loading ? <div className="moo-object-empty" aria-busy="true"><p>正在读取对象目录…</p></div> : loadError ? <div className="moo-object-empty"><p role="alert" className="moo-object-error">{loadError}</p><Button onClick={() => setAttempt(value => value + 1)}>重新读取</Button></div>
          : !selected ? <div className="moo-object-empty"><h1>创建第一个业务对象</h1><p>从对象的业务含义、标识与自身属性开始建立本体。</p><Button variant="primary" disabled={readonly} onClick={() => beginObject()}>创建对象</Button></div> : <>
            <div className="moo-object-title"><div><p className="moo-object-eyebrow">OBJECT DEFINITION</p><h1>{selected.name}</h1><p>{selected.description || '尚未填写业务说明'}</p><p className="moo-object-muted">{selected.key}<span className="moo-object-draft">身份：{selected.identifier || '尚未填写'}</span></p><div className="moo-object-tags">{selected.lifecycle.map(value => <span className="moo-object-tag" key={value}>{value}</span>)}</div><p className="moo-object-muted">组织路径：{path.join(' / ')}</p></div>
              <div className="moo-object-actions"><Button variant="outline" onClick={() => beginObject(undefined, selected.id)} disabled={readonly || busy}>创建子对象</Button><Button variant="outline" onClick={() => beginObject(selected)} disabled={readonly || busy}>修改对象</Button><Button onClick={() => requestDelete()} disabled={readonly || busy}>删除对象</Button></div>
            </div>
            <div className="moo-entity-reference"><div><strong>实体数据</strong><p>当前业务实体查询尚未接入</p><small>示例实体记录仅在原型参考中查看。</small></div><Button size="sm" onClick={openPrototype}>查看实体示例 · 原型参考</Button></div>
            <div role="tablist" aria-label="对象定义" className="moo-object-tabs"><button role="tab" type="button" aria-selected={tab === 'overview'} aria-controls="moo-object-overview" onClick={() => setTab('overview')}>概览</button><button role="tab" type="button" aria-selected={tab === 'properties'} aria-controls="moo-object-properties" onClick={() => setTab('properties')}>属性</button>{['关联语义', '关系', '动作与编排', '数据源绑定', '规则与取值', '数据预览', '版本'].map(name => <button role="tab" type="button" key={name} title={`${name} · 原型参考`} aria-selected={false} onClick={openPrototype}>{name}</button>)}</div>
            {tab === 'overview' ? <section role="tabpanel" id="moo-object-overview" className="moo-object-overview" aria-label="对象概览">
              <div className="moo-object-summary-grid" aria-label="当前对象自身定义统计">{[['属性', selected.properties.length], ['关系', relationCount], ['动作', ownActions.length], ['来源绑定', ownBindings.length]].map(([label, count]) => <button key={label} type="button" className="moo-object-summary-cell" title={label === '属性' ? '查看当前对象自身属性' : `${label}维护 · 原型参考`} onClick={label === '属性' ? () => setTab('properties') : openPrototype}><strong>{count}</strong><span>{label} →</span></button>)}</div>
              <div className="moo-object-overview-split"><section><h3>对象的业务含义</h3><p>{selected.description || '尚未填写业务说明'}</p><h4>关联语义</h4><div className="moo-object-semantic-cards">{selected.semanticRefs.length ? selected.semanticRefs.map(ref => <article className="moo-object-semantic-reference" key={`${ref.semanticId}@${ref.version}`}><button type="button" onClick={openPrototype} title="查看固定版本语义 · 原型参考">{options.find(option => option.id === ref.semanticId && option.version === ref.version)?.label.split(' · v')[0] || ref.semanticId}</button><span className="moo-object-tag">引用 v{ref.version}</span></article>) : <p className="moo-object-muted">暂无对象级语义关联。属性也可以单独引用语义与口径。</p>}</div><Button size="sm" variant="outline" onClick={openPrototype}>维护关联语义 · 原型参考</Button></section><section><h3>业务运转与数据对应</h3><p>{ownActions.map(item => String(item.name || item.key || '未命名动作')).join('、') || '尚未定义动作'}；{ownFlows.length} 个编排。</p><p>{ownBindings.map(item => sourceName(item.sourceId)).join('、') || '尚未绑定来源'}。</p><p className="moo-object-muted">这些内容都属于“{selected.name}”的模型定义，可在上方标签中维护。</p><Button size="sm" variant="outline" onClick={openPrototype}>创建关联定义 · 原型参考</Button></section></div>
            </section> : <section role="tabpanel" id="moo-object-properties" aria-label="对象自身属性">
              <div className="moo-object-section-heading"><div><h2>自身属性</h2><p className="moo-object-muted">来源属性、平台维护属性和计算推导属性共同描述当前对象。</p></div><Button variant="primary" onClick={() => beginProperty()} disabled={readonly || busy}>新增属性</Button></div>
              {selected.properties.length ? <div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>属性</th><th>业务类型</th><th>来源</th><th>条件</th><th>操作</th></tr></thead><tbody>{selected.properties.map(property => <tr key={property.id}><td><strong>{property.name}</strong><small>{property.key}</small><p>{property.description}</p></td><td>{propertyTypeNames[property.type] || property.type}</td><td>{propertyOriginNames[property.origin] || property.origin}</td><td>{property.required ? '必填' : '可选'}</td><td><Button size="sm" disabled={readonly || busy} onClick={() => beginProperty(property)}>编辑</Button><Button size="sm" disabled={readonly || busy} onClick={() => requestDelete(property)}>删除</Button></td></tr>)}</tbody></table></div> : <div className="moo-object-empty"><h3>尚无自身属性</h3><p>新子对象不复制父对象属性，可按业务含义添加。</p></div>}
            </section>}
          </>}
        </div></div>
      </main>
    </div>
    </div>
    {snapshot && creation && <ObjectCreation key={creation.id} background={background} returnFocus={returnFocus.current} draft={creation} service={draftService} model={snapshot.model} sessionId={sessionId} onClose={() => { setCreation(null); setInbox(true); setDraftAttempt(value => value + 1); }} onComplete={result => { setSnapshot(result.snapshot); select(result.objectId); setTab('overview'); setCreation(null); setInbox(false); setDraftAttempt(value => value + 1); setNotice('本体对象已创建并保存至 Supabase。'); document.dispatchEvent(new CustomEvent('metaontoos-ontology-frontend-changed')); }} />}
    {inbox && !creation && <ObjectDraftInbox background={background} returnFocus={returnFocus.current} service={draftService} readonly={readonly} onClose={() => { setInbox(false); setDraftAttempt(value => value + 1); }} onCreate={() => { void startCreation(); }} onContinue={draft => { setCreation(draft); setInbox(false); }} onChanged={() => setDraftAttempt(value => value + 1)} />}
    {snapshot && !recovery && edit?.kind === 'object' && <ObjectEditor key={edit.value.id} value={edit.value} model={snapshot.model} isNew={edit.isNew} error={editError} busy={busy} onRecover={canRecover ? () => { void reviewLatest(); } : undefined} onChange={value => updateEdit({ ...edit, value })} onSave={() => { void commit('edit'); }} onCancel={cancelEdit} />}
    {snapshot && !recovery && edit?.kind === 'property' && <PropertyEditor key={edit.value.id} value={edit.value} model={snapshot.model} isNew={edit.isNew} error={editError} busy={busy} onRecover={canRecover ? () => { void reviewLatest(); } : undefined} onChange={value => updateEdit({ ...edit, value })} onSave={() => { void commit('edit'); }} onCancel={cancelEdit} />}
    {recovery && <EditRecoveryDialog recovery={recovery} onBack={() => setRecovery(null)} onAccept={() => acceptRecovery()} onCopy={recovery.missing && (recovery.edit.kind === 'object' || recovery.latest.model.working.objects.some(item => recovery.edit.kind === 'property' && item.id === recovery.edit.ownerId)) ? () => acceptRecovery(true) : undefined} />}
    {deleting && <Modal open title={deleting.kind === 'object' ? '删除对象' : '删除属性'} closeLabel="关闭删除核对" className="moo-ontology-dialog" onClose={() => { if (!busy) setDeleting(null); }}
      footer={<><Button disabled={busy} onClick={() => setDeleting(null)}>取消</Button><Button variant="primary" disabled={busy || readonly || deleting.dependencies.length > 0} onClick={() => { void commit('delete'); }}>确认删除</Button></>}>
      <p>核对“{deleting.name}”的当前引用与历史发布依赖。</p>{deleting.dependencies.length ? <><p className="moo-object-error">存在以下依赖，请先处理后再删除。</p><ul className="moo-object-dependencies">{deleting.dependencies.map((item, index) => <li key={index}>{item}</li>)}</ul></> : <p>当前草稿与历史定义未发现引用。确认后从 Supabase 工作区模型草稿移除。</p>}{formError && <p role="alert" className="moo-object-error">{formError}</p>}
    </Modal>}
  </section>;
}
