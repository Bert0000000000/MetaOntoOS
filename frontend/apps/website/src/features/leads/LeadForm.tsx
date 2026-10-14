import { useEffect, useState } from 'react';
import { Arrow, Check } from '../../components/Icon';
import { focusOptions, readLead, saveLead, removeLead, type LeadInput, type LeadRecord } from './lead-store';
const empty: LeadInput = { name: '', company: '', contact: '', focus: '整体平台规划', message: '', consent: false };

export function LeadForm() {
  const [form, setForm] = useState<LeadInput>(empty);
  const [record, setRecord] = useState<LeadRecord | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  useEffect(() => { try { const saved = readLead(window.localStorage); if (saved) { setRecord(saved); setForm(saved); } } catch { /* Save provides an actionable storage error. */ } }, []);
  const update = <K extends keyof LeadInput>(field: K, value: LeadInput[K]) => setForm(current => ({ ...current, [field]: value }));
  function submit(event: React.FormEvent) {
    event.preventDefault(); setError('');
    try { setRecord(saveLead(form, window.localStorage)); setEditing(false); } catch (error) { setError(error instanceof Error ? error.message : '登记保存失败，请重试。'); }
  }
  function clear() {
    try { removeLead(window.localStorage); setRecord(null); setForm(empty); setError(''); setEditing(false); } catch (error) { setError(error instanceof Error ? error.message : '无法删除登记。'); }
  }
  function download() {
    if (!record) return;
    const blob = new Blob([JSON.stringify({ title: 'MetaOntoOS 意向沟通登记（浏览器本地副本）', ...record }, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob), anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'metaontoos-intent.json'; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="lead-panel" data-testid="lead-panel">
    <div className="lead-panel-heading"><span className="micro-label">LET’S CONNECT</span><h3>意向沟通登记</h3></div>
    <p className="lead-local-note">当前登记仅保存至此浏览器，不会发送给团队。你可以导出副本，待联系方式公布后用于沟通。</p>
    {record && !editing ? <div className="lead-saved" role="status">
      <span className="success-mark"><Check /></span><h4>已保存在此浏览器</h4><p>{record.company} · {record.name}</p><p>{record.focus} · {record.contact}</p>
      <div className="lead-saved-actions"><button className="button button-light" type="button" onClick={download}>导出登记副本 <Arrow /></button><button className="text-button" type="button" onClick={() => setEditing(true)}>修改登记</button><button className="text-button" type="button" onClick={clear}>删除本地登记</button></div>
    </div> : <form onSubmit={submit} className="lead-form">
      <div className="field-pair"><label>姓名<input name="name" autoComplete="name" maxLength={60} required placeholder="如何称呼你" value={form.name} onChange={event => update('name', event.target.value)} /></label><label>企业名称<input name="company" autoComplete="organization" maxLength={120} required placeholder="你的企业或团队" value={form.company} onChange={event => update('company', event.target.value)} /></label></div>
      <label>联系方式<input name="contact" maxLength={120} required placeholder="邮箱或联系电话" value={form.contact} onChange={event => update('contact', event.target.value)} /></label>
      <label><span id="lead-focus-label">关注方向</span><select name="focus" aria-labelledby="lead-focus-label" value={form.focus} onChange={event => update('focus', event.target.value)}>{focusOptions.map(option => <option key={option}>{option}</option>)}</select></label>
      <label>需求说明 <span className="optional">选填</span><textarea name="message" rows={3} maxLength={1500} placeholder="你希望解决什么业务问题？" value={form.message} onChange={event => update('message', event.target.value)} /></label>
      <label className="consent"><input name="consent" type="checkbox" required checked={form.consent} onChange={event => update('consent', event.target.checked)} /><span>我同意在此浏览器保存填写的信息，了解此登记尚未发送给平台团队。</span></label>
      <button className="button button-light lead-submit" type="submit">{editing ? '更新本地登记' : '保存意向登记'}<Arrow /></button>
    </form>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
