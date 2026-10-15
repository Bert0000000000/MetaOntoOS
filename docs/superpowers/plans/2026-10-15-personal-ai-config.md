# Personal AI Configuration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver module 1 of the approved per-user dsh design: authenticated users persist and manage their own model settings and encrypted API Keys, with real database and browser evidence.

**Architecture:** Keep the current shared native dsh administrator gate unchanged. Add an account-owned personal configuration API behind the existing verified identity, expose a bounded same-origin host proxy, and provide `/website/ai-settings` independently of native dsh admission. The response explicitly reports `runtime.status='not-connected'` and `appliedRevision=null`; this module does not apply personal configuration to the shared dsh host.

**Tech Stack:** Existing NestJS/Fastify, Drizzle, PostgreSQL, AES-256-GCM vault primitives, React/TypeScript/Vite and Node/Playwright. Preserve the pinned `@deepseek-ai/dsh@0.2.1-alpha.2` core.

**Spec:** `docs/superpowers/specs/2026-10-15-dsh-per-user-runtime-design.md`, especially sections 1, 5.1, 9, 10 and delivery module 1 in section 11. Runtime provisioning and native consumption belong to the next module.

## Global Constraints

- Each user uses their own model API Key; no administrator, platform or other-user fallback.
- Ownership comes exclusively from verified `(workspaceId, accountId)` and its bound `principalId`; browser input cannot choose the owner.
- Personal-AI reads and writes also require an expected-account equality assertion against the verified cookie account; this assertion can reject a switched-account request and can never select the owner or grant access.
- Personal settings do not require `shared.manage`; inactive accounts and expired/revoked sessions fail closed.
- Existing Key values never appear in read responses, browser storage, logs or error text.
- Encrypted material is authenticated against workspace, account, provider and credential version.
- No model network request on page load, login or configuration save. Connection tests are outside module 1.
- Saving configuration is not runtime application. Show `not-connected` and no applied revision.
- Preserve shared services, existing accounts/data/home and unrelated work. Test in a separately created database; never reset production schemas or reuse the live home.
- Keep official dsh core unchanged and all changes in this feature worktree.

## Contract shared by both tasks

Create `frontend/packages/workbench/src/contracts/personal-ai.ts` as the single contract owner:

```ts
export type PersonalAiProviderKind = 'deepseek' | 'openai-compatible';
export interface PersonalAiProvider {
  id: string; name: string; kind: PersonalAiProviderKind; baseUrl: string;
  models: string[]; hasApiKey: boolean; credentialVersion: number; updatedAt: string;
}
export interface PersonalAiState {
  revision: number; providers: PersonalAiProvider[];
  defaultProviderId: string | null; defaultModel: string | null;
}
export interface PersonalAiSnapshot {
  state: PersonalAiState;
  runtime: { status: 'not-connected'; appliedRevision: null };
}
export type PersonalAiCommand =
  | { revision: number; action: 'provider-save'; payload: {
      id: string; name: string; kind: PersonalAiProviderKind; baseUrl: string;
      models: string[]; apiKey?: string; removeApiKey?: boolean;
    } }
  | { revision: number; action: 'provider-delete'; payload: { id: string } }
  | { revision: number; action: 'default-set'; payload: { providerId: string; model: string } };
export interface PersonalAiService {
  load(signal?: AbortSignal): Promise<PersonalAiSnapshot>;
  command(input: PersonalAiCommand, signal?: AbortSignal): Promise<PersonalAiSnapshot>;
}
```

`apiKey` omission preserves the stored Key; `removeApiKey=true` explicitly removes it and cannot accompany a new Key. Empty Key input is rejected. Saving defaults requires an existing provider and listed model, and deleting the selected provider clears both defaults. Provider identifiers may be the same across accounts; access remains account-bound. Responses never include `apiKey`, encrypted envelopes or private credential references. Protocol names are stored configuration intents here, not claims of native provider compatibility.

### Task 1: Account-owned persistence, API and bounded host proxy

