import { useState } from 'react';
const centers = [
  { name: '本体中心', word: 'ONTOLOGY', glyph: '◇', description: '描述业务对象、关系与规则，形成统一业务认知，关联数据来源与业务语义。' },
  { name: '数据中心', word: 'DATA', glyph: '▤', description: '连接企业数据，按配置获取、同步或查询记录，保留来源与实际操作结果。' },
  { name: 'AI 中心', word: 'INTELLIGENCE', glyph: '✦', description: '组织模型、知识、技能和受控工具，支持人与智能体在业务上下文中协作。' },
  { name: '应用中心', word: 'APPLICATIONS', glyph: '▦', description: '围绕本体组织业务应用、流程、表单与动作，核对授权、必要确认和执行结果。' },
];
export function Architecture() {
  const [selected, select] = useState(0);
  return <div className="architecture-shell motion-step">
    <div className="architecture-top"><div><span className="live-dot ambient-motion" />统一工作台</div><span>人与智能体的共同工作空间</span><b>DeepSeek Harness</b></div>
    <div className="architecture-traces" aria-hidden="true">{centers.map((center, index) => <span key={center.name} className={selected === index ? 'active ambient-motion' : 'ambient-motion'} />)}</div>
    <div className="architecture-centers" aria-label="平台业务中心">{centers.map((center, index) => <button type="button" key={center.name} data-spotlight onClick={() => select(index)} aria-pressed={selected === index} className={selected === index ? 'architecture-center selected' : 'architecture-center'}><span className="architecture-glyph">{center.glyph}</span><strong>{center.name}</strong><small>{center.word}</small><span className="architecture-indicator ambient-motion" /></button>)}</div>
    <div className="architecture-explainer" aria-live="polite" key={selected}><span>0{selected + 1} /</span><strong>{centers[selected].name}</strong><p>{centers[selected].description}</p></div>
    <div className="architecture-shared"><span>共享配置</span><span>组织与成员</span><span>权限策略</span><span>平台配置</span></div>
    <div className="architecture-foundations"><span>企业现有系统</span><span>企业业务数据</span><span>企业知识与规则</span><span>内部 / 外部模型</span></div>
    <div className="architecture-foot"><span>企业独立部署</span><span>业务主责独立 · 按授权协作</span><span>目标架构示意</span></div>
  </div>;
}
