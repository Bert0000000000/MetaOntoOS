# 上传文档识别：迁移 MetaPlatform 逆向本体引擎

用户已授权将旧平台逆向发现核心迁入上传文档识别，其余遵循 MetaOntoOS 规范。

## 边界

保留上传、解析、认证、任务租约、人工确认、CAS、来源证据、保存与发布。Python 核心通过受控本地 JSONL 子进程运行，无数据库、网络或凭据权限；模型请求仍经本平台私人推理桥和 dsh 真实模型回执。不依赖旧仓库运行。

复用旧平台 core/rules/generation_quality 及生成提示和阶段逻辑：全局概念、三表映射批次、完整数据诊断、最多两轮限定身份/连接修正。结构化文档使用此引擎；纯文本 DOCX/PDF 继续既有识别路径，明确不宣称表格推断准确率适用于文本。混合输入必须显式解释采用的路径，不静默丢文件。

完整记录仅从当前账号已授权任务的持久化数据集读入本地核心，不经浏览器，不全部发模型。Python 用全量画像加有界样例调用模型。结果通过适配器转换为现有候选：保留身份、映射、连接、质量信息在 definition.discovery 扩展中；不得伪造用户确认、生成来源事实或将分类继承写为父子组织。暂不支持的继承产生待确认提示。

映射采用显式 fileId/sheet/propertyId/sourceField；采纳时优先使用已验证映射，不凭名称重新猜。保留旧候选的原行为。新增结构在后端验证，人工删改属性/关系后不能使用过期映射。

## 协议

启动输入 `{type:"start", input:{rows:[{sheet,row,values}],headers:{sheet:[column]},context,questions:[],existingTypes:[]}}`。
引擎输出 `{type:"completion",id,stage,system,payload}`；宿主回复 `{type:"completion-result",id,result}` 或 `{type:"completion-error",id,error}`。
结束输出 `{type:"result",draft,quality}`；错误输出 `{type:"error",code,message}`。stdout 只用于协议，大小、时间、取消和进程回收由宿主约束。模型响应是非可信输入。

## 验收

真实旧核心回归、跨表同义字段映射、组合身份、重复和空身份、缺失连接、父子含义不混用、错误证据、用户修改后失效、取消和错误恢复。固定模型响应只能证明算法/集成，真实模型质量和客户部署必须单独记录，不以模拟冒充。