**Files:**
- Create `backend/src/personal-ai/{domain,schema,repository}.ts`.
- Create `backend/migrations/0005_personal_ai.sql` and `backend/scripts/migrate-personal-ai.mjs`.
- Create the contract above and backend tests `personal-ai-domain.test.ts`, `personal-ai-api.test.ts`.
- Modify `backend/src/app.ts`, `backend/src/config.ts`, `backend/tests/config.test.ts`, `backend/package.json`, `backend/scripts/configure-ci.mjs`.
- Create `integrations/dsh-workbench/src/personal-ai-api-host.mjs` and `test/personal-ai-api-host.test.mjs`.
- Modify integration `src/host.mjs`, `src/account-webserver.mjs` and build source manifests as needed.

**Interfaces:**
- Consumes existing `VerifiedIdentity`, `RuntimeConfig`, actor-session checks, vault encryption and private same-origin host transport.
- Produces `PersonalAiRepository.load(actor)` and `.command(actor,input)`, and HTTP `GET /api/personal-ai/config`, `POST /api/personal-ai/commands` returning the contract snapshot.
- Browser proxy: `GET /metaontoos-platform/personal-ai-api/config`, `POST /metaontoos-platform/personal-ai-api/commands`.

- [x] Step 1: Write RED tests covering ownership and encryption using existing real PostgreSQL + isolated identity-provider fixtures. Example required behavior:

```ts
const saved = await callAs(alice, 'POST', '/api/personal-ai/commands', {
  revision: 0, action: 'provider-save', payload: {
    id: 'own-provider', name: 'My provider', kind: 'deepseek',
    baseUrl: 'https://api.deepseek.com', models: ['deepseek-chat'], apiKey: aliceKey,
  },
});
assert.equal(saved.statusCode, 200);
assert.equal(saved.body.includes(aliceKey), false);
assert.deepEqual((await callAs(bob, 'GET', '/api/personal-ai/config')).json().state.providers, []);
```

`callAs` is the task's fixture wrapper around Fastify inject using the app transport token and each fixture account cookie. Create it in `personal-ai-api.test.ts` following `account-api.test.ts` rather than inventing production identity headers. Also test unauthenticated/disabled/logout, unknown owner fields, origin rejection, CAS concurrency, versioned Key rotation/removal, restart readback, account/other-workspace RLS denial and database ciphertext tampering.

- [x] Step 2: Run domain/API/proxy tests and record actual expected missing-feature failures before writing implementation.
- [x] Step 3: Implement strict bounded domain validation: at most 16 providers and 64 models/provider; provider id ASCII slug max 80; name max 120; Key 1..4096 characters, no controls; HTTP(S) base URL max 2048, no credentials/query/fragment; bounded model names; no user/owner/unknown fields. No network requests in this API. Store per-account state and separate versioned encrypted Key envelopes transactionally under CAS. FORCE RLS must include workspace and account, with a foreign key to the identity account. Recheck the bound active human and session policy in the transaction.

```ts
const aad = `${workspaceId}:personal-ai:${actor.id}:${provider.id}:${credentialVersion}`;
const envelope = sealSecret(input.apiKey, config.vaultKey, aad);
// Commit metadata, encrypted secret and revision in the same transaction.
```

- [x] Step 4: Add the guarded API controller and same-origin proxy. Forbid caller Authorization/identity headers, ambiguous cookies, query/encoded traversal, wrong methods and oversized bodies. Forward only the platform session cookie, service-owned transport credentials and the explicitly allowed expected-account match precondition. This prefix is delegated through account-webserver so non-admin members can use their own configuration; it must never proxy native dsh or arbitrary API paths. Bound/redact upstream responses so a malformed backend cannot leak submitted or stored secrets.
- [x] Step 5: Support only the receipt-named disposable DB when `NODE_ENV=test` and `METAONTOOS_TEST_DATABASE_NAME` matches `metaontoos_personal_ai_[a-f0-9]{10}`, with host/port/role constraints and production `/postgres` defaults preserved; test rejection without the explicit flags. Add migration to disposable CI setup and npm tests; migrate only the dedicated test database locally. Run new tests, backend typecheck, existing backend account/authorization/shared tests and relevant integration proxy tests. Record exact commands/results, commit scoped files, and self-review.

