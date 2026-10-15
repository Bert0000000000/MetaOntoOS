import type { OntologyObject } from '../../contracts/ontology.ts';
import type { ObjectCreationDraft, ObjectDraftService } from '../../contracts/object-drafts.ts';
export type SaveStatus = 'saved' | 'pending' | 'saving' | 'error' | 'conflict';
export interface DraftQueueState { draft: ObjectCreationDraft; data: OntologyObject; status: SaveStatus; error: string }
export function creationStepError(value: OntologyObject, step: number): string {
  if (step === 1 && (!value.name.trim() || !value.key.trim())) return '请填写对象名称和唯一对象标识。';
  if (step === 2 && !value.identifier.trim()) return '请填写对象身份说明。';
  return '';
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  return value;
}
export class DraftSaveQueue {
  state: DraftQueueState;
  private service: Pick<ObjectDraftService, 'save'> & Partial<Pick<ObjectDraftService, 'copy'>>;
  private running: Promise<void> | null = null;
  private version = 0;
  private savedVersion = 0;
  onChange: (() => void) | undefined;
  constructor(draft: ObjectCreationDraft, service: Pick<ObjectDraftService, 'save'> & Partial<Pick<ObjectDraftService, 'copy'>>) { this.service = service; this.state = { draft, data: structuredClone(draft.data), status: 'saved', error: '' }; }
  private emit() { this.onChange?.(); }
  update(data: OntologyObject) { this.state.data = structuredClone(data); this.version++; if (this.state.status !== 'conflict' && this.state.status !== 'error') this.state.status = 'pending'; this.emit(); }
  private async drain() {
    while (this.savedVersion < this.version) {
      const version = this.version, data = structuredClone(this.state.data);
      await this.save(data); this.savedVersion = version;
    }
    this.state.status = 'saved'; this.emit();
  }
  async flush(): Promise<void> {
    if (this.state.status === 'conflict' || this.state.status === 'error') throw new Error(this.state.error);
    if (this.running) return this.running;
    this.running = this.drain();
    try { await this.running; } finally { this.running = null; }
  }
  private async save(data: OntologyObject, step?: number) {
    this.state.status = 'saving'; this.emit();
    try {
      const saved = await this.service.save(this.state.draft.id, { data, revision: this.state.draft.revision, ...(step === undefined ? {} : { step }) });
      if (JSON.stringify(canonical(saved.data)) !== JSON.stringify(canonical(data)) || (step !== undefined && saved.step !== step)) throw new Error('服务器读回与当前输入不一致，输入已保留。');
      this.state.draft = saved;
    } catch (error) {
      this.state.status = error && typeof error === 'object' && 'status' in error && error.status === 409 ? 'conflict' : 'error';
      this.state.error = error instanceof Error ? error.message : '保存未完成，输入已保留。'; this.emit(); throw error;
    }
  }
  async goTo(step: number) {
    await this.flush();
    const work = async () => { await this.save(structuredClone(this.state.data), step); await this.drain(); };
    this.running = work();
    try { await this.running; } finally { this.running = null; }
  }
  async retry() { if (this.state.status === 'conflict') throw new Error(this.state.error); this.state.status = 'pending'; this.state.error = ''; await this.flush(); }
  async copyAsNew() {
    if (!this.service.copy) throw new Error('当前服务不支持复制草稿。');
    if (this.running) { try { await this.running; } catch { /* Retain conflict input. */ } }
    const version = this.version, input = structuredClone(this.state.data), original = this.state.draft;
    const work = async () => {
      this.state.status = 'saving'; this.emit();
      try {
        const draft = await this.service.copy!(input);
        if (draft.status !== 'draft' || draft.step !== 1 || draft.maxStep !== 1 || draft.completionRequested
          || typeof draft.id !== 'string' || !draft.id.trim() || draft.id === original.id
          || typeof draft.data.id !== 'string' || !draft.data.id.trim() || draft.data.id === input.id
          || JSON.stringify(canonical({ ...draft.data, id: input.id })) !== JSON.stringify(canonical(input))) {
          throw new Error('复制结果服务器读回不一致，当前输入已保留。请核对草稿箱后再继续。');
        }
        this.state.draft = draft;
        this.state.data = this.version === version ? structuredClone(draft.data) : { ...this.state.data, id: draft.data.id };
        this.savedVersion = version; this.state.status = this.version === version ? 'saved' : 'pending'; this.state.error = ''; this.emit();
      } catch (error) {
        this.state.status = 'error'; this.state.error = error instanceof Error ? error.message : '复制未完成，当前输入已保留。'; this.emit(); throw error;
      }
    };
    this.running = work();
    try { await this.running; } finally { this.running = null; }
  }
}
