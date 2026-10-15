import type { PersonalAiService, PersonalAiSnapshot } from '../contracts/personal-ai.ts';
import {PERSONAL_AI_ACCOUNT_MATCH_HEADER,isPersonalAiAccountMatch} from '../contracts/personal-ai.ts';
import { notifySessionExpired } from './http-auth-service.ts';
export class PersonalAiError extends Error {
    readonly status: number;
    readonly code: string;
    readonly uncertain: boolean;
    constructor(status: number, code: string, uncertain = false) { super(status === 409 ? '配置已变化，请重新读取后核对编辑内容，再手动保存。' : status === 401 ? '会话已失效，请重新登录。' : status === 403 ? '账号已停用或无法访问个人设置。' : code === 'INVALID_RESPONSE' ? '个人 AI 服务响应无效，请重新读取。' : uncertain ? '保存结果尚未确认，请重新读取并核对后再操作。' : '操作未完成，请检查输入或稍后重试。'); this.status = status; this.code = code; this.uncertain = uncertain; }
}
const object = (v: unknown): v is Record<string, any> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const exact = (v: unknown, keys: string[]): v is Record<string, any> => object(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(v);
const id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v);
const integer = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
function snapshot(value: unknown): PersonalAiSnapshot {
    const invalid = () => { throw new PersonalAiError(502, 'INVALID_RESPONSE', true); };
    if (!exact(value, ['state', 'runtime']) || !exact(value.runtime, ['status', 'appliedRevision']) || value.runtime.status !== 'not-connected' || value.runtime.appliedRevision !== null || !exact(value.state, ['revision', 'providers', 'defaultProviderId', 'defaultModel']))
        return invalid();
    const s = value.state;
    if (!integer(s.revision) || !Array.isArray(s.providers) || s.providers.length > 16)
        return invalid();
    for (const p of s.providers) {
        if (!exact(p, ['id', 'name', 'kind', 'baseUrl', 'models', 'hasApiKey', 'credentialVersion', 'updatedAt']) || !id(p.id) || !text(p.name, 120) || !['deepseek', 'openai-compatible'].includes(p.kind) || !text(p.baseUrl, 2048) || !Array.isArray(p.models) || !p.models.length || p.models.length > 64 || !p.models.every(m => text(m, 200)) || new Set(p.models).size !== p.models.length || typeof p.hasApiKey !== 'boolean' || !integer(p.credentialVersion) || p.hasApiKey && p.credentialVersion < 1 || !text(p.updatedAt, 64) || !Number.isFinite(Date.parse(p.updatedAt)))
            return invalid();
        try {
            const url = new URL(p.baseUrl);
            if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || /[?#]/.test(p.baseUrl))
                return invalid();
        }
        catch {
            return invalid();
        }
    }
    if (new Set(s.providers.map(p => p.id)).size !== s.providers.length)
        return invalid();
    if (!(s.defaultProviderId === null && s.defaultModel === null) && !s.providers.some(p => p.id === s.defaultProviderId && p.models.includes(s.defaultModel)))
        return invalid();
    return value as PersonalAiSnapshot;
}
const contains = (value: unknown, key: string): boolean => typeof value === 'string' ? value.includes(key) : Array.isArray(value) ? value.some(v => contains(v, key)) : object(value) ? Object.values(value).some(v => contains(v, key)) : false;
export function createHttpPersonalAiService(options: {
    accountId: string;
    fetch?: typeof globalThis.fetch;
}): PersonalAiService {
    if (!isPersonalAiAccountMatch(options?.accountId)) throw new PersonalAiError(422,'INVALID_ACCOUNT');
    const accountId=options.accountId;
    const transport = options.fetch ?? globalThis.fetch.bind(globalThis);
    async function request(body?: unknown, signal?: AbortSignal) {
        signal?.throwIfAborted();
        let response: Response;
        try {
            response = await transport('/metaontoos-platform/personal-ai-api/' + (body === undefined ? 'config' : 'commands'), { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(20000)]), headers: { Accept: 'application/json', [PERSONAL_AI_ACCOUNT_MATCH_HEADER]:accountId, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        }
        catch {
            if (signal?.aborted)
                signal.throwIfAborted();
            throw new PersonalAiError(0, 'UNAVAILABLE', body !== undefined);
        }
        if (!response.ok) {
            await response.body?.cancel();
            if (response.status === 401 || response.status === 403)
                notifySessionExpired();
            throw new PersonalAiError(response.status, response.status === 409 ? 'REVISION_CONFLICT' : 'REQUEST_FAILED', response.status >= 500);
        }
        try {
            if (response.headers.get('Content-Type')?.split(';')[0] !== 'application/json')
                throw Error();
            const raw = await response.text();
            signal?.throwIfAborted();
            if (raw.length > 2 * 1024 * 1024)
                throw Error();
            const value = snapshot(JSON.parse(raw));
            const key = object(body) && typeof body.payload?.apiKey === 'string' ? body.payload.apiKey : undefined;
            if (key && contains(value, key))
                throw Error();
            return value;
        }
        catch {
            if (signal?.aborted)
                signal.throwIfAborted();
            throw new PersonalAiError(502, 'INVALID_RESPONSE', body !== undefined);
        }
    }
    return { load: signal => request(undefined, signal), command: (input, signal) => request(input, signal) };
}
