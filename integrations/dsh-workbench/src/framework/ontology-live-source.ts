import type { OntologySnapshot } from '../../../../frontend/packages/workbench/src/contracts/ontology.ts';
type Loader = (signal?: AbortSignal) => Promise<OntologySnapshot>;
let loader: Loader | null = null;
let current: OntologySnapshot | null = null;
const listeners = new Set<() => void>();
export const liveOntologyLoader = () => loader;
export const liveOntologySnapshot = () => current;
export function configureLiveOntology(next: Loader) { loader = next; }
export function clearLiveOntology() { current = null; for (const listener of listeners) listener(); }
export function publishLiveOntology(snapshot: OntologySnapshot) {
  if (current && snapshot.revision < current.revision) return;
  if (current && current.revision === snapshot.revision && current.updatedAt === snapshot.updatedAt) return;
  current = snapshot; for (const listener of listeners) listener();
}
export function subscribeLiveOntology(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
