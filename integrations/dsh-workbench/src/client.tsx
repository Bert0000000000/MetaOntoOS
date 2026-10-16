import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client';
import type {} from '@deepseek-ai/dsh-client-ui-layout/client';
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import type {} from '@deepseek-ai/dsh-client-ui-session/client';
import type {} from '@deepseek-ai/dsh-client-ui-settings/client';
import type {} from '@deepseek-ai/dsh-client-ui-settings-models/client';
import {bindRecognitionSession,observeRecognitionNavigation} from './recognition-navigation.mjs';
import { apply as applyWorkbench, inject as workbenchInject } from './client.mjs';
import { AuthGate } from './framework/AuthGate';
import type { PlatformConfig, PlatformIdentity } from './framework/auth';
import { HomePage } from './framework/HomePage';
import { WebsitePanel } from './framework/WebsitePanel';
import { useLoginBarrier } from './framework/use-login-barrier';
import frameworkStyles from './framework/login.css';
import homeStyles from './framework/home.css';
import websitePanelStyles from './framework/website-panel.css';
import personalSettingsStyles from './framework/personal-settings.css';
import { registerPlatformTheme } from './framework/theme';
import { PlatformIcon } from './icons.mjs';
import { WorkbenchUIProvider } from '../../../frontend/packages/workbench/src/ui/WorkbenchUI';
import { OntologyPage } from '../../../frontend/packages/workbench/src/features/ontology/OntologyPage';
import { createHttpOntologyServices } from '../../../frontend/packages/workbench/src/services/http-ontology-service';
import { clearLiveOntology, configureLiveOntology, publishLiveOntology } from './framework/ontology-live-source';
import { accountSessionId, clearAccountEditBuffers, createIdentityFetch, platformIdentityKey } from './framework/auth-client';
import {createHttpRecognitionService} from '../../../frontend/packages/workbench/src/services/http-recognition-service';
import recognitionStyles from '../../../frontend/packages/workbench/src/features/ontology/recognition/recognition.css';
import ontologyStyles from '../../../frontend/packages/workbench/src/features/ontology/ontology.css';
import {SharedPage} from '../../../frontend/packages/workbench/src/features/shared/SharedPage';
import {createHttpSharedService} from '../../../frontend/packages/workbench/src/services/http-shared-service';
import {AiHubPage} from '../../../frontend/packages/workbench/src/features/ai/AiHubPage';
import {createEmployeeRuntimeDirectory} from './employee-runtime-directory';
import {createHttpAiService} from '../../../frontend/packages/workbench/src/services/http-ai-service';
import aiStyles from '../../../frontend/packages/workbench/src/features/ai/ai.css';
import employeeStyles from '../../../frontend/packages/workbench/src/features/ai/employees/employee.css';
import sharedStyles from '../../../frontend/packages/workbench/src/features/shared/shared.css';

export const inject = [...workbenchInject, 'theme','uiSession','remote','remote.session'];
const HOME = 'metaontoos-home' as MainPanelId;
const WEBSITE = 'metaontoos-website' as MainPanelId;

