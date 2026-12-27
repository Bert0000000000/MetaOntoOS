import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import type { Context } from '@deepseek-ai/cordis';
import type { SidebarPanelActionsOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client';
import type {} from '@deepseek-ai/dsh-client-ui-layout/client';
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import type {} from '@deepseek-ai/dsh-client-ui-session/client';
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client';
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client';
import type {} from '@deepseek-ai/dsh-api-session-controller/client';
import {BrandMark,HeroBrand} from './framework/Brand';
import {applyBrandToDocument,brandFromSnapshot,defaultBrand,fetchPublishedBrand} from './framework/brand-runtime.mjs';
import {setBrand,useBrand} from './framework/brand-store';
import {bindRecognitionSession,observeRecognitionNavigation} from './recognition-navigation.mjs';
import {RecognitionBindingStatus, type RecognitionBindingState} from './framework/RecognitionBindingStatus';
import bindingStyles from './framework/recognition-binding.css';
import {observeOntologyObjectNavigation} from './agent-chart-navigation.mjs';
import {businessObjectFromHash} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';
import {observeProposalNavigation} from './application-navigation.mjs';
import {registerMetaOntoOSChartViews} from './metaontoos-charts';
import {startMetaOntoOSConversation} from './start-metaontoos-agent.mjs';
import chartStyles from './metaontoos-charts.css';
import { apply as applyWorkbench, inject as workbenchInject } from './client.mjs';
import { panelForWorkbenchEntry,aiAreaFromWorkbenchSearch } from './workbench-deep-link.mjs';
import { APPLICATION_RUNTIME_RESUME_KEY } from '../../../frontend/packages/workbench/src/features/application/ApplicationCenter';
import { AuthGate } from './framework/AuthGate';
import type { PlatformConfig, PlatformIdentity } from './framework/auth';
import { HomePage } from './framework/HomePage';
import { PlatformCenterFrame, type PlatformCenterId } from './framework/PlatformNavigation';
import { WebsitePanel } from './framework/WebsitePanel';
import { useLoginBarrier } from './framework/use-login-barrier';
import frameworkStyles from './framework/login.css';
import homeStyles from './framework/home.css';
import workbenchThemeStyles from './framework/workbench-theme.css';
import platformNavigationStyles from './framework/platform-navigation.css';
import ontologyGraphStyles from './framework/ontology-graph/ontology-graph.css';
import brandStyles from './framework/brand.css';
import websitePanelStyles from './framework/website-panel.css';
import panelMenuStyles from './framework/panel-menu.css';
import { registerPlatformTheme } from './framework/theme';
import { PlatformIcon } from './icons.mjs';
import { WorkbenchUIProvider } from '../../../frontend/packages/workbench/src/ui/WorkbenchUI';
import { LegacyArchivePage } from '../../../frontend/packages/workbench/src/features/ontology/archive/LegacyArchivePage';
import { OntologyCenterPage } from '../../../frontend/packages/workbench/src/features/ontology/kernel/OntologyCenterPage';
import { createHttpOntologyKernelService } from '../../../frontend/packages/workbench/src/services/http-ontology-kernel-service';
import {record as kernelRecord,count as kernelCount,digest as kernelDigest,identifier as kernelIdentifier} from '../../../frontend/packages/workbench/src/services/model-contract-validation';
import {workbenchModelFromDefinition} from '../../../frontend/packages/workbench/src/services/ontology-workbench-projection';
import type {ModelDefinition} from '../../../frontend/packages/workbench/src/contracts/ontology-kernel';
import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology';
import { ModelWorkspaceSession, bindModelWorkspaceReloadProtection } from '../../../frontend/packages/workbench/src/features/ontology/kernel/workspace-state';
import modelWorkspaceStyles from '../../../frontend/packages/workbench/src/features/ontology/kernel/model-workspace.css';
import lifecycleStudioStyles from '../../../frontend/packages/workbench/src/features/ontology/kernel/ontology-lifecycle-studio.css';
import kernelStudioStyles from '../../../frontend/packages/workbench/src/features/ontology/kernel/ontology-kernel-studio.css';
import ontologyFullscreenStyles from './framework/ontology-fullscreen.css';
import { createHttpLegacyArchiveServices } from '../../../frontend/packages/workbench/src/services/http-ontology-service';
import { clearLiveOntology, configureLiveOntology, publishLiveOntology } from './framework/ontology-live-source';
import { orbitModelFromActiveOverview, type OrbitModel } from './framework/ontology-orbit-model';
import { clearAccountEditBuffers, createIdentityFetch, platformBindingIdentityKey, platformIdentityKey } from './framework/auth-client';
import {createHttpRecognitionService} from '../../../frontend/packages/workbench/src/services/http-recognition-service';
import recognitionStyles from '../../../frontend/packages/workbench/src/features/ontology/recognition/recognition.css';
import schemaGraphStyles from '../../../frontend/packages/workbench/src/features/ontology/schema/schema-graph.css';
import ontologyStyles from '../../../frontend/packages/workbench/src/features/ontology/ontology.css';
import {SharedPage} from '../../../frontend/packages/workbench/src/features/shared/SharedPage';
import {createHttpSharedService} from '../../../frontend/packages/workbench/src/services/http-shared-service';
import {AiHubPage} from '../../../frontend/packages/workbench/src/features/ai/AiHubPage';
import {createEmployeeRuntimeDirectory} from './employee-runtime-directory';
import {createHttpAiService} from '../../../frontend/packages/workbench/src/services/http-ai-service';
import {createHttpKnowledgeService} from '../../../frontend/packages/workbench/src/services/http-knowledge-service';
import {DataCenterPage, type DataCenterArea} from '../../../frontend/packages/workbench/src/features/data/DataCenterPage';
import {DataCenterModelImpact} from '../../../frontend/packages/workbench/src/features/data/ModelImpactSummary';
import {OntologyObjectDataPreview} from '../../../frontend/packages/workbench/src/features/data/OntologyObjectDataPreview';
import {createHttpDataService} from '../../../frontend/packages/workbench/src/services/http-data-service';
import {createHttpRegistrationContextService} from '../../../frontend/packages/workbench/src/services/http-registration-context-service';
import {createHttpSemanticDataService} from '../../../frontend/packages/workbench/src/services/http-semantic-data-service';
import {chartObjectInstanceRecord,chartObjectTypeDetail} from './chart-object-detail.mjs';
import {createHttpPlatformRecordsService} from '../../../frontend/packages/workbench/src/services/http-platform-records-service';
import {createHttpDataIntegrationService} from '../../../frontend/packages/workbench/src/services/http-data-integration-service';
import {createHttpDataMappingService} from '../../../frontend/packages/workbench/src/services/http-data-mapping-service';
import dataStyles from '../../../frontend/packages/workbench/src/features/data/data.css';
import semanticDataStyles from '../../../frontend/packages/workbench/src/features/data/semantic-data.css';
import mappingDataStyles from '../../../frontend/packages/workbench/src/features/data/mapping-data.css';
import {AppPage} from '../../../frontend/packages/workbench/src/features/application/AppPage';
import {createHttpApplicationService} from '../../../frontend/packages/workbench/src/services/http-application-service';
import {createHttpObjectQueryService} from '../../../frontend/packages/workbench/src/services/http-object-query-service';
import applicationStyles from '../../../frontend/packages/workbench/src/features/application/application.css';
import {ApplicationCapabilityContext} from '../../../frontend/packages/workbench/src/features/application/FormalCapability';
import aiStyles from '../../../frontend/packages/workbench/src/features/ai/ai.css';
import employeeStyles from '../../../frontend/packages/workbench/src/features/ai/employees/employee.css';
import sharedStyles from '../../../frontend/packages/workbench/src/features/shared/shared.css';
import {PERSONAL_WORKSPACE_PATH, PERSONAL_WORKSPACE_TITLE} from './personal-workspace.mjs';
import {requestPersonalModelCatalog} from './personal-runtime-model-catalog.mjs';
import {SIDEBAR_ENTRIES, featureById, featurePanelId, featureRequiresRedirect} from './feature-menu.mjs';
import {FeatureUnavailablePage,SessionsPage,featureIcon,type FeatureDestination,type SessionRow} from './framework/FeaturePages';
import featurePagesStyles from './framework/feature-pages.css';

export const inject = [...new Set([...workbenchInject, 'theme','uiSession','workspaces','uiWorkspace','sessions','remote','remote.session','remote.agentPresets'])];
const HOME = 'metaontoos-home' as MainPanelId;
const WEBSITE = 'metaontoos-website' as MainPanelId;
const KERNEL_ACTIVE_MODEL = '/metaontoos-platform/ontology-kernel-api/models/active';
const SEMANTIC_OBJECTS = '/metaontoos-platform/semantic-data-api/objects';
const modelError = (message: string, code: string, status?: number) => Object.assign(Error(message), { code, ...(status === undefined ? {} : { status }) });
const jsonContent = (response: Response) => response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() === 'application/json';
/**
 * Read the kernel's active published model through the fixed host adapter (host composes the existing
 * kernel directory + immutable version read; the browser never learns credentials, workspace or
 * model identities). The returned snapshot is the shape the chart drawer and home orbit already
 * consume, but its definition comes from the kernel instead of the frozen PostgreSQL copy.
 */
async function loadActiveKernelSnapshot(fetcher: typeof fetch, signal?: AbortSignal): Promise<OntologySnapshot> {
  const read = (url: string) => fetcher(url, { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, redirect: 'error', signal });
  let response = await read(KERNEL_ACTIVE_MODEL);
  // ADR 0024: a workspace-wide active model is normally absent. The home/orbit still needs one
  // readable structure, so fall back to the first published active object type instead of showing
  // a false "model unavailable" alarm on every visit.
  if (!response.ok && response.status === 404) {
    const directoryResponse = await read('/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=50');
    if (directoryResponse.ok && jsonContent(directoryResponse)) {
      let directory: unknown;
      try { directory = await directoryResponse.json(); } catch { directory = undefined; }
      const items = kernelRecord(directory) && Array.isArray(directory.items) ? directory.items : [];
      const first = items.find(item => kernelRecord(item) && item.active === true && item.status === 'published' && kernelIdentifier(item.modelId));
      if (kernelRecord(first)) response = await read(`${KERNEL_ACTIVE_MODEL}?typeId=${encodeURIComponent(String(first.modelId))}`);
    }
  }
  if (!response.ok) {
    let message = response.status === 404 ? '当前按对象类型管理本体，还没有可读取的已发布对象类型。' : `内核已发布模型读取失败（${response.status}）。`;
    try { const value = await response.json() as unknown; if (kernelRecord(value) && typeof value.message === 'string') message = value.message; } catch { /* keep the status message */ }
    throw modelError(message, 'KERNEL_MODEL_UNAVAILABLE', response.status);
  }
  if (response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') throw modelError('内核已发布模型响应无效。', 'KERNEL_MODEL_INVALID');
  let value: unknown;
  try { value = await response.json(); } catch { throw modelError('内核已发布模型响应无效。', 'KERNEL_MODEL_INVALID'); }
  if (!kernelRecord(value) || !kernelRecord(value.definition) || !kernelCount(value.revision) || value.status !== 'published' || !kernelDigest(value.digest)
    || !kernelIdentifier(value.definition.modelId) || !kernelIdentifier(value.definition.version) || !Array.isArray(value.definition.objectTypes) || !Array.isArray(value.definition.relationTypes)) throw modelError('内核已发布模型响应无效。', 'KERNEL_MODEL_INVALID');
  let model;
  try { model = workbenchModelFromDefinition(value.definition as ModelDefinition); } catch { throw modelError('内核已发布模型定义无法还原。', 'KERNEL_MODEL_INVALID'); }
  // The drawer addresses the data center semantic object contract by the model identity it renders;
  // keep that reference with the snapshot so instance reads never fall back to a legacy preview.
  return Object.assign({ schemaVersion: 1 as const, revision: value.revision, updatedAt: new Date().toISOString(), source: 'database' as const, model }, {
    modelRef: { modelId: String(value.definition.modelId), version: String(value.definition.version), digest: String(value.digest) },
  });
}

/**
 * Home orbit reads every active published object type from one pinned kernel overview. A legacy
 * workspace-active model no longer exists after ADR 0024, so falling back to one directory row
 * would make the home metrics and graph contradict the whole ontology library shown in the center.
 */
async function loadOrbitModel(fetcher: typeof fetch, signal?: AbortSignal): Promise<OrbitModel> {
  const response=await fetcher('/metaontoos-platform/ontology-kernel-api/models/active-overview',{method:'GET',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},redirect:'error',signal});
  if(!response.ok){
    let message=`已发布对象类型总览读取失败（${response.status}）。`;
    try{const value=await response.json() as unknown;if(kernelRecord(value)&&typeof value.message==='string')message=value.message;}catch{/* keep the status message */}
    throw modelError(message,'ORBIT_OVERVIEW_UNAVAILABLE',response.status);
  }
  if(!jsonContent(response))throw modelError('已发布对象类型总览响应无效。','ORBIT_OVERVIEW_INVALID');
  let value:unknown;
  try{value=await response.json();}catch{throw modelError('已发布对象类型总览响应无效。','ORBIT_OVERVIEW_INVALID');}
  const model=orbitModelFromActiveOverview(value);
  if(model.status!=='ready')throw modelError(model.message,'ORBIT_OVERVIEW_INVALID');
  return model;
}

/**
 * ADR 0024 type-first reads for the entity drawer. The browser names only the object type; the
 * host resolves that type's active published version and rewrites the semantic query to its model
 * identity. A refusal (401/403/404/409) stays a typed error so the drawer can show a stable
 * Chinese state instead of pretending there are no instances.
 */
async function loadTypeSnapshot(fetcher: typeof fetch, typeId: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetcher(`${KERNEL_ACTIVE_MODEL}?typeId=${encodeURIComponent(typeId)}`, { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, redirect: 'error', signal });
  if (!response.ok) throw modelError(`对象类型已发布版本读取失败（${response.status}）。`, 'CHART_TYPE_UNAVAILABLE', response.status);
  if (!jsonContent(response)) throw modelError('对象类型已发布版本响应无效。', 'CHART_TYPE_INVALID');
  let value: unknown;
  try { value = await response.json(); } catch { throw modelError('对象类型已发布版本响应无效。', 'CHART_TYPE_INVALID'); }
  if (!kernelRecord(value)) throw modelError('对象类型已发布版本响应无效。', 'CHART_TYPE_INVALID');
  return value;
}
/** Page one type-first instance read; the host rewrites `typeId`/`typeVersion` to modelId/version. */
async function readTypeInstances(fetcher: typeof fetch, input: { typeId: string; typeVersion?: string; page: number; pageSize: number }, signal?: AbortSignal): Promise<unknown> {
  const params = new URLSearchParams({ typeId: input.typeId, page: String(input.page), pageSize: String(input.pageSize) });
  if (input.typeVersion) params.set('typeVersion', input.typeVersion);
  const response = await fetcher(`${SEMANTIC_OBJECTS}?${params.toString()}`, { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, redirect: 'error', signal });
  if (!response.ok) throw modelError(`对象类型实例读取失败（${response.status}）。`, 'CHART_TYPE_INSTANCES_UNAVAILABLE', response.status);
  if (!jsonContent(response)) throw modelError('对象类型实例响应无效。', 'CHART_TYPE_INSTANCES_INVALID');
  let value: unknown;
  try { value = await response.json(); } catch { throw modelError('对象类型实例响应无效。', 'CHART_TYPE_INSTANCES_INVALID'); }
  if (!kernelRecord(value) || !Array.isArray(value.items) || !kernelRecord(value.pagination) || !kernelCount((value.pagination as { total?: unknown }).total)) throw modelError('对象类型实例响应无效。', 'CHART_TYPE_INSTANCES_INVALID');
  return value;
}
/** One semantic entity by id; the drawer verifies its typeId before showing anything. */
async function readTypeObject(fetcher: typeof fetch, objectId: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetcher(`${SEMANTIC_OBJECTS}/${encodeURIComponent(objectId)}`, { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, redirect: 'error', signal });
  if (!response.ok) throw modelError(`实体详情读取失败（${response.status}）。`, 'CHART_ENTITY_UNAVAILABLE', response.status);
  if (!jsonContent(response)) throw modelError('实体详情响应无效。', 'CHART_ENTITY_INVALID');
  let value: unknown;
  try { value = await response.json(); } catch { throw modelError('实体详情响应无效。', 'CHART_ENTITY_INVALID'); }
  if (!kernelRecord(value)) throw modelError('实体详情响应无效。', 'CHART_ENTITY_INVALID');
  return value;
}
/** The entity drawer reads the type's active definition, the entity by id and its readable total. */
async function loadObjectDetail(fetcher: typeof fetch, input: { typeId: string; objectId: string }, signal?: AbortSignal): Promise<unknown> {
  const record = await loadTypeSnapshot(fetcher, input.typeId, signal);
  const type = chartObjectTypeDetail(record, input.typeId);
  if (!type) throw modelError('对象类型已发布版本响应无效。', 'CHART_TYPE_INVALID');
  const raw = await readTypeObject(fetcher, input.objectId, signal);
  const object = chartObjectInstanceRecord(raw, input.typeId, input.objectId);
  if (!object) throw modelError('实体详情响应无效或不属于该对象类型。', 'CHART_ENTITY_INVALID');
  let totalRows: number | null = null;
  try {
    const page = await readTypeInstances(fetcher, { typeId: input.typeId, typeVersion: type.version, page: 1, pageSize: 1 }, signal);
    const total = kernelRecord(page) && kernelRecord(page.pagination) ? (page.pagination as { total?: unknown }).total : undefined;
    if (kernelCount(total)) totalRows = total;
  } catch (error) {
    // The total is supplementary evidence; a refused count must not hide the authorized entity.
    if (signal?.aborted) throw error;
  }
  return { type, object, totalRows, readAt: new Date().toISOString() };
}

export function apply(ctx: Context) {
  // Temporary demo-only read-only hint: the account session does not expose an
  // ontology capability yet, so the demo visitor identity is the only account
  // whose upload/new entries are hidden. Every write is still enforced by the
  // backend; this only keeps the read-only demo from showing dead entries.
  const demoReadOnlyPrincipals = new Set(['demo-viewer']);
  registerPlatformTheme(ctx);
  const style = document.createElement('style');
  style.dataset.metaontoosFramework = 'true';
  style.textContent = frameworkStyles + '\n' + homeStyles + '\n' + ontologyGraphStyles + '\n' + brandStyles + '\n' + websitePanelStyles + '\n' + panelMenuStyles + '\n' + ontologyStyles + '\n' + modelWorkspaceStyles + '\n' + lifecycleStudioStyles + '\n' + kernelStudioStyles + '\n' + ontologyFullscreenStyles + '\n' + schemaGraphStyles + '\n' + sharedStyles + '\n' + recognitionStyles + '\n' + aiStyles + '\n' + employeeStyles + '\n' + chartStyles + '\n' + semanticDataStyles + '\n' + mappingDataStyles + '\n' + dataStyles + '\n' + bindingStyles + '\n' + featurePagesStyles + '\n' + applicationStyles + '\n' + workbenchThemeStyles + '\n' + platformNavigationStyles;
  ctx.effect(() => { document.head.appendChild(style); return () => style.remove(); });

  const initialAiArea = typeof window === 'undefined' ? undefined : aiAreaFromWorkbenchSearch(window.location.search) ?? undefined;
  // Sidebar shortcuts can open a concrete AI/Data area without changing the
  // host panel contract. The stores stay outside React so host navigation and
  // deep links share one source of truth.
  let requestedAiArea: string | undefined = initialAiArea;
  let requestedDataArea: DataCenterArea | undefined;
  const aiAreaListeners = new Set<() => void>();
  const dataAreaListeners = new Set<() => void>();
  const subscribeAiArea = (listener: () => void) => { aiAreaListeners.add(listener); return () => { aiAreaListeners.delete(listener); }; };
  const subscribeDataArea = (listener: () => void) => { dataAreaListeners.add(listener); return () => { dataAreaListeners.delete(listener); }; };
  const useAiArea = () => useSyncExternalStore(subscribeAiArea, () => requestedAiArea);
  const useDataArea = () => useSyncExternalStore(subscribeDataArea, () => requestedDataArea);
  function setRequestedAiArea(area: string) {
    if (requestedAiArea === area) return;
    requestedAiArea = area;
    for (const listener of aiAreaListeners) listener();
  }
  function setRequestedDataArea(area: DataCenterArea) {
    if (requestedDataArea === area) return;
    requestedDataArea = area;
    for (const listener of dataAreaListeners) listener();
  }

  let identity: PlatformIdentity | null = null;
  let recognitionBinding: {update:()=>void;retry:()=>void;dispose:()=>void}|undefined;
  let bindingState: RecognitionBindingState = {bound:false,sessionId:'',status:'idle',retryable:false};
  const bindingListeners = new Set<() => void>();
  const subscribeBinding = (listener: () => void) => { bindingListeners.add(listener); return () => { bindingListeners.delete(listener); }; };
  let generation = 0, accountMode = false;
  let personalWorkspaceReady: string | undefined;
  let personalWorkspaceAttempt: { key: string; promise: Promise<void> } | undefined;
  function waitForReady(getSnapshot: () => { phase?: string }, subscribe: (listener: () => void) => () => void): Promise<void> {
    if (getSnapshot().phase === 'ready') return Promise.resolve();
    return new Promise<void>(resolve => {
      let settled = false, stop = () => {}, timer: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        stop();
        resolve();
      };
      stop = subscribe(() => { if (getSnapshot().phase === 'ready') finish(); });
      if (getSnapshot().phase === 'ready') finish();
      if (!settled) timer = setTimeout(finish, 5000);
    });
  }
  function ensurePersonalWorkspace(user: PlatformIdentity): Promise<void> {
    const key = `${platformIdentityKey(user)}@${generation}`;
    if (personalWorkspaceReady === key) return Promise.resolve();
    if (personalWorkspaceAttempt?.key === key) return personalWorkspaceAttempt.promise;
    const promise = (async () => {
      // Wait for the official catalogues before deciding. Acting on their
      // initial empty snapshots creates a default Session that can supersede
      // a New Session the user requested while login restoration is settling.
      await Promise.all([
        waitForReady(() => ctx.workspaces.list.getSnapshot(), listener => ctx.workspaces.list.subscribe(listener)),
        waitForReady(() => ctx.sessions.list.getSnapshot(), listener => ctx.sessions.list.subscribe(listener)),
      ]);
      if (!identity || platformIdentityKey(identity) !== platformIdentityKey(user)) return;
      // Never replace a Session the official UI or the user already selected.
      if (ctx.uiSession.adapter.current.getSnapshot().key) { personalWorkspaceReady = key; return; }
      const workspaces = ctx.workspaces.list.getSnapshot();
      const sessionSnapshot = ctx.sessions.list.getSnapshot();
      let workspace = workspaces.items.find(item => item.path === PERSONAL_WORKSPACE_PATH);
      if (!workspace) {
        try { workspace = await ctx.workspaces.initializeDefault(); } catch { workspace = undefined; }
        if (!workspace) {
          try { await ctx.uiWorkspace.createDirectory('/workspace/deepseek-harness', 'default-workspace'); } catch { /* The default directory may already exist. */ }
          try { workspace = await ctx.workspaces.create({ path: PERSONAL_WORKSPACE_PATH }); } catch { workspace = undefined; }
        }
      }
      if (!workspace || !identity || platformIdentityKey(identity) !== platformIdentityKey(user)) return;
      if (workspace.title === 'default-workspace' || workspace.title === 'deepseek-harness') {
        try { workspace = await ctx.workspaces.rename(workspace.workspaceId, PERSONAL_WORKSPACE_TITLE); } catch { /* Keep the official title if rename is unavailable. */ }
      }
      if (!ctx.workspaces.list.getSnapshot().items.some(item => item.workspaceId === workspace!.workspaceId)) {
        await new Promise<void>(resolve => {
          const stop = ctx.workspaces.list.subscribe(() => {
            if (ctx.workspaces.list.getSnapshot().items.some(item => item.workspaceId === workspace!.workspaceId)) { stop(); resolve(); }
          });
          setTimeout(() => { stop(); resolve(); }, 2000);
        });
      }
      if (!ctx.workspaces.list.getSnapshot().items.some(item => item.workspaceId === workspace.workspaceId)) return;
      if (!identity || platformIdentityKey(identity) !== platformIdentityKey(user)) return;
      // Provision the Workspace only. Navigation stays with the official
      // Session restoration and the user's explicit action, so a late setup
      // can never replace a New Session that was just requested.
      personalWorkspaceReady = key;
    })().finally(() => {
      if (personalWorkspaceAttempt?.key === key) personalWorkspaceAttempt = undefined;
    });
    personalWorkspaceAttempt = { key, promise };
    return promise;
  }
  function services() {
    const current = generation;
    const fetch = createIdentityFetch(() => identity, globalThis.fetch.bind(globalThis), () => generation === current);
    const kernel=createHttpOntologyKernelService({fetch}),modelWorkspace=new ModelWorkspaceSession(kernel),application=createHttpApplicationService({fetch});
    const stopModelReloadProtection=bindModelWorkspaceReloadProtection(modelWorkspace,window);
    return { kernel,modelWorkspace,application,dispose(){stopModelReloadProtection();modelWorkspace.dispose();application.dispose();},modelSnapshot:async(signal?:AbortSignal)=>loadActiveKernelSnapshot(fetch,signal),orbitModel:async(signal?:AbortSignal)=>{const model=await loadOrbitModel(fetch,signal);publishLiveOntology(model);return model;},loadObjectDetail:(input:{typeId:string;objectId:string},signal?:AbortSignal)=>loadObjectDetail(fetch,input,signal), query:createHttpObjectQueryService({fetch}), data:createHttpDataService({fetch}), semantic:createHttpSemanticDataService({fetch}), records:createHttpPlatformRecordsService({fetch}), dataMapping:createHttpDataMappingService({fetch}), dataIntegration:createHttpDataIntegrationService({fetch}), ai:createHttpAiService({fetch}),knowledge:createHttpKnowledgeService({fetch}), employeeRuntime:createEmployeeRuntimeDirectory({catalog:()=>requestPersonalModelCatalog(ctx.remote,name=>ctx.get(name)),current:()=>generation===current,openWorkbench:()=>ctx.layout.selectPanel(HOME),presetCatalog:()=>ctx.remote.agentPresets.list(),presetStatus:async()=>{const response=await fetch('/metaontoos-platform/dsh-runtime',{credentials:'same-origin'});if(!response.ok)throw Error('预设状态不可用。');return response.json();},startPreset:()=>startMetaOntoOSConversation(ctx,{current:()=>generation===current})}), recognition:createHttpRecognitionService({fetch}),registrationContext:createHttpRegistrationContextService({fetch}), archive: createHttpLegacyArchiveServices({fetch}), shared: createHttpSharedService({ fetch }) };
  }
  let currentServices = services();
  ctx.effect(()=>()=>currentServices.dispose());
  let ontologyServices = currentServices.archive, sharedService = currentServices.shared;
  configureLiveOntology(signal => currentServices.orbitModel(signal));
  let signOut: () => Promise<void> = async () => {};
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  const useIdentity = () => useSyncExternalStore(subscribe, () => identity);
  registerMetaOntoOSChartViews(ctx,{subscribe,identityKey:()=>platformBindingIdentityKey(identity,generation),loadSnapshot:signal=>currentServices.modelSnapshot(signal),loadObjectDetail:(input,signal)=>currentServices.loadObjectDetail(input,signal),readObjectInstances:({objectTypeId,modelId,version},signal)=>currentServices.semantic.objects({modelId,version,typeId:objectTypeId,page:1,pageSize:1},signal)});
  const updateIdentity = (next: PlatformIdentity | null) => {
    if (platformIdentityKey(identity) === platformIdentityKey(next) && identity?.label === next?.label && identity?.email === next?.email && identity?.expiresAt === next?.expiresAt) return;
    if (platformIdentityKey(identity) !== platformIdentityKey(next)) {
      if (identity?.id) { try { clearAccountEditBuffers(window.sessionStorage, identity); } catch { /* Identity still ends without storage. */ } }
      generation++;
      currentServices.dispose();
      clearLiveOntology();
      currentServices = services(); ontologyServices = currentServices.archive; sharedService = currentServices.shared;
    }
    identity = next;
    recognitionBinding?.update();
    for (const listener of listeners) listener();
  };
  ctx.effect(()=>{
    recognitionBinding=bindRecognitionSession({source:ctx.uiSession.adapter.current,identityKey:()=>platformBindingIdentityKey(identity,generation),fetch:globalThis.fetch.bind(globalThis),onState:state=>{
      bindingState=state;
      for(const listener of bindingListeners)listener();
      window.dispatchEvent(new CustomEvent('metaontoos-recognition-binding',{detail:state}));
      if(state.status==='login-required')window.dispatchEvent(new Event('metaontoos:session-expired'));
    }});
    return ()=>{recognitionBinding?.dispose();recognitionBinding=undefined;};
  });
  function BindingStatusLayer() {
    const user = useIdentity();
    const state = useSyncExternalStore(subscribeBinding, () => bindingState);
    return user ? <RecognitionBindingStatus state={state} onRetry={() => recognitionBinding?.retry()} /> : null;
  }
  function IdentityBridge({ user, exit }: { user: PlatformIdentity; exit: () => Promise<void> }) {
    useEffect(() => {
      signOut = exit;
      updateIdentity(user);
    }, [user.id, user.principalId, user.label, user.email, user.expiresAt, user.isPreview, exit]);
    useEffect(() => {
      void ensurePersonalWorkspace(user);
    }, [user.id, user.principalId, user.expiresAt]);
    useEffect(() => () => { updateIdentity(null); personalWorkspaceReady = undefined; }, []);
    useEffect(() => {
      const abort = new AbortController();
      const apply = (next: typeof defaultBrand) => { setBrand(next); applyBrandToDocument(next); };
      fetchPublishedBrand(globalThis.fetch.bind(globalThis), abort.signal)
        .then(apply)
        .catch(() => sharedService.load(abort.signal).then(snapshot => apply(brandFromSnapshot(snapshot))))
        .catch(() => { if (!abort.signal.aborted) apply(defaultBrand); });
      return () => abort.abort();
    }, [user.id, user.principalId, user.expiresAt]);
    return null;
  }
  ctx.effect(() => {
    const receive = (event: Event) => {
      const snapshot = (event as CustomEvent).detail;
      if (!snapshot?.state?.brand) return;
      const next = brandFromSnapshot(snapshot);
      setBrand(next);
      applyBrandToDocument(next);
    };
    window.addEventListener('metaontoos:shared-state', receive);
    return () => window.removeEventListener('metaontoos:shared-state', receive);
  });
  function LoginLayer() {
    const barrierRef = useRef<HTMLDialogElement>(null);
    const currentIdentity = useIdentity();
    const [config, setConfig] = useState<PlatformConfig | null>(null);
    const [error, setError] = useState(false);
    const [attempt, retry] = useState(0);
    useLoginBarrier(barrierRef, !currentIdentity);
    useEffect(() => {
      const injected = (globalThis as { __METAONTOOS_PLATFORM_CONFIG__?: PlatformConfig }).__METAONTOOS_PLATFORM_CONFIG__;
      if (injected) {
        accountMode = injected.authMode === 'account';
        setConfig(injected);
        return () => {};
      }
      const abort = new AbortController();
      // Loopback development may start before the host config route is ready. Fall
      // back to the explicit local preview there; production still surfaces an error.
      const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname);
      let settled = false;
      const fail = () => { if (loopback) setConfig({ supabaseUrl: null, supabasePublishableKey: null, allowPreview: true }); else setError(true); };
      // Do not abort the fetch on timeout: a slow host may still return the real
      // (possibly account-mode) config, which must replace the local fallback.
      const timeout = window.setTimeout(() => { if (!settled) fail(); }, 5000);
      setError(false);
      fetch('/metaontoos-platform/config', { credentials: 'same-origin', signal: abort.signal })
        .then(response => { if (!response.ok) throw new Error('Configuration unavailable'); return response.json(); })
        .then((value: PlatformConfig) => { if (!abort.signal.aborted) { settled = true; accountMode = value.authMode === 'account'; setConfig(value); } })
        .catch(() => { if (!abort.signal.aborted && !settled) fail(); })
        .finally(() => { settled = true; window.clearTimeout(timeout); });
      return () => { window.clearTimeout(timeout); abort.abort(); };
    }, [attempt]);
    return <dialog ref={barrierRef} tabIndex={-1} className="moo-auth-layer" aria-label="平台登录与配置" onCancel={event => event.preventDefault()}>
      {!config ? <div tabIndex={-1} className="mp-login mp-login--loading" role="dialog" aria-modal="true" aria-label="平台登录">
      <div className="moo-config-loading"><strong>HuntianOS</strong><p role="status">{error ? '无法加载平台配置，请重试。' : '正在准备工作台…'}</p>{error && <button type="button" onClick={() => retry(attempt + 1)}>重新加载</button>}</div>
      </div> : <AuthGate config={config}>{(user, exit) => <IdentityBridge user={user} exit={exit} />}</AuthGate>}
    </dialog>;
  }
  function PlatformHome() {
    const user = useIdentity();
    if (!user) return <div aria-busy="true" />;
    return <HomePage key={platformIdentityKey(user)} identityLabel={user?.label || '正在准备…'} isPreview={user?.isPreview ?? false}
      onOpenCenter={id => ctx.layout.selectPanel(`metaontoos-center-${id}` as MainPanelId)}
      onSelectCenter={selectCenter}
      onOpenConversation={() => ctx.layout.selectPanel(null)} onSignOut={() => { void signOut(); }} />;
  }
  function selectCenter(id: PlatformCenterId) {
    if (id === 'HOME') { ctx.layout.selectPanel(HOME); return; }
    ctx.layout.selectPanel(`metaontoos-center-${id}` as MainPanelId);
  }
  function navigateFeature(destination: FeatureDestination) {
    switch (destination.kind) {
      case 'page': ctx.layout.selectPanel(HOME); return;
      case 'sessions': ctx.layout.selectPanel(featurePanelId('my-sessions') as MainPanelId); return;
      case 'native': ctx.layout.selectPanel(null); return;
      case 'ai': setRequestedAiArea(destination.area); ctx.layout.selectPanel('metaontoos-center-AI' as MainPanelId); return;
      case 'data': setRequestedDataArea(destination.area); ctx.layout.selectPanel('metaontoos-center-DATA' as MainPanelId); return;
      case 'center': selectCenter(destination.center); return;
      case 'feature': ctx.layout.selectPanel(featurePanelId(destination.id) as MainPanelId); return;
    }
  }
  function FeaturePanel({ featureId }: { featureId: string }) {
    const user = useIdentity();
    const redirect = featureRequiresRedirect(featureId);
    useEffect(() => {
      if (!redirect) return;
      const destination = featureById(featureId)?.destination as FeatureDestination | undefined;
      if (destination) navigateFeature(destination);
    }, [featureId, redirect]);
    if (!user || redirect) return <div aria-busy="true" />;
    return <FeatureUnavailablePage featureId={featureId} onSelectCenter={selectCenter} onNavigate={navigateFeature} />;
  }
  const subscribeSessions = (listener: () => void) => ctx.sessions.list.subscribe(listener);
  const getSessionsSnapshot = () => ctx.sessions.list.getSnapshot();
  function toSessionRows(snapshot: ReturnType<typeof getSessionsSnapshot>): SessionRow[] {
    return snapshot.ids.flatMap(id => {
      const session = snapshot.byId[id];
      if (!session || session.blank) return [];
      return [{ id: session.id, title: session.displayTitle || session.title || '未命名会话', running: Boolean(session.running), updatedAt: session.updatedAt }];
    });
  }
  function MySessionsTrailing({ wide }: { wide: boolean }) {
    const user = useIdentity();
    const snapshot = useSyncExternalStore(subscribeSessions, getSessionsSnapshot);
    if (!user || !wide) return null;
    const count = toSessionRows(snapshot).length;
    if (count === 0) return null;
    return <span className="moo-feature-badge" aria-label={`${count} 条会话`} title={`${count} 条会话`}>{count > 99 ? '99+' : count}</span>;
  }
  function MySessionsPanel() {
    const user = useIdentity();
    const snapshot = useSyncExternalStore(subscribeSessions, getSessionsSnapshot);
    if (!user) return <div aria-busy="true" />;
    const rows = toSessionRows(snapshot);
    return <SessionsPage pending={snapshot.phase === 'pending'} rows={rows}
      onOpenSession={id => ctx.uiWorkspace.openSession(id as Parameters<typeof ctx.uiWorkspace.openSession>[0])}
      onOpenNative={() => ctx.layout.selectPanel(null)}
      onSelectCenter={selectCenter} />;
  }
  function PlatformOntology({ sessionId }: { sessionId?: string }) {
    const user = useIdentity();
    if (!user) return <div aria-busy="true" />;
    const canWriteOntology = user.principalId ? !demoReadOnlyPrincipals.has(user.principalId) : undefined;
    return <WorkbenchUIProvider value={{ Button, Input, Modal, Icon: PlatformIcon }}>
      <ApplicationCapabilityContext.Provider value={currentServices.application}><OntologyCenterPage key={platformIdentityKey(user)} service={currentServices.kernel} session={currentServices.modelWorkspace} recognition={currentServices.recognition} identityKey={platformIdentityKey(user)+'@'+generation} canWrite={canWriteOntology} archive={<LegacyArchivePage service={ontologyServices.ontology} draftService={ontologyServices.drafts} recognition={currentServices.recognition} />} onOpenDataCenter={()=>ctx.layout.selectPanel('metaontoos-center-DATA' as MainPanelId)} dataPreview={({modelId,version,objectId})=>currentServices.query&&currentServices.kernel?<OntologyObjectDataPreview service={currentServices.semantic} query={currentServices.query} kernel={currentServices.kernel} modelId={modelId} version={version} objectId={objectId} identityKey={platformIdentityKey(user)+'@'+generation} onOpenDataCenter={()=>ctx.layout.selectPanel('metaontoos-center-DATA' as MainPanelId)} />:currentServices.semantic?<OntologyObjectDataPreview service={currentServices.semantic} modelId={modelId} version={version} objectId={objectId} identityKey={platformIdentityKey(user)+'@'+generation} onOpenDataCenter={()=>ctx.layout.selectPanel('metaontoos-center-DATA' as MainPanelId)} />:undefined} dataCenterImpact={impact=><DataCenterModelImpact service={currentServices.data} {...impact}/>} /></ApplicationCapabilityContext.Provider>
    </WorkbenchUIProvider>;
  }
  function PlatformAi(){const user=useIdentity();const selectedArea=useAiArea();if(!user)return <div aria-busy="true"/>;return <WorkbenchUIProvider value={{Button,Input,Modal,Icon:PlatformIcon}}><AiHubPage key={selectedArea?platformIdentityKey(user)+'@'+selectedArea:platformIdentityKey(user)} service={currentServices.ai} runtime={currentServices.employeeRuntime} knowledge={currentServices.knowledge} initialArea={selectedArea}/></WorkbenchUIProvider>;}
  function PlatformData(){const user=useIdentity();const landingArea=useDataArea();const [dataObject,setDataObject]=useState(()=>businessObjectFromHash(typeof window==='undefined'?'':window.location.hash));useEffect(()=>{if(typeof window==='undefined')return;const changed=()=>setDataObject(businessObjectFromHash(window.location.hash));window.addEventListener('hashchange',changed);return()=>window.removeEventListener('hashchange',changed);},[]);if(!user)return <div aria-busy="true"/>;const readOnly=demoReadOnlyPrincipals.has(user.principalId??'');return <WorkbenchUIProvider value={{Button,Input,Modal,Icon:PlatformIcon}}><DataCenterPage key={landingArea?platformIdentityKey(user)+'@'+landingArea:platformIdentityKey(user)} service={currentServices.data} integration={currentServices.dataIntegration} semantic={currentServices.semantic} mapping={currentServices.dataMapping} recognition={currentServices.recognition} records={currentServices.records} kernel={currentServices.kernel} query={currentServices.query} registrationContext={currentServices.registrationContext} recoveryKey={platformIdentityKey(user)} readOnly={readOnly} initialObject={dataObject?{objectId:dataObject}:undefined} initialArea={landingArea}/></WorkbenchUIProvider>;}
  function PlatformApplication(){const user=useIdentity();if(!user)return <div aria-busy="true"/>;return <AppPage key={platformIdentityKey(user)} service={currentServices.application} query={currentServices.query} kernel={currentServices.kernel} onOpenCenter={center=>{if(center==='SHARED'){try{window.location.hash='shared-policies';}catch{/* Hash deep links are optional. */}}ctx.layout.selectPanel(`metaontoos-center-${center}` as MainPanelId);}}/>;}
  function PlatformShared(){const user=useIdentity();if(!user)return <div aria-busy="true"/>;return <WorkbenchUIProvider value={{Button,Input,Modal,Icon:PlatformIcon}}><SharedPage key={platformIdentityKey(user)} service={sharedService} authMode={accountMode?'account':undefined}/></WorkbenchUIProvider>;}
  function PlatformWebsite(){const user=useIdentity();return user?<WebsitePanel onOpenWorkbench={()=>ctx.layout.selectPanel(HOME)}/>:null;}
  function framedCenter(center: Exclude<PlatformCenterId, 'HOME'>, Page: React.ComponentType<{ sessionId?: string }>) {
    return function FramedPlatformCenter(props: { sessionId?: string }) {
      return <PlatformCenterFrame center={center} onSelectCenter={selectCenter}><Page {...props} /></PlatformCenterFrame>;
    };
  }
  applyWorkbench(ctx, { mainPages: { ONTO: PlatformOntology,SHARED:PlatformShared,AI:PlatformAi,DATA:PlatformData,APP:PlatformApplication }, prototypeMode: false,
    framePage: (center: string, Page: React.ComponentType<{ sessionId?: string }>) => framedCenter(center as Exclude<PlatformCenterId, 'HOME'>, Page) });
  ctx.effect(() => {
    if (typeof window === 'undefined') return () => {};
    let timer = 0;
    const openPanelFromLink = () => {
      let hasRuntimeResume = false;
      try { hasRuntimeResume = Boolean(window.sessionStorage.getItem(APPLICATION_RUNTIME_RESUME_KEY)); } catch { /* Storage may be unavailable. */ }
      const panel = panelForWorkbenchEntry(window.location.search, window.location.pathname, hasRuntimeResume);
      if (!panel) return;
      const url = new URL(window.location.href);
      url.searchParams.delete('panel');
      url.searchParams.delete('area');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      ctx.layout.selectPanel(panel as MainPanelId);
    };
    timer = window.setTimeout(openPanelFromLink, 0);
    window.addEventListener('popstate', openPanelFromLink);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('popstate', openPanelFromLink);
    };
  });
  function Account({ wide }: { wide: boolean }) {
    const user = useIdentity();
    if (!user) return null;
    return <nav className="moo-sidebar-footer" data-wide={wide} aria-label="账户与官网">
      <button type="button" className="moo-sidebar-footer-action" data-testid="metaontoos-home" onClick={() => ctx.layout.selectPanel(HOME)} title={user.label} aria-label="返回平台首页与账户">
        <PlatformIcon name="user" size={18} />{wide && <span>{user.isPreview ? '本地预览' : user.label}</span>}
      </button>
      <a className="moo-sidebar-footer-action" href="/" title="官方网站" aria-label="官方网站" onClick={event=>{
        if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
        event.preventDefault();ctx.layout.selectPanel(WEBSITE);
      }}><PlatformIcon name="external" size={18}/>{wide&&<span>官方网站</span>}</a>
      {/* A plain link is the whole sign-out path: GET /metaontoos-platform/auth/logout
          revokes the session, clears the cookies and lands on /login?reason=signed-out
          (GitHub #92 D6). It stays usable when the client store is half-initialised. */}
      <a className="moo-sidebar-footer-action" href="/metaontoos-platform/auth/logout" title="退出登录" aria-label="退出登录" data-testid="metaontoos-signout"><PlatformIcon name="arrow" size={18}/>{wide&&<span>退出登录</span>}</a>
    </nav>;
  }
  /**
   * Rows for the sidebar "更多" menu (GitHub #92 C23). The official registrant
   * only lists panels that were unpinned from the sidebar, and every panel is
   * pinned by default, so the button opened an empty popover and read as a dead
   * entry. List the pinned launchers instead — the menu becomes a real panel
   * switcher, and the two halves never repeat a row.
   */
  function PanelMoreMenu({ entries, onOpen, onDismiss }: SidebarPanelActionsOwnerProps) {
    const pinned = entries.filter(entry => entry.pinned);
    if (!pinned.length) return null;
    return <div className="moo-panel-more" data-testid="metaontoos-panel-more" aria-label="已固定到侧栏的面板">
      {pinned.map(entry => <button key={entry.id} type="button" className="moo-panel-more-row" data-testid={'metaontoos-panel-more-' + entry.id}
        data-active={entry.active ? 'true' : 'false'} aria-current={entry.active ? 'true' : undefined}
        onClick={() => { onOpen(entry.id); onDismiss(); }}>{entry.label}{entry.active ? <span className="moo-panel-more-current">当前</span> : null}</button>)}
    </div>;
  }
  ctx.effect(() => ctx.slots.inject('main', () => {
    const dispose = ctx.slots.register({ name: 'main', key: HOME }, PlatformHome);
    const disposeWebsite = ctx.slots.register({ name: 'main', key: WEBSITE }, PlatformWebsite);
    // Let the official Workspace restoration reveal the signed-in account's
    // personal Session. The platform home remains reachable from the top
    // navigation bar (and never occupies a row in the native sidebar).
    const stopNavigation=observeRecognitionNavigation(window,id=>ctx.layout.selectPanel(id as MainPanelId));
    const stopChartNavigation=observeOntologyObjectNavigation(window,(id:string)=>ctx.layout.selectPanel(id as MainPanelId));
    const stopApplicationNavigation=observeProposalNavigation(window,(id:string)=>ctx.layout.selectPanel(id as MainPanelId));
    return ()=>{stopApplicationNavigation();stopChartNavigation();stopNavigation();disposeWebsite();dispose();};
  }));
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'metaontoos-auth', order: 1000 }, LoginLayer)));
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'metaontoos-recognition-binding', order: 900 }, BindingStatusLayer)));
  ctx.effect(() => {
    if (typeof document !== 'undefined') document.title = 'HuntianOS';
    return () => {};
  }, 'metaontoos.brand.title');
  function SidebarBrandName() { const brand = useBrand(); return <span>{brand.platformName}</span>; }
  function SidebarBrandMark({ size }: { size: number }) { return <BrandMark size={size} />; }
  ctx.effect(() => ctx.slots.inject('sidebar.panellist.actions', () => ctx.slots.register({ name: 'sidebar.panellist.actions', id: 'metaontoos-panel-more', order: -10 }, PanelMoreMenu)));
  ctx.effect(() => ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({ name: 'sidebar.brand.name', priority: -10 }, SidebarBrandName)));
  ctx.effect(() => ctx.slots.inject('sidebar.brand.mark', () => ctx.slots.register({ name: 'sidebar.brand.mark', priority: -10 }, SidebarBrandMark)));
  ctx.effect(() => ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({ name: 'conversation.hero.brand.mark', priority: -10 }, HeroBrand)));
  ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({ name: 'sidebar.footer.action', id: 'metaontoos-account', order: -20 }, Account)));
  // Native sidebar entries are personal and delivery shortcuts only. The six
  // platform centers and HOME stay in PlatformNavigation, so the two menus
  // never duplicate one another. The host owns row layout, active state and
  // pinning; these registrations provide metadata, glyphs and pages. The
  // plugin's scoped feature-pages.css adds the selected-row accent on top.
  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => SIDEBAR_ENTRIES.map(entry => ctx.slots.register({
    name: 'sidebar.panellist', id: featurePanelId(entry.id), order: entry.order, label: entry.label,
  }, featureIcon(entry.icon, entry.id)))));
  ctx.effect(() => ctx.slots.inject('sidebar.panellist.trailing', () => ctx.slots.register({
    name: 'sidebar.panellist.trailing', id: featurePanelId('my-sessions'),
  }, MySessionsTrailing)));
  ctx.effect(() => ctx.slots.inject('main', () => SIDEBAR_ENTRIES.map(entry => {
    const id = featurePanelId(entry.id);
    if (entry.id === 'my-sessions') return ctx.slots.register({ name: 'main', key: id }, MySessionsPanel);
    return ctx.slots.register({ name: 'main', key: id }, () => <FeaturePanel featureId={entry.id} />);
  })));
}
