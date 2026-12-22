import { useCallback, useEffect, useState } from 'react';
import { orbitModelFromActiveOverview } from '../ontology-orbit-model.ts';
import type { OrbitModel } from '../ontology-orbit-model.ts';
import { liveOntologyLoader, liveOntologySnapshot, subscribeLiveOntology } from '../ontology-live-source.ts';

const ACTIVE_OVERVIEW_URL = '/metaontoos-platform/ontology-kernel-api/models/active-overview';
const LOADING_MESSAGE = '正在读取已发布的对象类型与关系…';
const UNAVAILABLE_MESSAGE = '已发布对象类型总览暂不可用；请检查网络或在本体中心核对发布状态后重试。';

const loadingModel = (): OrbitModel => ({
  status: 'loading', source: 'live', objects: [], relations: [], message: LOADING_MESSAGE,
});

const unavailableModel = (): OrbitModel => ({
  status: 'unavailable', source: 'live', objects: [], relations: [], message: UNAVAILABLE_MESSAGE,
});

function sameModel(left: OrbitModel, right: OrbitModel): boolean {
  return left.status === right.status
    && left.source === right.source
    && left.message === right.message
    && JSON.stringify(left.objects) === JSON.stringify(right.objects)
    && JSON.stringify(left.relations) === JSON.stringify(right.relations);
}

async function readActiveOverview(signal?: AbortSignal): Promise<OrbitModel> {
  const response = await fetch(ACTIVE_OVERVIEW_URL, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) throw new Error(`active-overview HTTP ${response.status}`);
  return orbitModelFromActiveOverview(await response.json());
}

export interface OntologyGraphState {
  model: OrbitModel;
  refreshing: boolean;
  updatedAt: number | null;
  reload: () => void;
}

/**
 * Live-only data feed for the formal home graph.
 *
 * It reuses the product's configured orbit loader (the same loader the old orbit
 * home used), refreshes on window focus, visibility and ontology change events,
 * and falls back to the same-origin active-overview endpoint when the page is
 * mounted without the host service wiring. Seed/localStorage models are never
 * used here, so an unavailable backend is shown honestly as an error state.
 */
export function useOntologyGraph(): OntologyGraphState {
  const [model, setModel] = useState<OrbitModel>(loadingModel);
  const [refreshing, setRefreshing] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const reload = useCallback(() => setRefreshToken(value => value + 1), []);

  useEffect(() => {
    let active = true;
    let abort: AbortController | null = null;
    let requestId = 0;
    const loader = liveOntologyLoader();
    const fetchLive = loader ?? readActiveOverview;

    const accept = (next: OrbitModel) => {
      if (!active) return;
      setModel(previous => (sameModel(previous, next) ? previous : next));
      setUpdatedAt(Date.now());
      setRefreshing(false);
    };

    const read = () => {
      if (!active) return;
      abort?.abort();
      abort = new AbortController();
      const signal = abort.signal;
      const ticket = ++requestId;
      setRefreshing(true);
      void fetchLive(signal).then(next => {
        if (!active || signal.aborted || ticket !== requestId) return;
        accept(next);
      }).catch(() => {
        if (!active || signal.aborted || ticket !== requestId) return;
        accept(unavailableModel());
        setUpdatedAt(null);
      });
    };

    const onPublished = () => {
      const snapshot = liveOntologySnapshot();
      if (snapshot) accept(snapshot);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') read();
    };

    const unsubscribe = subscribeLiveOntology(onPublished);
    window.addEventListener('focus', read);
    document.addEventListener('metaontoos-ontology-frontend-changed', read);
    document.addEventListener('visibilitychange', onVisibility);

    const initialSnapshot = liveOntologySnapshot();
    if (initialSnapshot) accept(initialSnapshot);
    read();

    return () => {
      active = false;
      abort?.abort();
      unsubscribe();
      window.removeEventListener('focus', read);
      document.removeEventListener('metaontoos-ontology-frontend-changed', read);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshToken]);

  return { model, refreshing, updatedAt, reload };
}
