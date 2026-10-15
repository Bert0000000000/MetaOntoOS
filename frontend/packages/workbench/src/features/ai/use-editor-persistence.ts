import {useEffect,useRef,useState} from 'react';
import type {AiResource} from '../../contracts/ai.ts';
import {methodEditStore} from './edit-session.ts';
import {createEditorPersistence,type AiEdit,type EditorPersistenceOptions} from './editor-persistence.ts';

export function useEditorPersistence<E extends AiEdit,R extends AiResource>(options:EditorPersistenceOptions<E,R>&{onDirty:(dirty:boolean)=>void;onEdit:(edit:E,dirty:boolean,committed:R|null,conflicted:boolean)=>void}){
 const [persistence]=useState(()=>createEditorPersistence(options)),[state,setState]=useState(persistence.snapshot),first=useRef<HTMLDivElement>(null);
 useEffect(()=>{persistence.activate();const unsubscribe=persistence.subscribe(setState);first.current?.querySelector('input')?.focus();const session=methodEditStore.get(options.service);if(session?.pending||session?.committed)void persistence.submit();return()=>{persistence.deactivate();unsubscribe();};},[persistence]);
 useEffect(()=>{options.onDirty(state.dirty);return()=>options.onDirty(false);},[state.dirty,options.onDirty]);
 useEffect(()=>{options.onEdit(state.edit,state.dirty,state.committed,state.conflicted);},[state.edit,state.dirty,state.committed,state.conflicted,options.onEdit]);
 useEffect(()=>{if(!state.dirty)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[state.dirty]);
 return {...state,first,setEdit:persistence.setEdit,submit:persistence.submit,compare:persistence.compare,adoptLatest:persistence.adoptLatest,isActive:persistence.isActive};
}
