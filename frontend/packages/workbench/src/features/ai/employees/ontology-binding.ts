import type {EmployeeOntologyBinding} from '../../../contracts/employee-config.ts';

/** A published ontology model version as listed by the workspace kernel directory. */
export interface OntologyVersionOption {
  modelId: string;
  version: string;
  digest: string;
  revision: number;
  status: 'draft' | 'published' | 'retired';
  active: boolean;
  workspaceActive: boolean;
}

const modelIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
const digestPattern = /^[a-f0-9]{64}$/;

function string(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function parseItem(raw: unknown): OntologyVersionOption | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>, modelId = string(value.modelId), version = string(value.version), digest = string(value.digest);
  if (!modelId || !modelIdPattern.test(modelId) || !version || version.length > 200 || !digest || !digestPattern.test(digest)) return null;
  if (!Number.isSafeInteger(value.revision) || (value.revision as number) < 1) return null;
  if (value.status !== 'draft' && value.status !== 'published' && value.status !== 'retired') return null;
  return {modelId, version, digest, revision: value.revision as number, status: value.status, active: value.active === true, workspaceActive: value.workspaceActive === true};
}

/** Strict directory parse: malformed entries are dropped rather than guessed at. */
export function parseOntologyVersions(value: unknown): OntologyVersionOption[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const items = (value as {items?: unknown}).items;
  if (!Array.isArray(items)) return [];
  return items.map(parseItem).filter((item): item is OntologyVersionOption => item !== null);
}

/**
 * Employees may bind any published model version, including an older version kept published for an
 * existing partner release. The active flag only labels the workspace pointer; it does not gate the
 * choice. Draft and retired records are never offered.
 */
export function publishedOntologyVersions(items: OntologyVersionOption[]): OntologyVersionOption[] {
  return items.filter(item => item.status === 'published');
}

/** Active published versions only, used where the current workspace pointer matters. */
export function activeOntologyVersions(items: OntologyVersionOption[]): OntologyVersionOption[] {
  return publishedOntologyVersions(items).filter(item => item.active);
}

export function bindingKey(binding: EmployeeOntologyBinding): string {
  return `${binding.modelId}@${binding.version}`;
}

export function bindingFromKey(key: string): EmployeeOntologyBinding | null {
  const separator = key.lastIndexOf('@');
  if (separator < 1) return null;
  const modelId = key.slice(0, separator), version = key.slice(separator + 1);
  if (!modelIdPattern.test(modelId) || !version.trim() || version.length > 200 || /[\r\n]/.test(version)) return null;
  return {modelId, version};
}

export async function loadOntologyVersions(fetcher: typeof fetch = globalThis.fetch, signal?: AbortSignal, baseUrl = '/metaontoos-platform/ontology-kernel-api'): Promise<OntologyVersionOption[]> {
  const root = baseUrl.replace(/\/$/, ''), items: OntologyVersionOption[] = [];
  for (let page = 1; page <= 20; page += 1) {
    const response = await fetcher(`${root}/models?page=${page}&pageSize=50`, {headers: {Accept: 'application/json'}, signal, credentials: 'same-origin'});
    if (!response.ok) throw new Error(`本体版本目录读取失败（HTTP ${response.status}）。`);
    const body: unknown = await response.json();
    items.push(...parseOntologyVersions(body));
    const pagination = body && typeof body === 'object' && !Array.isArray(body) ? (body as {pagination?: {totalPages?: unknown}}).pagination : undefined;
    const totalPages = pagination && Number.isSafeInteger(pagination.totalPages) ? Number(pagination.totalPages) : 1;
    if (page >= totalPages) break;
  }
  return items;
}
