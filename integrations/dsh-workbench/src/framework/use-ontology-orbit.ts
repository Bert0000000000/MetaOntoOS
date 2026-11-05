import { useEffect, useState } from 'react';
import { dashboardStorageKeys, loadDashboardModels } from './dashboard';
import { readOntologyOrbit } from './ontology-orbit-model';
import type { OrbitModel } from './ontology-orbit-model';
import { ONTOLOGY_STORAGE_KEY } from '../../../../frontend/packages/workbench/src/services/ontology-service';
import { liveOntologyLoader, liveOntologySnapshot, subscribeLiveOntology } from './ontology-live-source';

type LiveSnapshot = NonNullable<ReturnType<typeof liveOntologySnapshot>>;
export function useOntologyOrbit() {
  const [model,setModel]=useState<OrbitModel>({status:'loading',source:'seed',objects:[],relations:[],message:'正在读取本体模型…'});
  useEffect(()=>{
    const live = liveOntologyLoader();
    if (live) {
      let active = true, abort: AbortController | null = null;
      // The loader resolves the kernel active published model; the returned snapshot is authoritative
      // and the shared live source keeps other published snapshots for the same identity generation.
      const apply = (snapshot?: LiveSnapshot) => {
        const saved = snapshot ?? liveOntologySnapshot();
        if (!active || !saved) return;
        setModel(readOntologyOrbit({ getItem: key => key === dashboardStorageKeys.ontology ? JSON.stringify(saved.model) : null }));
      };
      const read = () => {
        abort?.abort(); abort = new AbortController(); const signal = abort.signal;
        void live(signal).then(snapshot => {
          if (!active || signal.aborted) return;
          apply(snapshot);
        }).catch(() => {
          if (active && !signal.aborted) setModel({ status: 'unavailable', source: 'saved', objects: [], relations: [], message: '内核已发布的 active 本体模型暂不可用；请在本体中心核对发布状态后重新进入或刷新。' });
        });
      };
      const unsubscribe = subscribeLiveOntology(apply);
      window.addEventListener('focus', read); document.addEventListener('metaontoos-ontology-frontend-changed', read);
      apply(); read();
      return () => { active = false; abort?.abort(); unsubscribe(); window.removeEventListener('focus', read); document.removeEventListener('metaontoos-ontology-frontend-changed', read); };
    }
    let active=true,signature='';
    let seed:(()=>unknown)|undefined;
    const read=()=>{
      if(!active)return;
      let next:OrbitModel;
      try {next=readOntologyOrbit(window.localStorage,seed);}
      catch {next=readOntologyOrbit({getItem(){throw Error('unavailable');}});}
      const encoded=JSON.stringify(next);
      if(encoded!==signature){signature=encoded;setModel(next);}
    };
    void loadDashboardModels().then(models=>{seed=models.ontology;read();});
    const changed=(event:StorageEvent)=>{if(event.key===null||event.key===dashboardStorageKeys.ontology||event.key===ONTOLOGY_STORAGE_KEY)read();};
    const visible=()=>{if(document.visibilityState==='visible')read();};
    window.addEventListener('storage',changed);window.addEventListener('focus',read);document.addEventListener('visibilitychange',visible);document.addEventListener('metaontoos-ontology-frontend-changed',read);
    return ()=>{active=false;window.removeEventListener('storage',changed);window.removeEventListener('focus',read);document.removeEventListener('visibilitychange',visible);document.removeEventListener('metaontoos-ontology-frontend-changed',read);};
  },[]);
  return model;
}