### Task 2: Personal settings UI, account entry and browser acceptance

**Files:**
- Create `frontend/packages/workbench/src/services/http-personal-ai-service.ts` and its transport tests.
- Create `frontend/apps/website/src/features/personal-ai/PersonalAiPage.tsx` and scoped stylesheet.
- Modify `frontend/apps/website/src/app/App.tsx`, login entry as necessary, and website route handling in `integrations/dsh-workbench/src/website-host.mjs`.
- Register an AI configuration section in the official personal settings panel from `integrations/dsh-workbench/src/client.tsx`, preserving official conversation ownership. The user requested this placement after the initial module; remove the separate sidebar AI link and retain the ordinary-member website route.
- Create `frontend/tests/personal-ai.browser.mjs` and an isolated end-to-end fixture runner under `backend/scripts/` if needed.
- Modify CI browser runner only as required for reproducible module coverage; add `docs/development/2026-10-15-personal-ai-config.md` with facts and limits.

**Interfaces:**
- Consumes Task 1 contract and browser proxy, existing `createHttpAuthService` and account-expiry event.
- Produces `createHttpPersonalAiService({accountId,fetch?})`, `/website/ai-settings` and actual browser evidence. The required accountId comes from the verified session and is sent as a bounded match precondition; the backend rejects a missing/mismatching value before accessing configuration.

- [x] Step 1: Write RED transport and browser tests. The real rendered page must authenticate before loading settings, show account identity, and let a non-admin fixture user save a provider and Key, reload, replace/remove Key, choose defaults and delete provider. A second account must see independent state even with the same provider id.

```ts
const service = createHttpPersonalAiService({ accountId: verifiedSession.account.id, fetch: transport });
const snapshot = await service.load();
assert.equal(snapshot.runtime.status, 'not-connected');
assert.equal(snapshot.runtime.appliedRevision, null);
```

Define the fixture `transport` and verified-session account in its test using a recorded same-origin request, verify the exact credential mode, and reject malformed or secret-bearing responses. Browser tests must use actual backend persistence through the host proxy for core A/B acceptance, not a mocked save endpoint. Include a race that captures A's session precheck, switches the browser cookie to B before dispatching the write at equal revisions, and verifies no configuration or Key row changes for either account. Direct backend tests must reject missing/mismatched expected-account assertions; the proxy forwards only that exact validated assertion alongside its existing fixed transport and session cookie.

- [x] Step 2: Run the tests to demonstrate missing service/route/page behavior.
- [x] Step 3: Implement the validated HTTP client and responsive Chinese settings UI. Show saved revision and clear text that configuration is saved while personal dsh runtime application is pending. Use a password input for a new/replacement Key, never fill a stored value, clear the submitted Key after mutation response or an uncertain result, and clear all form state on account change/expiry/logout/unmount. A conflict keeps non-secret edits for review but never automatically retries a Key mutation. Prevent stale account responses from repainting a new session. Handle keyless providers and unavailable account/API states explicitly.
- [x] Step 4: Add `/website/ai-settings` routing and register the form inside the official personal settings panel through `settings.section`, without a separate sidebar AI link. Anonymous navigation offers login with a fixed allowlisted return destination; an ordinary member must reach the independent personal settings route without passing native dsh admission. Preserve existing default website/login/workbench behavior and block open redirects. Label saved provider protocols without claiming a model request was tested.
- [x] Step 5: Run actual browser interaction at 1440px and 390px, rerender/reload, A/B account switching, Key rotation/removal, defaults, delete, conflict, session expiry and desktop/mobile screenshots. Assert neither stored nor submitted Key occurs in rendered DOM after save, browser storage, screenshots/report/error output. Capture evidence under a dedicated verification directory. Run frontend tests/build/typecheck, backend/new proxy suites and source checks, then commit scoped files and self-review.

## Completion and next module

Both tasks require spec and code-quality review. Run one broad final branch review. Report module 1 as configuration persistence only with real database/browser evidence; do not describe user runtime isolation or provider inference as delivered. Retain the current shared administrator native gate. Show this module for user feedback before implementing the next delivery module defined in the design.


