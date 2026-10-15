import type { ObjectCreationDraft, ObjectDraftService } from '../../contracts/object-drafts.ts';
export function inboxDrafts(drafts: ObjectCreationDraft[], tab: 'draft' | 'removed', query: string) {
  const normalized = query.trim().toLocaleLowerCase();
  return drafts
    .filter(item => item.status === tab && `${item.data.name} ${item.data.key}`.toLocaleLowerCase().includes(normalized))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
export async function changeInboxDraft(service: Partial<Pick<ObjectDraftService, 'remove' | 'restore'>>, draft: ObjectCreationDraft, action: 'remove' | 'restore'): Promise<ObjectCreationDraft> {
  if (draft.status !== (action === 'remove' ? 'draft' : 'removed')) throw new Error('草稿状态不允许此操作，请重新读取。');
  const operation = service[action]; if (!operation) throw new Error('草稿操作服务不可用。');
  const saved = await operation(draft.id, draft.revision);
  if (saved.id !== draft.id || saved.data.id !== draft.data.id || saved.status !== (action === 'remove' ? 'removed' : 'draft') || saved.revision <= draft.revision) throw new Error('草稿状态服务器读回不一致，请重新读取核对。');
  return saved;
}
