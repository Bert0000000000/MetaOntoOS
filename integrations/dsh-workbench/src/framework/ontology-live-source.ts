import type { OrbitModel } from './ontology-orbit-model.ts';
type Loader = (signal?: AbortSignal) => Promise<OrbitModel>;
let loader: Loader | null = null;
let current: OrbitModel | null = null;
const listeners = new Set<() => void>();
export const liveOntologyLoader = () => loader;
export const liveOntologySnapshot = () => current;
export function configureLiveOntology(next: Loader) { loader = next; }
export function clearLiveOntology() { current = null; for (const listener of listeners) listener(); }
export function publishLiveOntology(model: OrbitModel) { current = model; for (const listener of listeners) listener(); }
export function subscribeLiveOntology(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
