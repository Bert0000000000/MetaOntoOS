import React, { useEffect, useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { ObjectCreationDraft, ObjectDraftService } from '../../contracts/object-drafts.ts';
import { OBJECT_CREATION_STEPS } from '../../contracts/object-drafts';
import { useWorkbenchUI } from '../../ui/WorkbenchUI';
import { inboxDrafts, changeInboxDraft } from './object-draft-inbox';
import { useBusinessModal } from './use-business-modal';
import { useDialogTopLayer } from './use-dialog-top-layer';

export function ObjectDraftInbox({ service, readonly, onClose, onCreate, onContinue, onChanged, background, returnFocus }: { service: ObjectDraftService; readonly: boolean; onClose: () => void; onCreate: () => void; onContinue: (draft: ObjectCreationDraft) => void; onChanged: () => void; background: RefObject<HTMLElement>; returnFocus: HTMLElement | null }) {
  const { Button, Input } = useWorkbenchUI();
  const [drafts, setDrafts] = useState<ObjectCreationDraft[]>([]), [tab, setTab] = useState<'draft' | 'removed'>('draft'), [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [attempt, setAttempt] = useState(0), [busy, setBusy] = useState('');
  const dialog = useRef<HTMLDialogElement>(null), titleId = useId();
  useBusinessModal(dialog, background, returnFocus, () => { if (!busy) onClose(); });
  useDialogTopLayer(dialog);
  useEffect(() => { const abort = new AbortController(); setLoading(true); setError(''); service.list(abort.signal).then(value => { if (!abort.signal.aborted) setDrafts(value); }).catch(cause => { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : '草稿箱读取失败'); }).finally(() => { if (!abort.signal.aborted) setLoading(false); }); return () => abort.abort(); }, [service, attempt]);
  async function mutate(draft: ObjectCreationDraft) { if (busy || readonly) return; setBusy(draft.id); setError(''); try { const saved = await changeInboxDraft(service, draft, tab === 'draft' ? 'remove' : 'restore'); setDrafts(current => current.map(item => item.id === saved.id ? saved : item)); onChanged(); } catch (cause) { setError(cause instanceof Error ? cause.message : '操作未完成，请重新读取后核对。'); } finally { setBusy(''); } }
  const visible = inboxDrafts(drafts, tab, query);
  return <dialog ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className="moo-object-fullscreen" data-testid="object-draft-inbox" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}><header className="moo-flow-header"><div><p className="moo-object-eyebrow">本体中心</p><h1 id={titleId}>本体对象创建草稿箱</h1><p>继续未完成的对象创建，已移除的草稿可以恢复。</p></div><Button aria-label="关闭草稿箱" disabled={Boolean(busy)} onClick={onClose}>×</Button></header>
    <div className="moo-flow-body moo-inbox-body"><div className="moo-inbox-toolbar"><div role="tablist" aria-label="创建草稿状态"><Button role="tab" aria-selected={tab === 'draft'} variant={tab === 'draft' ? 'primary' : 'outline'} onClick={() => setTab('draft')}>待完成 ({drafts.filter(item => item.status === 'draft').length})</Button><Button role="tab" aria-selected={tab === 'removed'} variant={tab === 'removed' ? 'primary' : 'outline'} onClick={() => setTab('removed')}>已移除 ({drafts.filter(item => item.status === 'removed').length})</Button></div><Button variant="primary" disabled={readonly || Boolean(busy) || loading} onClick={onCreate}>+ 创建本体对象</Button></div>
      <Input aria-label="搜索对象名称或标识" placeholder="搜索对象名称或标识" value={query} onChange={event => setQuery(event.target.value)} />
      {readonly && <p className="moo-object-notice">当前为只读模式，创建、继续、移除和恢复操作不可用。</p>}
      {error && <div role="alert" className="moo-object-notice"><p className="moo-object-error">{error}</p><Button onClick={() => setAttempt(value => value + 1)} disabled={Boolean(busy)}>重新读取草稿箱</Button></div>}
      {loading ? <div className="moo-object-empty" aria-busy="true">正在读取创建草稿…</div> : visible.length ? <div className="moo-draft-cards">{visible.map(draft => <article key={draft.id} data-draft-id={draft.id} className="moo-draft-card"><div><h2>{draft.data.name || '未命名本体对象'} <span className="moo-object-tag">{tab === 'draft' ? '创建草稿' : '已移除'}</span></h2><p>{draft.data.key || '尚未填写对象标识'} · 第{['一', '二', '三', '四'][draft.step - 1]}步 / {OBJECT_CREATION_STEPS[draft.step - 1]}</p><small>保存时间：{new Date(draft.updatedAt).toLocaleString('zh-CN', { hour12: false })}</small></div><div className="moo-object-actions">{tab === 'draft' && <Button variant="primary" disabled={readonly || Boolean(busy)} onClick={() => onContinue(draft)}>继续创建</Button>}<Button variant="outline" disabled={readonly || Boolean(busy)} onClick={() => { void mutate(draft); }}>{busy === draft.id ? '正在处理…' : tab === 'draft' ? '移出草稿箱' : '恢复草稿'}</Button></div></article>)}</div> : !error && <div className="moo-object-empty"><h2>{query ? '没有匹配的草稿' : tab === 'draft' ? '暂无待完成的创建草稿' : '暂无已移除的草稿'}</h2><p>{tab === 'draft' ? '创建本体对象后可在这里继续填写。' : '移出的草稿会保留在这里，恢复后继续原创建流程。'}</p></div>}
    </div><footer className="moo-flow-footer"><p>未完成的对象保存在草稿箱，完成后加入对象目录。</p><Button variant="outline" disabled={Boolean(busy)} onClick={onClose}>关闭草稿箱</Button></footer>
  </dialog>;
}
