import React, {useEffect, useId, useRef, useState} from 'react';
import type {DataAssetDetail, DataAssetStatus, DataAssetUpdate, DataService} from '../../contracts/data.ts';
import {Field, useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {dataStatus} from './DataAssetViews';

export function DataAssetEditor({service, detail, onSaved, onClose}: {
  service: DataService; detail: DataAssetDetail; onSaved: (detail: DataAssetDetail) => void; onClose: () => void;
}) {
  const {Button, Input, Modal} = useWorkbenchUI(), formId = useId();
  const [draft, setDraft] = useState<DataAssetUpdate>(() => ({revision: detail.asset.revision, name: detail.asset.name, description: detail.asset.description, status: detail.asset.status, category: detail.asset.category}));
  const [busy, setBusy] = useState(false), [checking, setChecking] = useState(false), [error, setError] = useState('');
  const [conflicted, setConflicted] = useState(false), [latest, setLatest] = useState<DataAssetDetail | null>(null), [forbidden, setForbidden] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [service, detail.asset.id]);
  function change<K extends keyof DataAssetUpdate>(key: K, value: DataAssetUpdate[K]) { setDraft(current => ({...current, [key]: value})); }
  async function save() {
    if (busy || checking || forbidden || !detail.canEdit || conflicted && (!latest || !latest.canEdit)) return;
    if (!draft.name.trim() || draft.name.trim().length > 120 || draft.description.length > 2000 || draft.category.length > 60) { setError('请填写 120 字以内的名称，说明最多 2000 字，分组最多 60 字。'); return; }
    request.current?.abort(); const abort = new AbortController(); request.current = abort;
    setBusy(true); setError('');
    try {
      const result = await service.save(detail.asset.id, {...draft, revision: latest?.asset.revision ?? draft.revision, name: draft.name.trim()}, abort.signal);
      if (!abort.signal.aborted) onSaved(result);
    } catch (reason) {
      if (abort.signal.aborted) return;
      const failure = reason as {status?: number; code?: string};
      if (failure.status === 409 && failure.code !== 'ASSET_DISABLED') { setConflicted(true); setLatest(null); setError('配置已被其他成员修改。当前输入已保留，请先核对最新配置。'); }
      else { setForbidden(failure.status === 401 || failure.status === 403); setError((reason instanceof Error ? reason.message : '资产配置保存失败。') + ' 当前输入已保留。'); }
    } finally { if (!abort.signal.aborted) setBusy(false); }
  }
  async function readLatest() {
    if (busy || checking) return;
    request.current?.abort(); const abort = new AbortController(); request.current = abort;
    setChecking(true);
    try {
      const result = await service.get(detail.asset.id, abort.signal);
      if (!abort.signal.aborted) { setLatest(result); setForbidden(!result.canEdit); setError(result.canEdit ? '最新配置已读取，当前输入仍保留。请核对后再次提交。' : '当前账号已没有完整配置权限，输入仍保留。'); }
    } catch (reason) { if (!abort.signal.aborted) setError((reason instanceof Error ? reason.message : '最新配置读取失败。') + ' 当前输入已保留。'); }
    finally { if (!abort.signal.aborted) setChecking(false); }
  }
  return <Modal open title="编辑资产配置" closeLabel="关闭资产配置" description="维护资产名称、说明与启停状态。保存成功后显示服务端确认的配置。" className="moo-data-modal" contentClassName="moo-data-modal-content" onClose={() => { if (!busy && !checking) onClose(); }}
    footer={<div className="moo-data-editor-actions"><Button disabled={busy || checking} onClick={onClose}>取消</Button>{conflicted && <Button disabled={busy || checking} onClick={() => void readLatest()}>{checking ? '正在核对…' : '核对最新配置'}</Button>}<Button type="submit" form={formId} variant="primary" disabled={busy || checking || forbidden || !detail.canEdit || conflicted && !latest}>{busy ? '正在保存…' : conflicted && latest ? '按最新配置重新提交' : '保存配置'}</Button></div>}>
    <form id={formId} className="moo-data-editor" onSubmit={event => { event.preventDefault(); void save(); }}>
      {error && <p role="alert" className="moo-data-error">{error}</p>}
      {latest && <section className="moo-data-latest"><h3>最新已保存配置</h3><dl><dt>名称</dt><dd>{latest.asset.name}</dd><dt>说明</dt><dd>{latest.asset.description || '尚未填写'}</dd><dt>分组</dt><dd>{latest.asset.category || '未分组'}</dd><dt>状态</dt><dd>{dataStatus(latest.asset.status)}</dd></dl><p>下方仍是你的输入，提交前请核对差异。</p></section>}
      <Field label="资产名称" hint="最多 120 字。"><Input data-modal-autofocus name="name" required maxLength={120} value={draft.name} disabled={busy} onChange={event => change('name', event.target.value)}/></Field>
      <Field label="资产说明" hint="最多 2000 字。"><textarea name="description" rows={5} maxLength={2000} value={draft.description} disabled={busy} onChange={event => change('description', event.target.value)}/></Field>
      <Field label="业务分组" hint="最多 60 字，用于目录归类；留空表示未分组。"><Input name="category" maxLength={60} value={draft.category} disabled={busy} onChange={event => change('category', event.target.value)}/></Field>
      <Field label="资产状态" hint="停用后暂停记录读取，来源与配置仍可查看。"><NativeSelect name="status" value={draft.status} disabled={busy} onChange={event => change('status', event.target.value as DataAssetStatus)}><option value="active">启用</option><option value="disabled">停用</option></NativeSelect></Field>
    </form>
  </Modal>;
}