export function apply(ctx: Context) {
  registerPlatformTheme(ctx);
  const style = document.createElement('style');
  style.dataset.metaontoosFramework = 'true';
  style.textContent = frameworkStyles + '\n' + homeStyles + '\n' + websitePanelStyles + '\n' + personalSettingsStyles + '\n' + ontologyStyles + '\n' + sharedStyles + '\n' + recognitionStyles + '\n' + aiStyles + '\n' + employeeStyles;
  ctx.effect(() => { document.head.appendChild(style); return () => style.remove(); });

  let identity: PlatformIdentity | null = null;
  let recognitionBinding: {update:()=>void;dispose:()=>void}|undefined;
  let generation = 0, accountMode = false;
  let launchPersonalSettings:(()=>void)|undefined;
  function services() {
    const current = generation;
    const fetch = createIdentityFetch(() => identity, globalThis.fetch.bind(globalThis), () => generation === current);
    return { ai:createHttpAiService({fetch}), employeeRuntime:createEmployeeRuntimeDirectory({catalog:()=>ctx.remote.session.modelCatalog(),current:()=>generation===current,openSettings:()=>{if(!launchPersonalSettings)throw Error('个人设置尚未准备好，请稍后重试。');launchPersonalSettings();}}), recognition:createHttpRecognitionService({fetch}), ontology: createHttpOntologyServices({ fetch, onSnapshot: snapshot => { if (generation === current) publishLiveOntology(snapshot); } }), shared: createHttpSharedService({ fetch }) };
  }
  let currentServices = services();
  let ontologyServices = currentServices.ontology, sharedService = currentServices.shared;
  configureLiveOntology(signal => ontologyServices.ontology.load(signal));
  let signOut: () => Promise<void> = async () => {};
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  const useIdentity = () => useSyncExternalStore(subscribe, () => identity);
  const updateIdentity = (next: PlatformIdentity | null) => {
    if (platformIdentityKey(identity) === platformIdentityKey(next) && identity?.label === next?.label && identity?.email === next?.email && identity?.expiresAt === next?.expiresAt) return;
    if (platformIdentityKey(identity) !== platformIdentityKey(next)) {
      if (identity?.id) { try { clearAccountEditBuffers(window.sessionStorage, identity); } catch { /* Identity still ends without storage. */ } }
      generation++;
      clearLiveOntology();
      currentServices = services(); ontologyServices = currentServices.ontology; sharedService = currentServices.shared;
    }
    identity = next;
    recognitionBinding?.update();
    for (const listener of listeners) listener();
  };
  ctx.effect(()=>{
    recognitionBinding=bindRecognitionSession({source:ctx.uiSession.adapter.current,identityKey:()=>identity?platformIdentityKey(identity):undefined,fetch:globalThis.fetch.bind(globalThis),onState:state=>window.dispatchEvent(new CustomEvent('metaontoos-recognition-binding',{detail:state}))});
    return ()=>{recognitionBinding?.dispose();recognitionBinding=undefined;};
  });
  function IdentityBridge({ user, exit }: { user: PlatformIdentity; exit: () => Promise<void> }) {
    useEffect(() => {
      signOut = exit;
      updateIdentity(user);
    }, [user.id, user.principalId, user.label, user.email, user.expiresAt, user.isPreview, exit]);
    useEffect(() => () => { updateIdentity(null); }, []);
    return null;
  }
  function LoginLayer() {
    const barrierRef = useRef<HTMLDialogElement>(null);
    const currentIdentity = useIdentity();
    const [config, setConfig] = useState<PlatformConfig | null>(null);
    const [error, setError] = useState(false);
    const [attempt, retry] = useState(0);
    useLoginBarrier(barrierRef, !currentIdentity);
    useEffect(() => {
      const abort = new AbortController();
      setError(false);
      fetch('/metaontoos-platform/config', { credentials: 'same-origin', signal: abort.signal })
        .then(response => { if (!response.ok) throw new Error('Configuration unavailable'); return response.json(); })
        .then((value: PlatformConfig) => { if (!abort.signal.aborted) { accountMode = value.authMode === 'account'; setConfig(value); } })
        .catch(() => { if (!abort.signal.aborted) setError(true); });
      return () => abort.abort();
    }, [attempt]);
    return <dialog ref={barrierRef} tabIndex={-1} className="moo-auth-layer" aria-label="平台登录与配置" onCancel={event => event.preventDefault()}>
      {!config ? <div tabIndex={-1} className="mp-login mp-login--loading" role="dialog" aria-modal="true" aria-label="平台登录">
      <div className="moo-config-loading"><strong>MetaOntoOS</strong><p role="status">{error ? '无法加载平台配置，请重试。' : '正在准备工作台…'}</p>{error && <button type="button" onClick={() => retry(attempt + 1)}>重新加载</button>}</div>
      </div> : <AuthGate config={config}>{(user, exit) => <IdentityBridge user={user} exit={exit} />}</AuthGate>}
    </dialog>;
  }
  function PlatformHome() {
    const user = useIdentity();
    if (!user) return <div aria-busy="true" />;
    return <HomePage key={platformIdentityKey(user)} identityLabel={user?.label || '正在准备…'} isPreview={user?.isPreview ?? false}
      onOpenCenter={id => ctx.layout.selectPanel(`metaontoos-center-${id}` as MainPanelId)}
      onOpenConversation={() => ctx.layout.selectPanel(null)} onSignOut={() => { void signOut(); }} />;
  }
  function PlatformOntology({ sessionId }: { sessionId?: string }) {
    const user = useIdentity();
    if (!user) return <div aria-busy="true" />;
    return <WorkbenchUIProvider value={{ Button, Input, Modal, Icon: PlatformIcon }}>
      <OntologyPage key={platformIdentityKey(user)} service={ontologyServices.ontology} draftService={ontologyServices.drafts} modeling={ontologyServices.modeling} recognition={currentServices.recognition} sessionId={accountSessionId(user, sessionId)} />
    </WorkbenchUIProvider>;
  }
  function PlatformAi(){const user=useIdentity();if(!user)return <div aria-busy="true"/>;return <WorkbenchUIProvider value={{Button,Input,Modal,Icon:PlatformIcon}}><AiHubPage key={platformIdentityKey(user)} service={currentServices.ai} runtime={currentServices.employeeRuntime}/></WorkbenchUIProvider>;}
  function PlatformShared(){const user=useIdentity();if(!user)return <div aria-busy="true"/>;return <WorkbenchUIProvider value={{Button,Input,Modal,Icon:PlatformIcon}}><SharedPage key={platformIdentityKey(user)} service={sharedService} authMode={accountMode?'account':undefined}/></WorkbenchUIProvider>;}
  function PlatformWebsite(){const user=useIdentity();return user?<WebsitePanel onOpenWorkbench={()=>ctx.layout.selectPanel(HOME)}/>:null;}
  function PersonalSettingsLauncher({wide,settingsOpen,openSettings}:{wide:boolean;settingsOpen:boolean;openSettings:()=>void}) {
    useEffect(()=>{launchPersonalSettings=openSettings;return()=>{if(launchPersonalSettings===openSettings)launchPersonalSettings=undefined;};},[openSettings]);
    useEffect(()=>{if(window.location.hash==='#personal-settings'){openSettings();window.history.replaceState(null,'',window.location.pathname+window.location.search);}},[openSettings]);
    return <button type="button" className="moo-sidebar-footer-action" aria-label="个人配置" aria-haspopup="dialog" aria-expanded={settingsOpen} onClick={openSettings} style={{width:'100%',padding:'9px 12px',display:'flex',alignItems:'center',gap:10,border:0,background:'transparent',color:'inherit',cursor:'pointer'}}><PlatformIcon name="settings" size={18}/>{wide&&<span>个人配置</span>}</button>;
  }
  applyWorkbench(ctx, { mainPages: { ONTO: PlatformOntology,SHARED:PlatformShared,AI:PlatformAi }, prototypeMode: false });
  function Account({ wide }: { wide: boolean }) {
    const user = useIdentity();
    if (!user) return null;
    return <nav className="moo-sidebar-footer" data-wide={wide} aria-label="账户与官网">
      <button type="button" className="moo-sidebar-footer-action" onClick={() => ctx.layout.selectPanel(HOME)} title={user.label} aria-label="返回平台首页与账户">
        <PlatformIcon name="user" size={18} />{wide && <span>{user.isPreview ? '本地预览' : user.label}</span>}
      </button>
      <a className="moo-sidebar-footer-action" href="/website/" title="官方网站" aria-label="官方网站" onClick={event=>{
        if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
        event.preventDefault();ctx.layout.selectPanel(WEBSITE);
      }}><PlatformIcon name="external" size={18}/>{wide&&<span>官方网站</span>}</a>
    </nav>;
  }
  ctx.effect(() => ctx.slots.inject('main', () => {
    const dispose = ctx.slots.register({ name: 'main', key: HOME }, PlatformHome);
    const disposeWebsite = ctx.slots.register({ name: 'main', key: WEBSITE }, PlatformWebsite);
    // Set the entrance before account loading. A later selectPanel aborts the
    // official in-flight restoration of a saved blank workspace Session.
    ctx.layout.selectPanel(HOME);
    const stopNavigation=observeRecognitionNavigation(window,id=>ctx.layout.selectPanel(id as MainPanelId));
    return ()=>{stopNavigation();disposeWebsite();dispose();};
  }));
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'metaontoos-auth', order: 1000 }, LoginLayer)));
  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: HOME, label: '平台首页', order: -60 }, () => <span data-testid={HOME} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 18, height: 18 }}><PlatformIcon name="home" size={18} /></span>)));
  ctx.effect(() => ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({ name: 'sidebar.brand.name', priority: -10 }, () => <span>MetaOntoOS</span>)));
  ctx.effect(() => ctx.slots.inject('sidebar.brand.mark', () => ctx.slots.register({ name: 'sidebar.brand.mark', priority: -10 }, ({ size }) => <span style={{ fontSize: size, fontWeight: 700 }}>M</span>)));
  ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({ name: 'sidebar.footer.action', id: 'metaontoos-account', order: -20 }, Account)));
  ctx.effect(() => ctx.slots.inject('settings.launcher', () => ctx.slots.register({name:'settings.launcher',priority:-10},PersonalSettingsLauncher)));
  ctx.effect(() => ctx.slots.inject('settings.header', () => ctx.slots.register({name:'settings.header',priority:-10},()=> <span className="moo-personal-settings-title">个人配置</span>)));
  ctx.effect(() => ctx.slots.inject('settings.action', () => ctx.slots.register({name:'settings.action',id:'open-document',order:0,priority:-10},()=>null)));
  ctx.effect(() => ctx.slots.inject('settings.general.item', () => ctx.slots.register({name:'settings.general.item',id:'developer-tools',order:15,priority:-10},()=>null)));
  ctx.effect(() => ctx.slots.inject('settings.models.footer', () => ctx.slots.register({name:'settings.models.footer',id:'metaontoos-personal-models',order:100},()=> <p style={{color:'var(--moo-color-muted)',fontSize:12}}>在这里配置您自己的模型提供方和 API Key。已保存的 Key 不会回显。</p>)));
}
