import { useEffect, useState } from 'react';
import type { ObjectCreationDraft, ObjectDraftService } from '../../contracts/object-drafts.ts';
import { DraftSaveQueue } from './object-creation';

export function useObjectCreation(draft: ObjectCreationDraft, service: ObjectDraftService, sessionId: string) {
  const key = `metaontoos-object-unsent:${encodeURIComponent(sessionId)}:${draft.id}`;
  const [queue] = useState(() => {
    const queue = new DraftSaveQueue(draft, service);
    try {
      const raw = window.sessionStorage.getItem(key);
      if (raw) {
        const buffer = JSON.parse(raw);
        if (buffer.data?.id === draft.data.id && Number.isInteger(buffer.revision) && draft.status === 'draft') {
          queue.state.draft = { ...draft, revision: buffer.revision };
          queue.update(buffer.data);
        }
      }
    } catch { /* Server state remains available. */ }
    return queue;
  });
  const [state, setState] = useState({ ...queue.state });
  useEffect(() => {
    queue.onChange = () => {
      setState({ ...queue.state });
      try {
        const currentKey = `metaontoos-object-unsent:${encodeURIComponent(sessionId)}:${queue.state.draft.id}`;
        if (currentKey !== key) window.sessionStorage.removeItem(key);
        if (queue.state.status === 'saved') window.sessionStorage.removeItem(currentKey);
        else window.sessionStorage.setItem(currentKey, JSON.stringify({ revision: queue.state.draft.revision, data: queue.state.data }));
      } catch { /* Visible inputs remain in memory. */ }
    };
    return () => { queue.onChange = undefined; };
  }, [queue, key, sessionId]);
  useEffect(() => {
    if (state.status !== 'pending') return;
    const timer = window.setTimeout(() => { void queue.flush().catch(() => {}); }, 450);
    return () => window.clearTimeout(timer);
  }, [state.data, state.status, queue]);
  useEffect(() => {
    const protect = (event: BeforeUnloadEvent) => { if (queue.state.status !== 'saved') { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [queue]);
  return { state, queue };
}
