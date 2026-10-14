import { useEffect, useState } from 'react';
import { dashboardStorageKeys, loadDashboardModels } from './dashboard';
import { readOntologyOrbit } from './ontology-orbit-model';
import type { OrbitModel } from './ontology-orbit-model';

export function useOntologyOrbit() {
  const [model,setModel]=useState<OrbitModel>({status:'loading',source:'seed',objects:[],relations:[],message:'正在读取本体模型…'});
  useEffect(()=>{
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
    const changed=(event:StorageEvent)=>{if(event.key===null||event.key===dashboardStorageKeys.ontology)read();};
    const visible=()=>{if(document.visibilityState==='visible')read();};
    window.addEventListener('storage',changed);window.addEventListener('focus',read);document.addEventListener('visibilitychange',visible);
    return ()=>{active=false;window.removeEventListener('storage',changed);window.removeEventListener('focus',read);document.removeEventListener('visibilitychange',visible);};
  },[]);
  return model;
}
