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

type Delete = { kind: 'object'; objectId: string; name: string; revision: number; dependencies: string[] } | { kind: 'property'; objectId: string; propertyId: string; name: string; revision: number; dependencies: string[] };
const copy = <T,>(value: T): T => structuredClone(value);
const errorText = (error: unknown) => error instanceof Error ? error.message : '操作未完成，请重试。';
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

export function OntologyPage({ service, sessionId = 'workspace', onOpenPrototype }: { service: OntologyService; sessionId?: string; onOpenPrototype: () => void }) {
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
  const active = useRef(true), writeAbort = useRef<AbortController | null>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; writeAbort.current?.abort(); }; }, []);
  useEffect(() => {
    const abort = new AbortController(); setLoading(true); setLoadError('');
    service.load(abort.signal).then(value => {
      if (abort.signal.aborted) return;
      setSnapshot(value); select(current => value.model.working.objects.some(item => item.id === current) ? current : value.model.working.objects[0]?.id || '');
    }).catch(error => { if (!abort.signal.aborted) { setSnapshot(null); setLoadError(errorText(error)); } }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [service, attempt]);
  useEffect(() => { try { window.sessionStorage.setItem(selectionKey, selectedId); } catch { /* Selection remains available in this page. */ } }, [selectionKey, selectedId]);
  const objects = snapshot?.model.working.objects || [];
  const selected = objects.find(item => item.id === selectedId);
  const options = useMemo(() => snapshot ? semanticOptions(snapshot.model) : [], [snapshot]);
  const readonly = mode === 'readonly';
  function updateEdit(next: Edit | null) {
    setEdit(next);
    try { if (next) window.sessionStorage.setItem(bufferKey, JSON.stringify(next)); else window.sessionStorage.removeItem(bufferKey); }
    catch { setNotice('未提交输入暂时只保留在此页面，浏览器未能保存编辑缓冲。'); }
  }
  function beginObject(value?: OntologyObject, parentId = '') {
    if (!snapshot || readonly || busy) return;
    setFormError('');
    updateEdit({ kind: 'object', value: value ? copy(value) : { id: `object-${crypto.randomUUID()}`, name: '', key: '', parentId, description: '', identifier: '', lifecycle: ['active', 'inactive'], semanticRefs: [], properties: [] }, base: value ? copy(value) : undefined, isNew: !value, revision: snapshot.revision });
  }
  function beginProperty(value?: OntologyProperty) {
    if (!snapshot || !selected || readonly || busy) return;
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
  function acceptRecovery(asNew = false) {
    if (!recovery) return;
    let next = copy(recovery.edit);
    if (asNew) {
      next.isNew = true; next.value.id = `${next.kind}-${crypto.randomUUID()}`;
      const keys = next.kind === 'object' ? recovery.latest.model.working.objects.map(item => item.key) : recovery.latest.model.working.objects.find(item => next.kind === 'property' && item.id === next.ownerId)?.properties.map(item => item.key) || [];
      const original = `${next.value.key}_copy`; let key = original, index = 1; while (keys.includes(key)) key = `${original}_${++index}`; next.value.key = key;
      if (next.kind === 'object') next.value.properties = [];
    }
    setSnapshot(recovery.latest); updateEdit(next); setRecovery(null); setFormError('');
  }
  function requestDelete(property?: OntologyProperty) {
    if (!snapshot || !selected || readonly || busy) return;
    setFormError('');
    setDeleting(property ? { kind: 'property', objectId: selected.id, propertyId: property.id, name: property.name, revision: snapshot.revision, dependencies: propertyDependencies(snapshot.model, selected.id, property.id) }
      : { kind: 'object', objectId: selected.id, name: selected.name, revision: snapshot.revision, dependencies: objectDependencies(snapshot.model, selected.id) });
  }
  async function commit(action: 'edit' | 'delete' | 'import') {
    if (!snapshot || readonly || busy) return;
    const model = copy(snapshot.model), editing = edit, removal = deleting;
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
      setSnapshot(saved); select(nextId); updateEdit(null); setDeleting(null);
      setNotice(action === 'import' ? '已将原型工作副本导入独立 Mock；原型保存与历史内容仍保留。' : action === 'delete' ? '模拟删除已保存到本地草稿。' : '模拟草稿已保存，可刷新读回。');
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
  return <section className="moo-ontology" data-testid="ontology-frontend" data-metaontoos-main="ONTO" data-metaontoos-editing={Boolean(edit || deleting) ? 'true' : 'false'}>
    <header className="moo-object-topbar">
      <nav aria-label="面包屑"><span>本体中心</span><span aria-hidden="true">/</span><span>对象目录</span>{selected && <><span aria-hidden="true">/</span><strong title={path.join(' / ')}>{selected.name}</strong></>}</nav>
      <span className="moo-object-preview">前端开发 · 示例数据</span>
      <Button size="sm" onClick={onOpenPrototype} disabled={busy}>原型参考</Button>
    </header>
    <div className="moo-object-workspace">
      <aside className="moo-object-sidebar">
        <div className="moo-object-sidebar-heading"><h2>对象目录</h2><span>{objects.length}</span></div>
        <Input placeholder="搜索对象名称或编码" aria-label="搜索对象" value={query} onChange={event => setQuery(event.target.value)} />
        <ObjectTree objects={objects} selectedId={selectedId} query={query} onSelect={id => { select(id); setTab('overview'); }} />
        <Button variant="outline" onClick={() => beginObject()} disabled={readonly || loading || busy || !snapshot}>新建对象</Button>
        <p className="moo-object-sidebar-note">组织层级仅用于归属。属性与动作由各对象分别定义。</p>
      </aside>
      <main className="moo-object-content" data-metaontoos-scroll="ontology">
        <div className="moo-object-toolbar">
          <label>编辑模式<select aria-label="编辑模式" value={mode} disabled={Boolean(edit || deleting)} onChange={event => setMode(event.target.value as 'editor' | 'readonly')}><option value="editor">编辑示例</option><option value="readonly">只读示例</option></select></label>
          <Button size="sm" onClick={() => { setAttempt(value => value + 1); setNotice(''); }} disabled={busy}>刷新目录</Button>
          <Button size="sm" disabled={readonly || busy || !snapshot || snapshot.revision > 0} title={snapshot && snapshot.revision > 0 ? '已有前端保存内容，保留当前草稿；原型导入仅用于首次迁移。' : '将原型保存内容复制到独立 Mock，原保存保留。'} onClick={() => { void commit('import'); }}>导入原型工作副本</Button>
          {snapshot && <span className="moo-object-muted">{snapshot.source === 'seed' ? '初始示例' : '本地 Mock'} · 修订 {snapshot.revision}</span>}
        </div>
        {notice && <p className="moo-object-notice" role="status">{notice}</p>}
        {loading ? <div className="moo-object-empty" aria-busy="true"><p>正在读取对象目录…</p></div> : loadError ? <div className="moo-object-empty"><p role="alert" className="moo-object-error">{loadError}</p><Button onClick={() => setAttempt(value => value + 1)}>重新读取</Button></div>
          : !selected ? <div className="moo-object-empty"><h1>创建第一个业务对象</h1><p>从对象的业务含义、标识与自身属性开始建立本体。</p><Button variant="primary" disabled={readonly} onClick={() => beginObject()}>创建对象</Button></div> : <>
            <div className="moo-object-title"><div><p className="moo-object-eyebrow">{path.length > 1 ? path.slice(0, -1).join(' / ') : '根对象'}</p><h1>{selected.name}</h1><p className="moo-object-muted">{selected.key}<span className="moo-object-draft">模型草稿</span></p></div>
              <div className="moo-object-actions"><Button onClick={() => beginObject(undefined, selected.id)} disabled={readonly || busy}>新建子对象</Button><Button variant="outline" onClick={() => beginObject(selected)} disabled={readonly || busy}>编辑对象</Button><Button onClick={() => requestDelete()} disabled={readonly || busy}>删除对象</Button></div>
            </div>
            <div role="tablist" aria-label="对象定义" className="moo-object-tabs"><button role="tab" type="button" aria-selected={tab === 'overview'} aria-controls="moo-object-overview" onClick={() => setTab('overview')}>概览</button><button role="tab" type="button" aria-selected={tab === 'properties'} aria-controls="moo-object-properties" onClick={() => setTab('properties')}>属性 {selected.properties.length}</button></div>
            {tab === 'overview' ? <section role="tabpanel" id="moo-object-overview" className="moo-object-overview" aria-label="对象概览">
              <article className="moo-object-card"><h2>业务定义</h2><dl><dt>业务说明</dt><dd>{selected.description || '尚未填写业务说明'}</dd><dt>业务标识</dt><dd>{selected.identifier || '尚未填写'}</dd><dt>组织路径</dt><dd>{path.join(' / ')}</dd><dt>业务示例</dt><dd>{String(selected.example || '尚未填写业务示例')}</dd></dl></article>
              <article className="moo-object-card"><h2>生命周期与语义</h2><p className="moo-object-muted">定义用于表达业务含义，当前为模型草稿。</p><h3>生命周期状态</h3><div className="moo-object-tags">{selected.lifecycle.length ? selected.lifecycle.map(value => <span className="moo-object-tag" key={value}>{value}</span>) : <span className="moo-object-muted">未定义状态</span>}</div><h3>固定版本语义</h3><div className="moo-object-tags">{selected.semanticRefs.length ? selected.semanticRefs.map(ref => <span className="moo-object-tag" key={`${ref.semanticId}@${ref.version}`}>{options.find(option => option.id === ref.semanticId && option.version === ref.version)?.label || `${ref.semanticId} · v${ref.version}`}</span>) : <span className="moo-object-muted">未关联语义</span>}</div></article>
              <article className="moo-object-card moo-object-span"><h2>对象相关定义</h2><p>本轮开发对象目录与自身属性。关系、来源绑定、规则、动作、语义和版本继续在原型参考中查看。</p><Button size="sm" onClick={onOpenPrototype}>查看相关原型</Button></article>
            </section> : <section role="tabpanel" id="moo-object-properties" aria-label="对象自身属性">
              <div className="moo-object-section-heading"><div><h2>自身属性</h2><p className="moo-object-muted">来源属性、平台维护属性和计算推导属性共同描述当前对象。</p></div><Button variant="primary" onClick={() => beginProperty()} disabled={readonly || busy}>新增属性</Button></div>
              {selected.properties.length ? <div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>属性</th><th>业务类型</th><th>来源</th><th>条件</th><th>操作</th></tr></thead><tbody>{selected.properties.map(property => <tr key={property.id}><td><strong>{property.name}</strong><small>{property.key}</small><p>{property.description}</p></td><td>{propertyTypeNames[property.type] || property.type}</td><td>{propertyOriginNames[property.origin] || property.origin}</td><td>{property.required ? '必填' : '可选'}</td><td><Button size="sm" disabled={readonly || busy} onClick={() => beginProperty(property)}>编辑</Button><Button size="sm" disabled={readonly || busy} onClick={() => requestDelete(property)}>删除</Button></td></tr>)}</tbody></table></div> : <div className="moo-object-empty"><h3>尚无自身属性</h3><p>新子对象不复制父对象属性，可按业务含义添加。</p></div>}
            </section>}
          </>}
      </main>
    </div>
    {snapshot && !recovery && edit?.kind === 'object' && <ObjectEditor key={edit.value.id} value={edit.value} model={snapshot.model} isNew={edit.isNew} error={editError} busy={busy} onRecover={canRecover ? () => { void reviewLatest(); } : undefined} onChange={value => updateEdit({ ...edit, value })} onSave={() => { void commit('edit'); }} onCancel={cancelEdit} />}
    {snapshot && !recovery && edit?.kind === 'property' && <PropertyEditor key={edit.value.id} value={edit.value} model={snapshot.model} isNew={edit.isNew} error={editError} busy={busy} onRecover={canRecover ? () => { void reviewLatest(); } : undefined} onChange={value => updateEdit({ ...edit, value })} onSave={() => { void commit('edit'); }} onCancel={cancelEdit} />}
    {recovery && <EditRecoveryDialog recovery={recovery} onBack={() => setRecovery(null)} onAccept={() => acceptRecovery()} onCopy={recovery.missing && (recovery.edit.kind === 'object' || recovery.latest.model.working.objects.some(item => recovery.edit.kind === 'property' && item.id === recovery.edit.ownerId)) ? () => acceptRecovery(true) : undefined} />}
    {deleting && <Modal open title={deleting.kind === 'object' ? '删除对象' : '删除属性'} closeLabel="关闭删除核对" className="moo-ontology-dialog" onClose={() => { if (!busy) setDeleting(null); }}
      footer={<><Button disabled={busy} onClick={() => setDeleting(null)}>取消</Button><Button variant="primary" disabled={busy || readonly || deleting.dependencies.length > 0} onClick={() => { void commit('delete'); }}>确认模拟删除</Button></>}>
      <p>核对“{deleting.name}”的当前引用与历史发布依赖。</p>{deleting.dependencies.length ? <><p className="moo-object-error">存在以下依赖，请先处理后再删除。</p><ul className="moo-object-dependencies">{deleting.dependencies.map((item, index) => <li key={index}>{item}</li>)}</ul></> : <p>当前草稿与历史定义未发现引用。确认后从本地模型草稿移除。</p>}{formError && <p role="alert" className="moo-object-error">{formError}</p>}
    </Modal>}
  </section>;
}
