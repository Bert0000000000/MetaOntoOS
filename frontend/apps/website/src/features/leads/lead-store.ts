export type LeadInput = { name: string; company: string; contact: string; focus: string; message: string; consent: boolean };
export type LeadRecord = LeadInput & { id: string; createdAt: string };
export type LeadStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const focusOptions = ['业务建模', '数据集成', 'AI 智能协作', '业务应用', '整体平台规划'] as const;
const key = 'metaontoos.intent.local.v1';

export function validateLead(input: LeadInput): LeadInput {
  if (input.consent !== true) throw new Error('请先同意在此浏览器保存登记信息。');
  const name = input.name.trim(), company = input.company.trim(), contact = input.contact.trim(), message = input.message.trim();
  if (!name || name.length > 60) throw new Error('请填写不超过60字的姓名。');
  if (!company || company.length > 120) throw new Error('请填写不超过120字的企业名称。');
  const telephone = /^\+?[\d\s()\-]{6,30}$/.test(contact) && contact.replace(/\D/g, '').length >= 6;
  if (contact.length > 120 || (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) && !telephone)) throw new Error('请填写有效的联系方式（邮箱或电话）。');
  if (!focusOptions.includes(input.focus as typeof focusOptions[number])) throw new Error('请选择关注方向。');
  if (message.length > 1500) throw new Error('需求说明请控制在1500字以内。');
  return { name, company, contact, focus: input.focus, message, consent: true };
}
export function saveLead(input: LeadInput, storage: LeadStorage): LeadRecord {
  const record = { ...validateLead(input), id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  try { storage.setItem(key, JSON.stringify(record)); } catch { throw new Error('无法在浏览器保存登记，请检查存储设置后重试。'); }
  return record;
}
export function readLead(storage: Pick<LeadStorage, 'getItem'>): LeadRecord | null {
  try {
    const raw = storage.getItem(key); if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || !value) return null;
    const record = value as LeadRecord;
    if (![record.name, record.company, record.contact, record.focus, record.message, record.id, record.createdAt].every(item => typeof item === 'string') || !/^[a-f\d-]{36}$/i.test(record.id) || !Number.isFinite(Date.parse(record.createdAt))) return null;
    return { ...validateLead(record), id: record.id, createdAt: record.createdAt };
  } catch { return null; }
}
export function removeLead(storage: LeadStorage) {
  try { storage.removeItem(key); } catch { throw new Error('无法删除本地登记，请检查浏览器存储设置。'); }
}
