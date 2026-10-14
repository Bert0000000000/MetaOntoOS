import { useState } from 'react';
import { Arrow } from '../../components/Icon';
const problems = [
  { title: '系统很多，业务全貌却很模糊。', subtitle: '数据孤岛', solution: '让同一个业务对象，连接不同系统。', detail: '用统一对象识别与业务关系组织分散记录，保留来源、权威取值与冲突信息，让分析回到完整业务上下文。', source: ['CRM 客户', 'ERP 订单', '业务记录'], result: '统一业务对象', outcome: '看清关联与来源' },
  { title: '知识留在人脑，协作依赖经验。', subtitle: '知识断层', solution: '把经验沉淀为可理解的业务模型。', detail: '结合业务人员知识和企业数据，通过自然语言与可视化建模表达对象、关系与规则，让业务语言成为团队与 AI 的共同依据。', source: ['业务经验', '企业规则', '工作流程'], result: '共享业务语义', outcome: '形成共同认知' },
  { title: 'AI 能回答，却很难参与真实工作。', subtitle: '智能脱节', solution: '让智能协作进入有依据的业务上下文。', detail: '将本体、知识和受控工具带入工作台，连接分析、决策与经授权的业务行动，保留必要的人类确认与结果核对。', source: ['业务上下文', '知识与工具', '授权规则'], result: '智能协作', outcome: '从分析走向行动' },
  { title: '变化越来越快，系统却难以跟上。', subtitle: '变化成本', solution: '围绕业务模型，组织应用与动作。', detail: '让应用、流程和表单与共享业务定义关联，在模型迭代时明确版本与影响，使业务表达和应用建设一起演进。', source: ['本体定义', '应用流程', '业务表单'], result: '业务应用', outcome: '支持持续演进' },
];
export function ProblemExplorer() {
  const [selected, select] = useState(0), current = problems[selected];
  return <div className="problem-explorer motion-step">
    <div className="problem-choices" aria-label="选择企业问题">{problems.map((problem, index) => <button key={problem.subtitle} type="button" aria-pressed={selected === index} className={selected === index ? 'problem-choice selected' : 'problem-choice'} onClick={() => select(index)}><span className="problem-number">0{index + 1}</span><span><small>{problem.subtitle}</small><strong>{problem.title}</strong></span><Arrow /></button>)}</div>
    <div className="problem-answer" data-spotlight aria-live="polite" key={selected}><span className="micro-label">CONNECT THE CONTEXT</span><h3>{current.solution}</h3><p>{current.detail}</p>
      <div className="problem-map" role="img" aria-label={`方案示意：${current.source.join('、')}连接${current.result}，${current.outcome}`}><div className="problem-source">{current.source.map(source => <span key={source}>{source}</span>)}</div><div className="problem-links" aria-hidden="true"><svg viewBox="0 0 100 170" preserveAspectRatio="none"><path d="M0 25C60 25 40 85 100 85M0 85H100M0 145C60 145 40 85 100 85" />{['M0 25C60 25 40 85 100 85', 'M0 85H100', 'M0 145C60 145 40 85 100 85'].map(path => <path key={path} className="problem-flow ambient-motion" pathLength="100" d={path} />)}</svg></div><div className="problem-core ambient-motion"><span className="core-symbol">◇</span><strong>{current.result}</strong><span>{current.outcome}</span></div></div>
      <span className="illustration-caption">业务关系概念示意</span>
    </div>
  </div>;
}
