import React, { useEffect, useRef, useState, type FormEvent } from 'react';
import { Brand } from '../../components/Brand';
import { createHttpAuthService, SESSION_EXPIRED_EVENT } from '../../../../../packages/workbench/src/services/http-auth-service';
import { createHttpPersonalAiService, PersonalAiError } from '../../../../../packages/workbench/src/services/http-personal-ai-service';
import type { AccountSession } from '../../../../../packages/workbench/src/contracts/auth';
import type { PersonalAiCommand, PersonalAiProvider, PersonalAiProviderKind, PersonalAiSnapshot } from '../../../../../packages/workbench/src/contracts/personal-ai';
const empty = () => ({ id: crypto.randomUUID() as string, name: '', kind: 'deepseek' as PersonalAiProviderKind, baseUrl: 'https://api.deepseek.com', models: 'deepseek-chat', apiKey: '', removeApiKey: false });
export function PersonalAiPage({ embedded = false }: { embedded?: boolean } = {}) {
    const [auth] = useState(() => createHttpAuthService());
    const [session, setSession] = useState<AccountSession | null>(null), [data, setData] = useState<PersonalAiSnapshot | null>(null), [form, setForm] = useState(empty), [editing, setEditing] = useState(false), [busy, setBusy] = useState(true), [message, setMessage] = useState(''), [reload, setReload] = useState(0);
    const generation = useRef(0), pending = useRef<AbortController | null>(null), busyRef = useRef(false), accountId = useRef('');
    const advanced = useRef<HTMLDetailsElement>(null);
    const login = '/website/login?returnTo=%2Fwebsite%2Fai-settings';
    function clear() { generation.current++; pending.current?.abort(); setData(null); setSession(null); setForm(empty()); setEditing(false); busyRef.current = false; setBusy(false); accountId.current = ''; }
    useEffect(() => {
        const current = ++generation.current, abort = new AbortController();
        pending.current = abort;
        setBusy(true);
        busyRef.current = true;
        setForm(v => ({ ...v, apiKey: '' }));
        setMessage('');
        const expire = () => { clear(); setMessage('会话已失效，请重新登录。'); };
        window.addEventListener(SESSION_EXPIRED_EVENT, expire);
        void (async () => { try {
            const user = await auth.session(abort.signal);
            if (abort.signal.aborted || current !== generation.current)
                return;
            if (!user) {
                clear();
                return;
            }
            if (accountId.current && accountId.current !== user.user.id) {
                setData(null);
                setForm(empty());
                setEditing(false);
            }
            accountId.current = user.user.id;
            setSession(user);
            const value = await createHttpPersonalAiService({accountId:user.user.id}).load(abort.signal);
            const verified = await auth.session(abort.signal);
            if (abort.signal.aborted || current !== generation.current)
                return;
            if (!verified || verified.user.id !== user.user.id) {
                clear();
                setMessage('账号已变化，请重新加载。');
                return;
            }
            setData(value);
        }
        catch {
            if (!abort.signal.aborted && current === generation.current)
                setMessage('暂时无法读取个人设置，请重新加载或登录。');
        }
        finally {
            if (!abort.signal.aborted && current === generation.current) {
                setBusy(false);
                busyRef.current = false;
            }
        } })();
        const focus = () => { setForm(v => ({ ...v, apiKey: '' })); setData(null); setReload(n => n + 1); };
        window.addEventListener('focus', focus);
        return () => { generation.current++; abort.abort(); pending.current?.abort(); window.removeEventListener(SESSION_EXPIRED_EVENT, expire); window.removeEventListener('focus', focus); };
    }, [auth, reload]);
    useEffect(() => { if (!session)
        return; const timer = setTimeout(() => { clear(); setMessage('会话已失效，请重新登录。'); }, Math.max(0, Date.parse(session.expiresAt) - Date.now())); return () => clearTimeout(timer); }, [session]);
    async function mutate(command: PersonalAiCommand) {
        if (busyRef.current || !session)
            return;
        busyRef.current = true;
        setBusy(true);
        setMessage('');
        const current = ++generation.current, abort = new AbortController(), owner = session.user.id;
        pending.current = abort;
        try {
            const verified = await auth.session(abort.signal);
            if (!verified || verified.user.id !== owner) {
                clear();
                setMessage('账号已变化，请重新登录。');
                return;
            }
            const next = await createHttpPersonalAiService({accountId:owner}).command(command, abort.signal);
            if (abort.signal.aborted || current !== generation.current)
                return;
            setForm(value => ({ ...value, apiKey: '' }));
            const after = await auth.session(abort.signal);
            if (abort.signal.aborted || current !== generation.current)
                return;
            if (!after || after.user.id !== owner) {
                clear();
                setMessage('账号已变化，请重新登录。');
                return;
            }
            setSession(after);
            setData(next);
            setForm(empty());
            setEditing(false);
            if (advanced.current)
                advanced.current.open = false;
            setMessage('配置已保存。');
        }
        catch (error) {
            if (!abort.signal.aborted && current === generation.current)
                setMessage(error instanceof PersonalAiError ? error.message : '保存结果尚未确认，请重新读取并核对后再操作。');
        }
        finally {
            if (current === generation.current) {
                setForm(value => ({ ...value, apiKey: '' }));
                setBusy(false);
                busyRef.current = false;
            }
        }
    }
    function edit(provider: PersonalAiProvider) { setForm({ ...provider, models: provider.models.join('\n'), apiKey: '', removeApiKey: false }); setEditing(true); setMessage(''); }
    function save(event: FormEvent) { event.preventDefault(); if (!data)
        return; void mutate({ revision: data.state.revision, action: 'provider-save', payload: { id: form.id, name: form.name, kind: form.kind, baseUrl: form.baseUrl, models: form.models.split(/[,\n]/).map(s => s.trim()).filter(Boolean), ...(form.removeApiKey ? { removeApiKey: true } : form.apiKey ? { apiKey: form.apiKey } : {}) } }); }
    async function logout() {
        clear();
        // Settle the old session cookie before offering another login in this page.
        const current = generation.current, abort = new AbortController();
        pending.current = abort;
        busyRef.current = true;
        setBusy(true);
        setMessage('正在退出…');
        try {
            await auth.logout(abort.signal);
            if (!abort.signal.aborted && current === generation.current)
                setMessage('已退出账号。');
        } catch {
            if (!abort.signal.aborted && current === generation.current)
                setMessage('退出结果尚未确认，请重新登录核对会话。');
        } finally {
            if (!abort.signal.aborted && current === generation.current) {
                busyRef.current = false;
                setBusy(false);
            }
        }
    }
    return <main className={'personal-ai' + (embedded ? ' personal-ai--embedded' : '')}>{!embedded && <header><a href="/website/"><Brand compact/></a><a href="/website/">返回官网</a></header>}<div className="personal-ai-title">{!embedded && <span>ACCOUNT / AI</span>}<h1>{embedded ? 'AI 配置' : '个人 AI 设置'}</h1><p>每个账号使用自己的模型 API Key。</p></div>
 <section className="personal-ai-account"><div><strong>{session ? '当前账号' : '账号验证'}</strong><p>{session?.user.email ?? (busy ? '正在验证会话…' : '请登录后管理个人配置。')}</p></div>{session ? !embedded && <button onClick={() => void logout()}>退出账号</button> : !busy && <a href={login}>登录个人账号</a>}<button disabled={busy} onClick={() => setReload(n => n + 1)}>重新读取</button></section>
 {message && <p role="status" className="personal-ai-message">{message}</p>}
 {session && data && <><aside className="personal-ai-status"><strong>已保存修订 {data.state.revision}</strong><p>配置已保存，个人运行环境接入后生效；当前尚未启用模型调用。设置仅属于当前账号。</p></aside><div className="personal-ai-grid"><section className="personal-ai-card"><h2>我的提供商</h2>{!data.state.providers.length && <p>暂无提供商，请添加你的个人配置。</p>}{data.state.providers.map(p => <article key={p.id}><h3>{p.name}</h3><p>{p.kind === 'deepseek' ? 'DeepSeek 协议配置' : 'OpenAI 兼容协议配置'} · {p.hasApiKey ? 'Key 已保存' : '未配置 Key'}</p><p className="personal-ai-url">{p.baseUrl}</p><button disabled={busy} onClick={() => edit(p)}>编辑 {p.name}</button><button disabled={busy} onClick={() => void mutate({ revision: data.state.revision, action: 'provider-delete', payload: { id: p.id } })}>删除 {p.name}</button><label>默认模型<select aria-label={'默认模型 ' + p.name} value={data.state.defaultProviderId === p.id ? data.state.defaultModel ?? '' : ''} disabled={busy} onChange={e => { if (e.target.value)
            void mutate({ revision: data.state.revision, action: 'default-set', payload: { providerId: p.id, model: e.target.value } }); }}><option value="">选择已列出的模型</option>{p.models.map(m => <option key={m} value={m}>{m}</option>)}</select></label>{data.state.defaultProviderId === p.id && <p>当前默认：{data.state.defaultModel}</p>}</article>)}</section>
 <section className="personal-ai-card"><h2>{editing ? '编辑提供商' : '添加提供商'}</h2><form onSubmit={save} autoComplete="off"><fieldset disabled={busy}><details ref={advanced}><summary>高级设置</summary><label>提供商标识<input pattern="[A-Za-z0-9][A-Za-z0-9_-]{0,79}" maxLength={80} readOnly={editing} value={form.id} onChange={e => setForm({ ...form, id: e.target.value || crypto.randomUUID() })}/></label><small>已自动生成唯一标识，通常无需修改。</small></details><label>名称<input required maxLength={120} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/></label><label>协议<select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as PersonalAiProviderKind })}><option value="deepseek">DeepSeek</option><option value="openai-compatible">OpenAI 兼容</option></select></label><label>API 地址<input required type="url" maxLength={2048} value={form.baseUrl} onChange={e => setForm({ ...form, baseUrl: e.target.value })}/></label><label>模型列表<textarea aria-label="模型列表" required value={form.models} onChange={e => setForm({ ...form, models: e.target.value })}/><small>每行一个模型，或使用英文逗号分隔。</small></label><label>API Key<input aria-label="API Key" type="password" autoComplete="new-password" disabled={form.removeApiKey} value={form.apiKey} onChange={e => setForm({ ...form, apiKey: e.target.value })}/><small>留空保留已存 Key；从不回填已存值。提交后清空。</small></label><label className="personal-ai-check"><input type="checkbox" checked={form.removeApiKey} onChange={e => setForm({ ...form, removeApiKey: e.target.checked, apiKey: '' })}/>明确移除已保存 Key</label><div className="personal-ai-actions"><button type="submit">保存提供商</button><button type="button" onClick={() => { setForm(empty()); setEditing(false); }}>清空表单</button></div></fieldset></form></section></div></>}
 </main>;
}
