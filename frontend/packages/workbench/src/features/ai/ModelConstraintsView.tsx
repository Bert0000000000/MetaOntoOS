import React from 'react';
import type {ModelConfig,ModelTaskType} from '../../contracts/ai.ts';
import {hasModelConstraints,modelParameterIssue} from '../../contracts/model-config.ts';
export const modelTaskLabels:Record<ModelTaskType,string>={conversation:'对话',analysis:'分析',extraction:'信息提取',generation:'内容生成'};
export function ModelConstraintsView({config}:{config:ModelConfig}){
 if(!hasModelConstraints(config))return <p data-testid="ai-model-constraints">尚未配置执行参数。该配置仅登记接入信息；请显式保存参数并重新发布，旧版本内容保留。</p>;
 const issue=modelParameterIssue(config);
 return <section data-testid="ai-model-constraints" aria-label="模型调用约束"><h3>调用约束声明</h3><p>以下是已保存的预算与任务范围声明，并非提供方实测容量或调用用量；实际执行尚未开放。</p><dl><dt>上下文上限（Token）</dt><dd>{config.contextLimit}</dd><dt>最大输出（Token）</dt><dd>{config.maxOutputTokens}</dd><dt>Temperature</dt><dd>{config.parameters.temperature??'未指定（遵循提供方默认值）'}</dd><dt>适用任务</dt><dd>{config.taskTypes.map(task=>modelTaskLabels[task]).join('、')}</dd></dl>{issue&&<p role="alert">{issue}</p>}</section>;
}
