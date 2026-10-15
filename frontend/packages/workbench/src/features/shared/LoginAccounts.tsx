import { NativeSelect } from '../../ui/NativeSelect';
import React, { useEffect, useRef, useState } from 'react';
import type { AuthService, LoginAccount } from '../../contracts/auth.ts';
import type { Principal } from '../../contracts/shared.ts';
import { AuthServiceError, createHttpAuthService } from '../../services/http-auth-service.ts';
import { Field, useWorkbenchUI } from '../../ui/WorkbenchUI';

export function LoginAccounts({ members, canManage, readonly = false, service }: { members: Principal[]; canManage: boolean; readonly?: boolean; service?: AuthService }): JSX.Element {
  const { Button, Input } = useWorkbenchUI();
  const [auth] = useState(() => service ?? createHttpAuthService());
  const [accounts, setAccounts] = useState<LoginAccount[] | null>(null);
  const [principalId, setPrincipalId] = useState(''), [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(''), [denied, setDenied] = useState(false), [refreshRequired, setRefreshRequired] = useState(false);
  const active = useRef(false), revision = useRef(0), pending = useRef<AbortController | null>(null), busyRef = useRef(false);
  const allowed = canManage && !readonly;
  const eligible = members.filter(member => member.kind === 'human' && member.status === 'active' && !accounts?.some(account => account.principalId === member.id));
  useEffect(() => {
    active.current = true;
    busyRef.current = false; setBusy(false); setPassword('');
    if (allowed) void refresh();
    else { setAccounts(null); setPassword(''); setLoading(false); }
    return () => { active.current = false; revision.current++; pending.current?.abort(); };
  }, [auth, allowed]);
  useEffect(() => {
    if (principalId && !members.some(member => member.id === principalId && member.kind === 'human' && member.status === 'active' && !accounts?.some(account => account.principalId === member.id))) { setPrincipalId(''); setPassword(''); }
  }, [members, accounts, principalId]);
  async function refresh(): Promise<void> {
    if (!allowed || busyRef.current) return;
    const current = ++revision.current, abort = new AbortController();
    pending.current?.abort(); pending.current = abort; setLoading(true); setError('');
    try {
      const bindings = await auth.accounts(abort.signal);
      if (!active.current || abort.signal.aborted || current !== revision.current) return;
      setAccounts(bindings); setDenied(false); setRefreshRequired(false);
    } catch (failure) {
      if (!active.current || abort.signal.aborted || current !== revision.current) return;
      setError(failure instanceof Error ? failure.message : '登录账号读取失败，请重试。');
      if (failure instanceof AuthServiceError && failure.status === 403) setDenied(true);
    } finally { if (active.current && !abort.signal.aborted && current === revision.current) setLoading(false); }
  }
  async function create(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!allowed || denied || loading || busyRef.current || !accounts || refreshRequired || !eligible.some(member => member.id === principalId)) return;
    const current = ++revision.current, abort = new AbortController();
    pending.current?.abort(); pending.current = abort; busyRef.current = true; setBusy(true); setError(''); setNotice('');
    let created = false;
    try {
      const binding = await auth.createAccount({ principalId, email: email.trim(), password }, abort.signal);
      if (!active.current || abort.signal.aborted || current !== revision.current) return;
      created = true;
      setAccounts(previous => [...(previous || []).filter(item => item.id !== binding.id), binding]);
      setPrincipalId(''); setEmail(''); setPassword(''); setNotice('登录账号已创建。');
      const bindings = await auth.accounts(abort.signal);
      if (active.current && !abort.signal.aborted && current === revision.current) setAccounts(bindings);
    } catch (failure) {
      if (!active.current || abort.signal.aborted || current !== revision.current) return;
      setError(created ? '登录账号已创建，绑定列表刷新未完成，请刷新核对。' : failure instanceof Error ? failure.message : '账号创建未完成，请刷新账号绑定后核对。');
      if (failure instanceof AuthServiceError) {
        if (failure.status === 403) setDenied(true);
        if (failure.uncertain || failure.status === 409) setRefreshRequired(true);
      }
    } finally {
      if (active.current && !abort.signal.aborted && current === revision.current) { setPassword(''); busyRef.current = false; setBusy(false); }
    }
  }
  const disabled = loading || busy || !accounts || refreshRequired;
  return <section className="moo-shared-panel" aria-labelledby="login-accounts-title" aria-busy={busy || loading}>
    <div className="moo-shared-panel-head"><h2 id="login-accounts-title">登录账号</h2>{allowed && <Button size="sm" disabled={busy || loading} onClick={() => { void refresh(); }}>刷新账号绑定</Button>}</div>
    {!allowed || denied ? <div className="moo-shared-content"><p>当前权限无法管理登录账号。</p>{error && <p role="alert" className="moo-shared-error">{error}</p>}</div> : <>
      {accounts?.length ? <div className="moo-shared-table-wrap"><table><thead><tr><th>人员</th><th>登录邮箱</th><th>账号标识</th></tr></thead><tbody>{accounts.map(account => <tr key={account.id}><td>{members.find(member => member.id === account.principalId)?.name || account.principalId}</td><td>{account.email}</td><td>{account.id}</td></tr>)}</tbody></table></div> : <div className="moo-shared-content"><p role={loading ? 'status' : undefined}>{loading ? '正在读取登录账号…' : accounts ? '暂无登录账号绑定。' : '请刷新账号绑定后再创建。'}</p></div>}
      <div className="moo-shared-content">
        <p className="moo-shared-note">为已登记的有效人员开通平台登录账号。当前原生工作台仅共享配置管理员可进入。</p>
        <form className="moo-shared-form" onSubmit={event => { void create(event); }} aria-label="创建登录账号" aria-busy={busy}>
          <Field label="绑定人员"><NativeSelect required value={principalId} onChange={event => setPrincipalId(event.target.value)} disabled={disabled}><option value="">选择已登记人员</option>{eligible.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</NativeSelect></Field>
          <Field label="登录邮箱"><Input name="email" type="email" autoComplete="off" inputMode="email" required value={email} onChange={event => setEmail(event.target.value)} disabled={disabled} placeholder="人员用于登录的工作邮箱" /></Field>
          <Field label="初始密码" hint="12 至 128 位，包含大小写字母、数字和符号。"><Input name="newAccountPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} disabled={disabled} /></Field>
          <div style={{ gridColumn: '1 / -1' }}><Button variant="primary" type="submit" disabled={disabled || !principalId}>{busy ? '正在创建…' : '创建登录账号'}</Button></div>
        </form>
        {error && <p role="alert" className="moo-shared-error">{error}</p>}{notice && <p role="status" className="moo-shared-notice">{notice}</p>}
        {refreshRequired && <p className="moo-shared-note">请先刷新账号绑定并核对创建结果，再重新填写初始密码。</p>}
      </div>
    </>}
  </section>;
}
