(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AIResources = api;
})(typeof globalThis === 'object' ? globalThis : this, function (root) {
  'use strict';

  const TYPES = ['knowledge', 'skill', 'method', 'model', 'mcp', 'service', 'dsh', 'employee'];
  const RESOURCE_ACTIONS = ['resource-save', 'resource-publish', 'resource-status', 'resource-delete', 'knowledge-document-save', 'knowledge-document-delete', 'knowledge-index', 'knowledge-search', 'resource-test'];
  const RUNTIME_ACTIONS = ['team-save', 'team-publish', 'team-status', 'team-delete', 'runtime-load', 'task-create', 'task-event', 'evaluation-set-save', 'evaluation-set-delete', 'evaluation-run'];
  const HOST_VERSION = '0.2.1-alpha.2';
  const DEMO_NOW = '2026-10-14T10:00:00+08:00';
  const CREDENTIAL_REFS = ['credential-model-demo','credential-ai-demo','credential-business-demo'];
  const IDENTITY_REFS = ['identity-analyst-demo','identity-reviewer-demo','identity-service-demo','identity-review-demo','identity-employee-demo'];
  const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const text = value => typeof value === 'string' && value.trim().length > 0;
  const integer = (value, min = 0) => Number.isSafeInteger(value) && value >= min;
  const rawResource = (state, id) => state.resources.find(row => row.id === id) || null;
  const resource = (state, id) => copy(rawResource(state, id));
  const fail = message => { throw new Error(message); };
  const requireValue = (condition, message) => { if (!condition) fail(message); };
  const ref = (id, version = 1) => ({id, version});
  const inactiveDocument = doc => ['disabled','expired'].includes(doc.status);
  const savedDocumentStatus = (requested, previous) => ['disabled','expired'].includes(requested === undefined ? previous : requested) ? (requested === undefined ? previous : requested) : 'pending';
  function requiredReferences(cfg,type) {
    const references=[...(cfg.dependencies || [])];
    if(type === 'method') for(const source of cfg.sources || [])references.push({id:source.resourceId,version:source.version});
    if(type === 'model' && cfg.backupModelId)references.push({id:cfg.backupModelId,version:cfg.backupModelVersion || references.find(item=>item.id === cfg.backupModelId)?.version});
    const seen=new Set();
    return references.filter(item=>{const key=item.id+'@'+item.version;if(seen.has(key))return false;seen.add(key);return true;});
  }
  const schema = (required, properties) => ({type:'object', required, properties});
  const inputSchema = () => schema(['question'], {question:{type:'string'}});
  const outputSchema = () => schema(['summary', 'citations'], {summary:{type:'string'}, citations:{type:'array'}});
  const configOf = (row, version) => {
    if (!row) return null;
    if (version === undefined || version === null || version === 'draft') return row.draft;
    const entry = row.history.find(item => item.version === Number(version));
    return entry ? entry.config : Number(version) === row.version ? row.published : null;
  };
  const config = (state, id, version) => copy(configOf(rawResource(state, id), version));
  const versioned = (id, type, name, value) => ({id, type, name, status:'active', availability:'available', version:1, draft:copy(value), published:copy(value), history:[{version:1, config:copy(value)}]});

  function chunksFor(document, indexVersion) {
    const chunks = [];
    const source = document.content;
    for (let start = 0; start < source.length; start += 180) {
      const end = Math.min(start + 180, source.length);
      chunks.push({id:document.id + '-chunk-' + (chunks.length + 1) + '-i' + indexVersion, text:source.slice(start, end), start, end, documentVersion:document.version, sourceVersion:document.sourceVersion, indexVersion});
    }
    return chunks;
  }

  function createDemo() {
    const semantics = [{id:'semantic-customer', name:'客户主体标识', version:1, status:'published', definition:'客户资料必须具有稳定主体标识。', scope:'business', source:'本体中心已发布固定样例'}];
    const handbook = {id:'doc-handbook', title:'客户资料核对说明', content:'客户资料核对须保留原文、来源版本及主体标识。旧资料说明允许省略客户主体标识，需与本体已发布口径核对。业务建议不能直接形成已完成业务动作。', source:'数据中心 · 客户核对说明固定样例', sourceVersion:1, scope:'business', status:'indexed', version:1, indexVersion:1, tags:['客户', '核对'], directory:'核对说明', expires:'2028-12-31', sourceStatus:'available', semanticClaims:[{semanticId:'semantic-customer', value:'旧资料允许省略客户主体标识。'}], history:[]};
    handbook.chunks = chunksFor(handbook, 1);
    const upload = {id:'doc-upload', title:'上传样例：核对记录模板', content:'客户核对记录包含主体标识、依据、缺口和核对人。此处为固定上传样例，不读取企业文件。', source:'固定上传样例 · template.txt', sourceVersion:1, scope:'business', status:'indexed', version:1, indexVersion:1, tags:['上传样例'], directory:'模板', expires:'2028-12-31', sourceStatus:'available', history:[]};
    upload.chunks = chunksFor(upload, 1);
    const knowledge = {description:'保留客户核对资料、来源及已发布语义差异。', dependencies:[], directories:['核对说明', '模板'], tags:['业务核对'], documents:[handbook, upload], semantics};
    const method = {description:'依据原文核对业务说明与已发布语义。', dependencies:[ref('knowledge-handbook')], goal:'定位客户资料与已发布业务语义差异', assumptions:['具有可访问原文', '只采用已发布语义'], conditions:['客户资料核对'], steps:[{id:'method-source', subject:'定位原文', instruction:'读取原文和源版本。'}, {id:'method-diff', subject:'比较口径', instruction:'比较主体标识和已发布语义。'}, {id:'method-output', subject:'整理缺口', instruction:'输出依据、差异和待核对建议。'}], input:'原文资料及已发布语义', output:'差异、出处、待核对建议', criteria:['出处可定位', '差异依据清楚', '不推定业务完成'], cases:[{id:'case-customer', input:'旧资料允许省略主体标识', expected:'指出与已发布客户语义的差异'}], restrictions:['不能发布正式定义', '不能代替业务授权'], sources:[{resourceId:'knowledge-handbook', version:1, documentId:'doc-handbook', documentVersion:1}], semanticRefs:copy(semantics), implementations:[ref('skill-evidence')]};
    const skill = {description:'从固定资料中整理客户核对依据。', instructions:'读取原文并保留版本。比较已发布语义，只输出待核对建议。', conditions:['客户资料核对', '原文可以访问'], inputSchema:inputSchema(), outputSchema:outputSchema(), compatible:[HOST_VERSION], dependencies:[ref('model-external'), ref('knowledge-handbook'), ref('method-compare'), ref('mcp-business')], allowedTools:['business-read'], resourceBase:'ai-resource://skill-evidence@1/', files:[{path:'SKILL.md', content:'# 客户依据整理\n\n接收 question，按允许范围读取原文。保留资料、来源和索引版本；按比较方法标记差异。输出 summary 与 citations，业务建议须由人员核对。只允许 business-read，不执行文件中的代码。'}, {path:'references/evidence.md', content:'每条原文依据保留 documentId、sourceVersion、documentVersion、indexVersion 与片段位置。'}]};
    const external = {description:'外部 API 固定模拟配置', dependencies:[ref('model-internal')], mode:'external', modelId:'external-demo', endpoint:'https://model-external.invalid/v1', credentialRef:'credential-model-demo', contextLimit:32000, timeoutMs:30000, retries:1, backupModelId:'model-internal', backupModelVersion:1, allowBackup:true, capabilities:['text', 'structured', 'tools', 'vision'], parameters:{temperature:0.2}};
    const internal = {description:'企业内部推理固定模拟配置', dependencies:[], mode:'internal', modelId:'internal-demo', endpoint:'https://model-internal.invalid/v1', credentialRef:'credential-model-demo', contextLimit:16000, timeoutMs:20000, retries:0, backupModelId:'', allowBackup:false, capabilities:['text', 'structured', 'tools'], parameters:{temperature:0.1}};
    const mcp = {description:'领域工具契约固定样例；写动作由应用中心协调。', dependencies:[], provider:'企业业务服务固定样例', endpoint:'https://mcp-business.invalid/mcp', credentialRef:'credential-business-demo', scope:['business'], tools:[{id:'business-read', name:'读取客户资料', kind:'read', inputSchema:schema(['objectId'], {objectId:{type:'string'}}), outputSchema:schema(['objectId', 'title'], {objectId:{type:'string'}, title:{type:'string'}}), version:1, centre:'DATA', status:'active', scope:['business']}, {id:'business-write', name:'提交客户核对建议', kind:'write', inputSchema:schema(['objectId', 'proposal'], {objectId:{type:'string'}, proposal:{type:'string'}}), outputSchema:schema(['actionRef', 'status'], {actionRef:{type:'string'}, status:{type:'string'}}), version:1, centre:'APP', status:'active', scope:['business']}]};
    const service = {description:'独立外部 Agent 委托固定样例', dependencies:[], endpoint:'https://agent-review.invalid/a2a', capabilities:['review', 'task', 'message', 'cancel'], identityRef:'identity-service-demo', timeoutMs:30000, scope:['business']};
    const dsh = {description:'从 AI 中心读取配置并映射到宿主的固定模拟。', dependencies:[], componentVersion:HOST_VERSION, enabledCapabilities:['AgentTeam', 'SKILL', 'task', 'interrupt', 'resume'], source:'AI 中心', endpoint:'https://dsh-host.invalid/adapter', identityRef:'identity-service-demo', objectScope:['business'], allowedTools:['business-read', 'business-write']};
    const employee = (job, instructions, modelId, allowedTools, identityRef) => ({description:job + '的示例能力配置', job, responsibilities:['保留采用资源版本', '定位原文依据', '报告待核对缺口'], conditions:['客户资料核对'], instructions, identityRef, objectScope:['business'], outputSchema:outputSchema(), allowedTools, dependencies:[ref(modelId), ref('knowledge-handbook'), ref('method-compare'), ref('skill-evidence'), ref('mcp-business')], semanticRefs:copy(semantics), owner:'业务团队示例'});
    const teamConfig = {goal:'分析并核对业务资料', leadId:'employee-analyst', members:[{employeeId:'employee-analyst', version:1, role:'分析'}, {employeeId:'employee-reviewer', version:1, role:'核对'}], taskPlan:[{id:'step-evidence', subject:'整理依据', employeeId:'employee-analyst', blockedBy:[]}, {id:'step-review', subject:'核对产出', employeeId:'employee-reviewer', blockedBy:['step-evidence']}], objectScope:['business']};
    return {schemaVersion:1, revision:0, resources:[versioned('knowledge-handbook', 'knowledge', '客户核对知识库', knowledge), versioned('method-compare', 'method', '资料与语义比较方法', method), versioned('skill-evidence', 'skill', '客户依据整理 SKILL', skill), versioned('model-external', 'model', '外部模型服务', external), versioned('model-internal', 'model', '内部模型服务', internal), versioned('mcp-business', 'mcp', '业务 MCP 服务', mcp), versioned('service-review', 'service', '外部核对 Agent 服务', service), versioned('dsh-platform', 'dsh', 'dsh 平台适配', dsh), versioned('employee-analyst', 'employee', '资料分析员工', employee('资料分析', '按原文整理客户资料依据并报告缺口。', 'model-external', ['business-read'], 'identity-analyst-demo')), versioned('employee-reviewer', 'employee', '业务核对员工', employee('业务核对', '核对产出与已发布语义；写动作仅返回应用协调引用。', 'model-internal', ['business-read', 'business-write'], 'identity-reviewer-demo'))], teams:[{id:'team-analysis', name:'分析与核对团队', status:'active', version:1, draft:copy(teamConfig), published:copy(teamConfig), history:[]}], records:[], loads:[], tasks:[], evaluationSets:[{id:'eval-evidence',name:'客户资料核对评测',version:1,samples:[{id:'sample-reference',title:'有参考',input:'核对客户资料依据',source:'data:demo-handbook@1',reference:'已核对客户资料依据'},{id:'sample-open',title:'无参考',input:'提出资料缺口建议',source:'data:demo-handbook@1'}],rules:[{id:'rule-correctness',kind:'contains',value:'依据',weight:1}],history:[]}], evaluations:[]};
  }

  function safeConfig(value) {
    requireValue(object(value), '配置必须是对象');
    function visit(item) {
      if (!item || typeof item !== 'object') return;
      for (const [key, child] of Object.entries(item)) {
        requireValue(!/^(api[_-]?key|access[_-]?token|token|password|secret|authorization|private[_-]?key)$/i.test(key), '原型只保存固定凭据引用，不保存密钥内容');
        if (key === 'credentialRef') requireValue(CREDENTIAL_REFS.includes(child),'请选择固定示例凭据引用');
        if (key === 'identityRef') requireValue(IDENTITY_REFS.includes(child),'请选择固定示例执行身份引用');
        if (key === 'endpoint' && child) requireValue(typeof child === 'string' && /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.invalid(?::\d+)?(?:[/?#]|$)/i.test(child), '模拟端点必须使用 https 与 .invalid 域名');
        visit(child);
      }
    }
    visit(value);
    requireValue(value.dependencies === undefined || Array.isArray(value.dependencies), '依赖必须是明确版本的数组');
    for (const dependency of value.dependencies || []) requireValue(object(dependency) && text(dependency.id) && integer(dependency.version, 1), '依赖必须包含标识和正整数版本');
  }

  function validateState(state) {
    try {
      requireValue(object(state) && state.schemaVersion === 1 && integer(state.revision), 'AI 状态版本或修订号无效');
      for (const key of ['resources', 'teams', 'records', 'loads', 'tasks', 'evaluationSets', 'evaluations']) requireValue(Array.isArray(state[key]), 'AI 状态缺少 ' + key + ' 数组');
      const ids = new Set();
      for (const row of state.resources) {
        requireValue(object(row) && text(row.id) && !ids.has(row.id) && TYPES.includes(row.type) && text(row.name), '资源标识重复或基础字段损坏'); ids.add(row.id);
        requireValue(['draft', 'active', 'disabled'].includes(row.status) && text(row.availability) && integer(row.version) && Array.isArray(row.history), '资源生命周期或版本字段损坏');
        requireValue(object(row.draft) && (row.version === 0 ? row.published === null : object(row.published)), '资源配置草稿或已发布配置损坏');
        const versions = new Set();
        for (const entry of row.history) { requireValue(object(entry) && integer(entry.version, 1) && !versions.has(entry.version) && entry.version <= row.version && object(entry.config), '资源历史版本损坏'); versions.add(entry.version); }
        for (const value of [row.draft, row.published, ...row.history.map(entry=>entry.config)].filter(Boolean)) {
          safeConfig(value);
          if (row.type === 'knowledge') {
            requireValue(Array.isArray(value.documents), '知识资料目录损坏');
            const documentIds = new Set();
            for (const doc of value.documents) {
              requireValue(object(doc) && text(doc.id) && !documentIds.has(doc.id) && text(doc.title) && typeof doc.content === 'string' && integer(doc.sourceVersion, 1) && integer(doc.version, 1) && integer(doc.indexVersion) && text(doc.scope) && text(doc.status) && Array.isArray(doc.tags), '知识资料版本或范围字段损坏'); documentIds.add(doc.id);
              requireValue(doc.chunks === undefined || Array.isArray(doc.chunks),'资料分段结构损坏');
              for (const chunk of doc.chunks || []) requireValue(object(chunk) && text(chunk.id) && typeof chunk.text === 'string' && integer(chunk.start) && integer(chunk.end) && chunk.end >= chunk.start && integer(chunk.sourceVersion,1) && integer(chunk.documentVersion,1) && integer(chunk.indexVersion,1),'资料分段定位或版本损坏');
              requireValue(doc.history === undefined || Array.isArray(doc.history),'资料历史版本结构损坏');
            }
          }
        }
      }
      for (const key of ['teams', 'records', 'loads', 'tasks', 'evaluationSets', 'evaluations']) {
        const keys = new Set(); for (const row of state[key]) { requireValue(object(row) && text(row.id) && !keys.has(row.id), key + ' 标识损坏或重复'); keys.add(row.id); }
      }
      for (const team of state.teams) {
        requireValue(text(team.name) && integer(team.version) && object(team.draft) && (team.version === 0 ? team.published === null : object(team.published)) && Array.isArray(team.history), '团队配置字段损坏');
        const versions=new Set();
        for(const entry of team.history){requireValue(object(entry) && integer(entry.version,1) && entry.version <= team.version && !versions.has(entry.version) && object(entry.config),'团队历史版本或配置损坏');versions.add(entry.version);}
        for (const cfg of [team.draft,team.published,...team.history.map(entry=>entry.config)].filter(Boolean)) {
          requireValue(Array.isArray(cfg.members),'团队成员引用结构损坏');
          requireValue(Array.isArray(cfg.taskPlan),'团队子任务结构损坏');
          for (const member of cfg.members || []) requireValue(object(member) && text(member.employeeId) && integer(member.version,1),'团队成员标识或版本损坏');
          for (const step of cfg.taskPlan || []) requireValue(object(step) && text(step.id) && Array.isArray(step.blockedBy),'团队任务依赖结构损坏');
        }
      }
      const unreadLoadFields=['id','teamId','teamVersion','employeeId','source','sourceKind','status','readStatus','simulated','createdAt','members','issues','snapshot','stages'];
      for (const key of ['records','loads','tasks','evaluations']) for (const row of state[key]) {
        requireValue(row.simulated === true,'运行或资源回执的模拟标识损坏');
        if (key === 'loads' && row.snapshot === null) {
          requireValue(row.status === 'failed' && row.readStatus === 'failed' && Array.isArray(row.members) && row.members.length === 0 && object(row.stages) && row.stages.source === 'failed' && row.stages.read === 'failed' && row.stages.application === 'not-applied' && row.stages.summary === 'blocked' && row.stages.content === 'incomplete' && row.teamVersion === null && Array.isArray(row.issues) && row.issues.length > 0 && row.issues.every(text) && Object.keys(row).every(field=>unreadLoadFields.includes(field)),'空快照仅适用于未读取任何成员内容的失败装载回执');
          continue;
        }
        requireValue(object(row.snapshot) && Array.isArray(row.snapshot.resources),'运行或资源回执的资源快照损坏');
        if (key === 'loads') {
          requireValue(['active','partial','failed'].includes(row.status) && row.readStatus === 'read' && Array.isArray(row.members) && object(row.stages) && row.stages.source === 'read' && row.stages.read === 'read' && Array.isArray(row.issues) && row.issues.every(text),'已读取装载回执的状态或成员结构损坏');
          if (row.status === 'active') requireValue(row.members.length > 0 && row.snapshot.resources.length > 0,'已生效装载必须保留成员与采用资源');
          for (const member of row.members) requireValue(object(member) && text(member.employeeId) && integer(member.employeeVersion,1) && ['knowledge','methods','tools','skills','issues'].every(field=>Array.isArray(member[field])),'装载成员的资源集合结构损坏');
        }
        for (const entry of row.snapshot.resources) {
          const draftVersion=key === 'records' && row.configSource === 'draft' && entry?.id === row.resourceId && entry.version === null;
          requireValue(object(entry) && text(entry.id) && TYPES.includes(entry.type) && (integer(entry.version,1) || draftVersion) && object(entry.config),'回执快照中的资源标识、版本或配置损坏');
          safeConfig(entry.config);
        }
      }
      for (const set of state.evaluationSets) requireValue(text(set.name) && integer(set.version) && Array.isArray(set.samples) && Array.isArray(set.rules) && Array.isArray(set.history),'评测集结构损坏');
      return {ok:true};
    } catch (error) { return {ok:false, message:error.message}; }
  }

  function schemaValid(declaration) {
    if (!object(declaration) || !['object','array','integer','number','string','boolean','null'].includes(declaration.type)) return false;
    if (declaration.required !== undefined && (!Array.isArray(declaration.required) || !declaration.required.every(text))) return false;
    if (declaration.properties !== undefined && (!object(declaration.properties) || !Object.values(declaration.properties).every(schemaValid))) return false;
    if (declaration.items !== undefined && !schemaValid(declaration.items)) return false;
    return declaration.enum === undefined || Array.isArray(declaration.enum) && declaration.enum.length > 0;
  }

  function schemaIssues(schemaValue, value, path = '输入') {
    const issues = [];
    if (!schemaValid(schemaValue)) return [path + '结构声明无效'];
    const type = schemaValue.type;
    const valid = type === 'object' ? object(value) : type === 'array' ? Array.isArray(value) : type === 'integer' ? integer(value, Number.MIN_SAFE_INTEGER) : type === 'number' ? typeof value === 'number' && Number.isFinite(value) : type === 'string' ? typeof value === 'string' : type === 'boolean' ? typeof value === 'boolean' : type === 'null' ? value === null : false;
    if (!valid) return [path + '不满足 ' + type + ' 结构'];
    if (type === 'string' && value.trim() === '') issues.push(path + '不能为空');
    if (schemaValue.enum && !schemaValue.enum.includes(value)) issues.push(path + '不是允许的枚举值');
    if (type === 'object') {
      for (const key of schemaValue.required || []) if (value[key] === undefined || value[key] === null) issues.push(path + '缺少 ' + key);
      for (const [key, child] of Object.entries(schemaValue.properties || {})) if (value[key] !== undefined) issues.push(...schemaIssues(child, value[key], path + '.' + key));
    }
    if (type === 'array' && schemaValue.items) for (let i = 0; i < value.length; i++) issues.push(...schemaIssues(schemaValue.items, value[i], path + '[' + i + ']'));
    return issues;
  }

  function scopes(context) { return context.scopes !== undefined ? context.scopes : context.allowedScopes !== undefined ? context.allowedScopes : context.objectScope !== undefined ? context.objectScope : ['business', 'public']; }
  const scopeCovers = (grant,scope) => grant === '*' || grant === 'all' || grant === scope || typeof grant === 'string' && typeof scope === 'string' && scope.startsWith(grant+'.');
  function scopeAllowed(scope, context) { const permitted = scopes(context); return Array.isArray(permitted) && permitted.some(grant=>scopeCovers(grant,scope)); }
  function employeeContext(cfg,context) {
    const grants=scopes(context), effective=[];
    for(const declared of Array.isArray(cfg.objectScope)?cfg.objectScope:[])for(const grant of Array.isArray(grants)?grants:[]){if(scopeCovers(declared,grant))effective.push(grant);else if(scopeCovers(grant,declared))effective.push(declared);}
    const scope=[...new Set(effective)], tools=(cfg.allowedTools || []).filter(tool=>context.allowedTools === undefined || context.allowedTools.includes(tool));
    return {...context,scopes:scope,allowedScopes:scope,objectScope:scope,allowedTools:tools};
  }
  function resourceAllowed(id,context) { return !(context.deniedResourceIds || []).includes(id) && (context.allowedResourceIds === undefined || Array.isArray(context.allowedResourceIds) && context.allowedResourceIds.includes(id)); }
  const disabled = row => row.status === 'disabled' || ['unavailable', 'expired', 'failed', 'invalid'].includes(row.availability);
  const now = context => context.now || DEMO_NOW;
  const expired = (document, context) => !!document.expires && Date.parse(document.expires) < Date.parse(now(context));

  function checkResource(state, id, context = {}) {
    const issues = [], visited = new Set(), stack = new Set();
    function check(row, requestedVersion, rootResource, context) {
      if (!row) { issues.push('依赖资源 ' + rootResource + ' 不存在'); return; }
      if (!resourceAllowed(row.id,context)) { issues.push('资源没有当前读取或调用授权：'+row.id); return; }
      const versionLabel = requestedVersion === undefined ? 'draft' : requestedVersion;
      const key = row.id + '@' + versionLabel;
      if (stack.has(key)) { issues.push('依赖循环：' + key); return; }
      const accessKey=key+'#'+JSON.stringify(scopes(context))+'#'+JSON.stringify(context.allowedTools);
      if (visited.has(accessKey)) return;
      const cfg = configOf(row, requestedVersion);
      if (!cfg) { issues.push('资源 ' + row.id + ' 缺少明确版本 ' + requestedVersion); return; }
      if (disabled(row) || (requestedVersion !== undefined && row.status !== 'active')) issues.push(row.name + ' 已停用或不可用');
      stack.add(key);
      const dependencyContext=row.type === 'employee'?employeeContext(cfg,context):context;
      const required = fields => { for (const field of fields) if (!text(cfg[field]) && !(Array.isArray(cfg[field]) && cfg[field].length)) issues.push(row.name + ' 缺少 ' + field); };
      if (row.type === 'knowledge') {
        if (!Array.isArray(cfg.documents)) issues.push('知识库缺少资料目录');
        for (const doc of cfg.documents || []) { if (!text(doc.content) || !text(doc.title) || !doc.source || !text(doc.scope)) issues.push('资料 ' + doc.id + ' 缺少原文、来源或访问范围'); if (doc.expires && !Number.isFinite(Date.parse(doc.expires))) issues.push('资料有效时间无效'); }
        for (const doc of cfg.documents || []) if (!inactiveDocument(doc)) {
          if (doc.status !== 'indexed' || !Array.isArray(doc.chunks) || doc.chunks.some(chunk=>chunk.documentVersion !== doc.version || chunk.sourceVersion !== doc.sourceVersion)) issues.push('资料 ' + doc.id + ' 尚未处理或索引版本不一致');
          const current=(row.draft.documents || []).find(item=>item.id === doc.id);
          if (!current || inactiveDocument(current) || current.sourceStatus === 'unavailable' || doc.sourceStatus === 'unavailable' || expired(current,context) || expired(doc,context)) issues.push('资料 ' + doc.id + ' 当前来源已移除、过期或不可用');
          if (!scopeAllowed(doc.scope,context) || current && !scopeAllowed(current.scope,context)) issues.push('资料 ' + doc.id + ' 不在当前允许范围');
        }
        for (const semantic of cfg.semantics || []) if (semantic.status !== 'published' || !integer(semantic.version, 1)) issues.push('知识语义引用必须为已发布明确版本');
      } else if (row.type === 'method') {
        required(['goal', 'assumptions', 'steps', 'input', 'output', 'criteria', 'cases', 'restrictions']);
        for (const step of cfg.steps || []) if (!text(typeof step === 'string' ? step : step.instruction || step.subject)) issues.push('方法步骤不完整');
        for (const source of cfg.sources || []) { const sourceRow=rawResource(state, source.resourceId), sourceConfig = integer(source.version,1) ? configOf(sourceRow, source.version) : null; const doc = sourceConfig && (sourceConfig.documents || []).find(item=>item.id === source.documentId), current=(sourceRow?.draft.documents || []).find(item=>item.id === source.documentId); if (!doc || sourceRow.status !== 'active' || disabled(sourceRow) || !resourceAllowed(source.resourceId,context) || !current || inactiveDocument(doc) || inactiveDocument(current) || doc.sourceStatus === 'unavailable' || current.sourceStatus === 'unavailable' || expired(doc,context) || expired(current,context) || !scopeAllowed(doc.scope,context) || !scopeAllowed(current.scope,context) || (source.documentVersion !== undefined && (!integer(source.documentVersion,1) || doc.version !== source.documentVersion))) issues.push('方法知识原文引用缺少明确版本、当前授权或已经失效'); }
        for (const implementation of cfg.implementations || []) { const implementationResource = rawResource(state, implementation.id); if (!integer(implementation.version,1) || !implementationResource || implementationResource.type !== 'skill' || implementationResource.status !== 'active' || !configOf(implementationResource, implementation.version) || disabled(implementationResource)) issues.push('方法 SKILL 实现引用缺少明确版本或已经失效'); }
      } else if (row.type === 'skill') {
        required(['instructions', 'conditions', 'compatible']);
        if (!schemaValid(cfg.inputSchema) || !schemaValid(cfg.outputSchema)) issues.push('SKILL 输入输出结构缺失或格式无效');
        if (!Array.isArray(cfg.files) || !cfg.files.some(file=>file.path === 'SKILL.md' && text(file.content))) issues.push('SKILL 缺少完整 SKILL.md 内容');
        for (const file of cfg.files || []) if (!text(file.path) || /(^[\\/]|^[a-z]:|(^|[\\/])\.\.([\\/]|$)|:\/\/)/i.test(file.path) || !text(file.content)) issues.push('SKILL 文件路径或内容无效');
        const host = configOf(rawResource(state, 'dsh-platform'), rawResource(state, 'dsh-platform')?.version);
        if (context.scene === 'incompatible' || (Array.isArray(cfg.compatible) && !cfg.compatible.includes(context.componentVersion || host?.componentVersion || HOST_VERSION))) issues.push('SKILL 与宿主组件版本不兼容');
        if (!Array.isArray(cfg.allowedTools)) issues.push('SKILL 允许工具范围缺失');
      } else if (row.type === 'model') {
        required(['modelId', 'endpoint', 'credentialRef', 'capabilities']);
        if (!['external', 'internal'].includes(cfg.mode)) issues.push('模型接入方式无效');
        if (!integer(cfg.contextLimit, 1) || !integer(cfg.timeoutMs, 1) || cfg.timeoutMs > 120000 || !integer(cfg.retries) || cfg.retries > 3) issues.push('模型上下文、超时或重试参数无效');
        if (cfg.backupModelId) {
          const dependency=(cfg.dependencies || []).find(item=>item.id === cfg.backupModelId), backupVersion=cfg.backupModelVersion || dependency?.version;
          const backup=rawResource(state,cfg.backupModelId);
          if (!integer(backupVersion,1) || !backup || backup.type !== 'model' || !configOf(backup,backupVersion) || (dependency && cfg.backupModelVersion && dependency.version !== cfg.backupModelVersion)) issues.push('备用模型必须具有一致且可解析的明确版本');
        }
        if (context.credentialStatus === 'invalid') issues.push('模型共享凭据引用已失效');
      } else if (row.type === 'mcp') {
        required(['provider', 'endpoint', 'credentialRef']);
        if (!Array.isArray(cfg.tools) || !cfg.tools.length) issues.push('MCP 工具目录为空');
        const toolIds = new Set();
        for (const tool of cfg.tools || []) { if (!text(tool.id) || toolIds.has(tool.id) || !text(tool.name) || !['read', 'write'].includes(tool.kind) || !integer(tool.version, 1) || !text(tool.centre) || !schemaValid(tool.inputSchema) || !schemaValid(tool.outputSchema)) issues.push('MCP 工具契约无效'); toolIds.add(tool.id); }
        if (context.credentialStatus === 'invalid') issues.push('MCP 共享凭据引用已失效');
      } else if (row.type === 'service') {
        required(['endpoint', 'capabilities', 'identityRef']);
        if (!integer(cfg.timeoutMs, 1)) issues.push('外部服务超时参数无效');
        if ((cfg.scope || []).some(scope=>!scopeAllowed(scope,context))) issues.push('外部 Agent 委托范围不在当前授权内');
      } else if (row.type === 'dsh') {
        required(['componentVersion', 'enabledCapabilities', 'source']);
        if (cfg.componentVersion !== HOST_VERSION || cfg.source !== 'AI 中心' || !cfg.enabledCapabilities?.some(capability=>['skill', 'skills'].includes(String(capability).toLowerCase()))) issues.push('dsh 版本、来源或能力不支持配置应用');
        if (!(cfg.enabledCapabilities || []).includes('task')) issues.push('dsh 未启用任务映射能力');
        if ((cfg.objectScope || []).some(scope=>!scopeAllowed(scope,context))) issues.push('dsh 上下文范围不在当前授权内');
      } else if (row.type === 'employee') {
        required(['job', 'responsibilities', 'instructions', 'identityRef', 'objectScope']);
        if (!schemaValid(cfg.outputSchema) || !Array.isArray(cfg.allowedTools)) issues.push('员工输出结构或工具范围缺失');
        const types = (cfg.dependencies || []).map(dependency=>rawResource(state, dependency.id)?.type);
        if (!types.includes('model') || !types.includes('skill')) issues.push('员工缺少明确模型或 SKILL 引用');
        if ((cfg.objectScope || []).some(scope=>!scopeAllowed(scope, context))) issues.push('员工对象范围不在当前授权内');
      }
      if ((row.type === 'employee' || row.type === 'service' || row.type === 'dsh') && context.identityStatus === 'invalid') issues.push('共享执行身份引用已失效');
      if (['employee', 'skill', 'dsh'].includes(row.type) && context.allowedTools !== undefined && (cfg.allowedTools || []).some(tool=>!context.allowedTools.includes(tool))) issues.push('工具声明超出当前允许范围');
      if (['employee','skill'].includes(row.type)) {
        const availableTools=(cfg.dependencies || []).flatMap(dependency=>{ const service=rawResource(state,dependency.id); return service?.type === 'mcp' ? (configOf(service,dependency.version)?.tools || []).filter(tool=>{ const current=service.published?.tools.find(item=>item.id === tool.id); return tool.status === 'active' && current?.status === 'active' && current.version === tool.version && (tool.scope || []).every(scope=>scopeAllowed(scope,dependencyContext)) && (current.scope || []).every(scope=>scopeAllowed(scope,dependencyContext)); }) : []; });
        if ((cfg.allowedTools || []).some(toolId=>!availableTools.some(tool=>tool.id === toolId))) issues.push('允许工具缺少可用且有权限的服务契约');
      }
      for (const semantic of cfg.semanticRefs || []) if (semantic.status !== 'published' || !integer(semantic.version, 1)) issues.push('采用的语义必须来自已发布版本');
      for (const dependency of requiredReferences(cfg,row.type)) check(rawResource(state, dependency.id), dependency.version, dependency.id, dependencyContext);
      stack.delete(key); visited.add(accessKey);
    }
    if (context.scene === 'denied') issues.push('当前身份没有读取或运行授权');
    check(rawResource(state, id), context.version === 'draft' ? undefined : context.version, id, context);
    return {ok:issues.length === 0, issues:[...new Set(issues)]};
  }

  function consumers(state, id) {
    const result = [], keys = new Set();
    const add = (consumer, kind, version) => { const key = consumer.id + ':' + kind + ':' + version; if (!keys.has(key)) { keys.add(key); result.push({id:consumer.id, name:consumer.name || consumer.subject || consumer.question || consumer.id, kind, version}); } };
    for (const row of state.resources) {
      for (const value of [row.draft, row.published, ...row.history.map(entry=>entry.config)].filter(Boolean)) {
        for (const dependency of [...(value.dependencies || []), ...(value.implementations || []), ...(value.sources || []).map(source=>({id:source.resourceId,version:source.version}))]) if (dependency.id === id) add(row, row.type, dependency.version);
        if (value.backupModelId === id) add(row, row.type, value.backupModelVersion || (value.dependencies || []).find(dependency=>dependency.id === id)?.version || null);
      }
    }
    for (const team of state.teams) for (const value of [team.draft, team.published, ...team.history.map(entry=>entry.config)].filter(Boolean)) for (const member of value.members || []) if (member.employeeId === id) add(team,'team',member.version);
    function findReferences(value, consumer, kind) {
      if (!value || typeof value !== 'object') return;
      if (value.id === id && (value.config || value.type)) add(consumer,kind,value.version ?? value.resourceVersion ?? null);
      if (value.resourceId === id || value.employeeId === id) add(consumer,kind,value.resourceVersion ?? value.employeeVersion ?? value.version ?? null);
      for (const child of Object.values(value)) if (child && typeof child === 'object') findReferences(child,consumer,kind);
    }
    for (const [array, kind] of [['records','record'],['loads','load'],['tasks','task'],['evaluationSets','evaluation-set'],['evaluations','evaluation']]) for (const row of state[array]) findReferences(row,row,kind);
    return result;
  }

  function snapshotFor(state, row, cfg, requestedVersion) {
    const resources = [], seen = new Set();
    function visit(current, value, version) {
      const key = current.id + '@' + version; if (seen.has(key)) return; seen.add(key);
      resources.push({id:current.id, name:current.name, type:current.type, version, config:copy(value)});
      for (const dependency of requiredReferences(value,current.type)) { const next = rawResource(state,dependency.id), nextConfig = configOf(next,dependency.version); if (next && nextConfig) visit(next,nextConfig,dependency.version); }
    }
    visit(row,cfg,requestedVersion === undefined ? null : requestedVersion);
    return {source:'AI 中心', resources, semanticRefs:copy(cfg.semanticRefs || cfg.semantics || []), simulated:true};
  }

  function semanticDiffs(cfg, document) {
    return (document.semanticClaims || []).flatMap(claim => { const semantic = (cfg.semantics || []).find(row=>row.id === claim.semanticId && row.status === 'published'); return semantic ? [{semanticId:semantic.id, semanticVersion:semantic.version, semanticStatus:semantic.status, documentId:document.id, documentVersion:document.version, publishedDefinition:semantic.definition, documentValue:claim.value, status:claim.value === semantic.definition ? 'same' : 'difference', candidate:claim.value !== semantic.definition, formalDefinitionCreated:false, source:semantic.source}] : []; });
  }

  function searchDocuments(cfg, query, requestedScope, context, liveConfig = cfg) {
    const results = [], omitted = [];
    const terms = String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
    const requestedScopes=Array.isArray(requestedScope)?requestedScope:requestedScope?[requestedScope]:[];
    for (const doc of cfg.documents || []) {
      const current = (liveConfig.documents || []).find(item=>item.id === doc.id);
      let reason;
      if (!current) reason='removed';
      else if (current.status === 'disabled' || doc.status === 'disabled') reason='disabled';
      else if (current.status === 'expired' || doc.status === 'expired') reason='expired';
      else if (current.sourceStatus === 'unavailable' || doc.sourceStatus === 'unavailable') reason='source-unavailable';
      else if (expired(current,context) || expired(doc,context)) reason='expired';
      else if (!scopeAllowed(current.scope,context) || !scopeAllowed(doc.scope,context) || (requestedScopes.length && !requestedScopes.includes('all') && !requestedScopes.includes('*') && !requestedScopes.includes(doc.scope))) reason='scope-denied';
      else if (doc.status !== 'indexed' || !Array.isArray(doc.chunks) || doc.chunks.some(chunk=>chunk.documentVersion !== doc.version || chunk.sourceVersion !== doc.sourceVersion || chunk.indexVersion !== doc.indexVersion)) reason='stale-index';
      if (reason) { omitted.push({documentId:doc.id,title:doc.title,reason}); continue; }
      for (const chunk of doc.chunks) if (terms.every(term=>(chunk.text + ' ' + doc.title + ' ' + doc.tags.join(' ')).toLowerCase().includes(term))) results.push({documentId:doc.id, title:doc.title, text:chunk.text, original:doc.content, source:copy(doc.source), sourceVersion:doc.sourceVersion, documentVersion:doc.version, indexVersion:doc.indexVersion, chunkId:chunk.id, start:chunk.start, end:chunk.end, scope:doc.scope, expires:doc.expires || '', tags:copy(doc.tags), semanticDiffs:semanticDiffs(cfg,doc)});
    }
    return {results, omitted};
  }

  function nextId(state, prefix, array) { let n=state.revision+1; while (state[array].some(row=>row.id === prefix+'-'+n)) n++; return prefix+'-'+n; }
  function recordBase(state, row, cfg, version, kind, context) { return {id:nextId(state,'record','records'), kind, resourceId:row.id, resourceType:row.type, resourceVersion:version === undefined ? null : Number(version), configSource:version === undefined ? 'draft' : 'published', draftRevision:version === undefined ? state.revision : null, simulated:true, status:'succeeded', at:now(context), snapshot:snapshotFor(state,row,cfg,version)}; }
  function schemaCheck(declaration, value, label) { const issues=schemaIssues(declaration,value,label); requireValue(!issues.length,issues.join('；')); }
  function question(input) { requireValue(text(input.question),'试用需要明确问题'); }

  function modelTrial(state, row, cfg, input, context, version) {
    question(input);
    const contextTokens = input.contextTokens === undefined ? Math.max(1,Math.ceil(input.question.length/2)) : input.contextTokens;
    requireValue(integer(contextTokens,1) && contextTokens <= cfg.contextLimit,'输入上下文超出模型限制');
    const requiredCapabilities = input.requiredCapabilities || ['text'];
    requireValue(Array.isArray(requiredCapabilities) && requiredCapabilities.every(capability=>cfg.capabilities.includes(capability)),'主模型不满足任务能力约束');
    const attempts = [], timedOut=context.scene === 'modelTimeout';
    const count = timedOut ? cfg.retries+1 : 1;
    for (let attempt=1;attempt<=count;attempt++) attempts.push({modelId:row.id,modelIdentifier:cfg.modelId,modelVersion:version ?? null,attempt,status:timedOut?'timed-out':'succeeded',reason:timedOut?'主模型调用超时':'固定示例调用',timeoutMs:cfg.timeoutMs});
    let actualModelId=timedOut?null:row.id, actualConfig=cfg, modelVersion=version ?? null, backupDecision={allowed:false,reason:'主模型已返回'};
    if (timedOut) {
      const backup=rawResource(state,cfg.backupModelId), backupVersion=cfg.backupModelVersion || (cfg.dependencies || []).find(dependency=>dependency.id === cfg.backupModelId)?.version, backupConfig=backupVersion?configOf(backup,backupVersion):null;
      const allowed=cfg.allowBackup === true && input.allowBackup === true && context.allowBackup !== false;
      const eligible=allowed && backup && backup.type === 'model' && backup.status === 'active' && !disabled(backup) && backupConfig && contextTokens <= backupConfig.contextLimit && requiredCapabilities.every(capability=>backupConfig.capabilities.includes(capability)) && context.backupUnavailable !== true && context.credentialStatus !== 'invalid';
      backupDecision={allowed:!!eligible,modelId:backup?.id || null,version:backupVersion || null,reason:!allowed?'本次任务未允许使用备用模型':eligible?'备用模型满足当前配置与任务约束':'备用模型不可用或不满足上下文与能力约束'};
      if (eligible) { attempts.push({modelId:backup.id,modelIdentifier:backupConfig.modelId,modelVersion:backupVersion,attempt:1,status:'succeeded',reason:'受约束备用模拟调用',timeoutMs:backupConfig.timeoutMs}); actualModelId=backup.id; actualConfig=backupConfig; modelVersion=backupVersion; }
    }
    return {status:actualModelId?'succeeded':'timed-out',attempts,actualModelId,modelVersion,modelIdentifier:actualModelId?actualConfig.modelId:null,backupDecision,usage:{inputTokens:contextTokens,outputTokens:actualModelId?48:0,simulated:true},durationMs:timedOut?cfg.timeoutMs*count+(actualModelId?160:0):120,output:actualModelId?{summary:'固定模型示例：请保留客户核对出处，并列出待确认缺口。',citations:[]}:null,configuration:copy(actualConfig)};
  }

  function skillTrial(state, row, cfg, input, context, version) {
    schemaCheck(cfg.inputSchema,input,'SKILL 输入');
    requireValue(context.scene !== 'loadFailure' && context.scene !== 'applyFailure','SKILL 完整内容未装载，不能试运行');
    const dependencyKnowledge=(cfg.dependencies || []).map(dependency=>({dependency,row:rawResource(state,dependency.id)})).filter(entry=>entry.row?.type === 'knowledge');
    const citations=dependencyKnowledge.flatMap(entry=>searchDocuments(configOf(entry.row,entry.dependency.version),'',null,context,entry.row.draft).results).slice(0,3);
    requireValue(citations.length>0,'SKILL 没有当前可访问且可定位的原文依据');
    const output={summary:'按原文整理依据；语义差异与资料缺口等待人工核对。',citations}; schemaCheck(cfg.outputSchema,output,'SKILL 输出');
    const content=cfg.files.map(file=>'## '+file.path+'\n'+file.content).join('\n\n');
    return {skills:[{id:row.id,version:version ?? null,summaryStatus:'discovered',contentStatus:'loaded',content,resourceBase:version === undefined ? 'ai-resource://'+row.id+'@draft/' : 'ai-resource://'+row.id+'@'+version+'/',files:copy(cfg.files)}],allowedTools:copy(cfg.allowedTools),output,executedCode:false,conditions:copy(cfg.conditions)};
  }

  function methodTrial(state, cfg, input, context) {
    question(input); requireValue(input.assumptionsMet !== false,'方法前提不满足');
    const sources=(cfg.sources || []).map(source=>{ const sourceRow=rawResource(state,source.resourceId), sourceCfg=configOf(sourceRow,source.version), doc=sourceCfg.documents.find(row=>row.id === source.documentId); requireValue(resourceAllowed(source.resourceId,context) && sourceRow.status === 'active' && !disabled(sourceRow) && !inactiveDocument(doc) && doc.sourceStatus !== 'unavailable' && scopeAllowed(doc.scope,context) && !expired(doc,context) && sourceRow.draft.documents.some(current=>current.id === doc.id && !inactiveDocument(current) && current.sourceStatus !== 'unavailable' && !expired(current,context) && scopeAllowed(current.scope,context)),'方法原文不可访问或已经失效'); return {...copy(source),title:doc.title,original:doc.content,source:copy(doc.source),sourceVersion:doc.sourceVersion}; });
    return {goal:cfg.goal,assumptions:copy(cfg.assumptions),steps:(cfg.steps || []).map((step,index)=>({...(typeof step === 'string'?{instruction:step}:copy(step)),index:index+1,status:'completed'})),criteria:copy(cfg.criteria),sources,semanticRefs:copy(cfg.semanticRefs || []),implementations:copy(cfg.implementations || []),cases:copy(cfg.cases),restrictions:copy(cfg.restrictions),output:{summary:'已依据方法定位原文、比较已发布口径并整理差异。',citations:sources},formalDefinitionCreated:false};
  }

  function mcpTrial(cfg, input, context, recordId, currentConfig = cfg) {
    requireValue(context.scene !== 'sourceUnavailable','MCP 工具发现或连接失败');
    const tools=cfg.tools.filter(tool=>tool.status === 'active' && currentConfig.tools.some(current=>current.id === tool.id && current.status === 'active' && current.version === tool.version)).map(copy);
    if (!input.operation || input.operation === 'discover') { const query=String(input.query || '').toLowerCase(); return {operation:'discover',tools,matches:tools.filter(tool=>(tool.id+' '+tool.name+' '+tool.kind+' '+tool.centre).toLowerCase().includes(query)),provider:cfg.provider,connected:true,businessAuthorized:false}; }
    requireValue(input.operation === 'call','MCP 试用动作无效');
    const tool=cfg.tools.find(item=>item.id === input.toolId);
    requireValue(tool && tool.status === 'active','MCP 工具缺失或停用');
    const currentTool=currentConfig.tools.find(item=>item.id === tool.id);
    requireValue(currentTool && currentTool.status === 'active','当前提供方已撤销或停用此工具');
    requireValue(currentTool.version === tool.version,'当前提供方工具契约已经变更，旧引用需要重新核对');
    requireValue(input.toolVersion === undefined || input.toolVersion === tool.version,'工具提供方契约版本冲突');
    requireValue(context.allowedTools === undefined || context.allowedTools.includes(tool.id),'当前身份不允许使用该工具');
    requireValue((tool.scope || cfg.scope || []).every(scope=>scopeAllowed(scope,context)),'工具作用范围不在当前授权内');
    const argumentsValue=input.arguments || {}; schemaCheck(tool.inputSchema,argumentsValue,'工具输入');
    const call={toolId:tool.id,toolVersion:tool.version,kind:tool.kind,centre:tool.centre,arguments:copy(argumentsValue)};
    if (tool.kind === 'write') {
      const businessAction={id:'application-action-'+recordId,centre:'APP',toolId:tool.id,objectId:argumentsValue.objectId,parameters:copy(argumentsValue),businessRef:input.businessRef || null,status:context.scene === 'partial'?'unknown':'pending-confirmation',executed:false,businessSuccess:false,requiresCurrentAuthorization:true};
      const output={actionRef:businessAction.id,status:businessAction.status}; schemaCheck(tool.outputSchema,output,'工具输出');
      return {status:context.scene === 'partial'?'unknown':'pending-confirmation',operation:'call',call,output,businessAction,businessAuthorized:false,...(context.scene === 'partial'?{gaps:['应用协调未返回明确业务结果']}:{} )};
    }
    const output={objectId:argumentsValue.objectId,title:'客户资料固定样例',source:'数据中心固定样例',version:1}; schemaCheck(tool.outputSchema,output,'工具输出');
    return {operation:'call',call,output,businessRef:input.businessRef || null,simulatedAuthorization:'当前读取范围已核对',...(context.scene === 'partial'?{status:'partial',gaps:['关系资料未返回，读取结果不完整']}:{} )};
  }

  function serviceTrial(cfg, input, context, recordId) {
    question(input); requireValue(context.scene !== 'sourceUnavailable','外部 Agent 服务不可用');
    const cancelled=input.event === 'cancel', timeout=context.scene === 'modelTimeout', partial=context.scene === 'partial';
    const externalStatus=cancelled?(context.scene === 'cancelUnknown'?'cancel-unknown':'cancelled'):timeout?'timed-out':partial?'partial':'output-review';
    return {status:externalStatus,interactionKind:'external-service',externalTaskId:'external-task-'+recordId,identityRef:cfg.identityRef,capabilities:copy(cfg.capabilities),messages:text(input.message)?[{id:'external-message-'+recordId,content:input.message,direction:'outbound',simulated:true}]:[],progress:[{status:'delegated',reference:'external-task-'+recordId},{status:externalStatus,reference:'external-task-'+recordId}],output:timeout||cancelled?null:{summary:partial?'部分资料核对示例；缺口待补充':'外部 Agent 核对结果固定样例',reference:'external-output-'+recordId,reviewStatus:'pending'},externalStatus,cancelRequested:cancelled,cancelConfirmed:cancelled && externalStatus === 'cancelled',businessReverted:false,businessSuccess:false,durationMs:timeout?cfg.timeoutMs:240};
  }

  function dshTrial(cfg, input, context, recordId) {
    question(input); requireValue(context.scene !== 'sourceUnavailable' && context.scene !== 'applyFailure' && context.scene !== 'loadFailure','dsh 配置读取或应用失败');
    requireValue(!input.event || ['interrupt','resume'].includes(input.event),'未知宿主适配事件');
    requireValue(!input.event || cfg.enabledCapabilities.includes(input.event),'dsh 未启用所选中断或恢复能力');
    const mapping={platformTaskId:'platform-task-'+recordId,hostSessionId:'host-session-'+recordId,hostTaskId:'host-task-'+recordId,resultRef:'host-result-'+recordId,componentVersion:cfg.componentVersion};
    return {source:cfg.source,componentVersion:cfg.componentVersion,enabledCapabilities:copy(cfg.enabledCapabilities),mapping,context:{identityRef:cfg.identityRef,objectScope:copy(cfg.objectScope || []),allowedTools:copy(cfg.allowedTools || []),knowledgeSource:'AI 中心明确版本资料',semanticSource:'已发布固定语义'},events:[{event:'read',status:'succeeded',mapping:copy(mapping)},{event:'apply',status:'simulated',mapping:copy(mapping)},...(input.event?[{event:input.event,status:input.event === 'interrupt'?'interrupted':'resumed',mapping:copy(mapping)}]:[]),{event:'output',status:'review-pending',mapping:copy(mapping)}],realHostApplied:false,businessSuccess:false};
  }

  function employeeTrial(state, row, cfg, input, context, version) {
    question(input); requireValue(context.scene !== 'applyFailure' && context.scene !== 'loadFailure','员工配置或 SKILL 内容未应用，不能试运行');
    context=employeeContext(cfg,context);
    const dependencies=(cfg.dependencies || []).map(dependency=>({ref:dependency,row:rawResource(state,dependency.id)}));
    const models=dependencies.filter(entry=>entry.row.type === 'model'), chosen=models[0], modelConfig=configOf(chosen.row,chosen.ref.version);
    const modelCall=modelTrial(state,chosen.row,modelConfig,input,context,chosen.ref.version);
    const knowledge=dependencies.filter(entry=>entry.row.type === 'knowledge').map(entry=>({id:entry.row.id,version:entry.ref.version,documents:searchDocuments(configOf(entry.row,entry.ref.version),'',null,context,entry.row.draft).results}));
    const methods=dependencies.filter(entry=>entry.row.type === 'method').map(entry=>({id:entry.row.id,version:entry.ref.version,...methodTrial(state,configOf(entry.row,entry.ref.version),input,context)}));
    const skillResults=dependencies.filter(entry=>entry.row.type === 'skill').map(entry=>skillTrial(state,entry.row,configOf(entry.row,entry.ref.version),input,{...context,allowedTools:cfg.allowedTools},entry.ref.version));
    const tools=dependencies.filter(entry=>entry.row.type === 'mcp').flatMap(entry=>configOf(entry.row,entry.ref.version).tools.filter(tool=>tool.status === 'active' && cfg.allowedTools.includes(tool.id)).map(tool=>({...copy(tool),serviceId:entry.row.id,serviceVersion:entry.ref.version})));
    const output={summary:modelCall.actualModelId?'员工已按自身配置整理原文依据与待核对缺口。':'员工主模型及允许备用均未返回。',citations:knowledge.flatMap(entry=>entry.documents).slice(0,4)}; schemaCheck(cfg.outputSchema,output,'员工输出');
    return {status:modelCall.status,employeeId:row.id,employeeVersion:version ?? null,hostSessionId:'employee-session-'+row.id+'-'+(state.revision+1),job:cfg.job,identityRef:cfg.identityRef,objectScope:copy(cfg.objectScope),model:{id:modelCall.actualModelId,version:modelCall.modelVersion,configuration:copy(modelCall.configuration),attempts:modelCall.attempts,usage:modelCall.usage},knowledge,methods,tools,skills:skillResults.flatMap(result=>result.skills),output,semanticRefs:copy(cfg.semanticRefs || []),businessSuccess:false,reviewStatus:'pending'};
  }

  function resolveRuntime() {
    if (root.AIRuntime && typeof root.AIRuntime.dispatch === 'function') return root.AIRuntime;
    if (typeof module === 'object' && module.exports && typeof require === 'function') {
      try { return require('./ai-runtime.js'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
    }
    return null;
  }

  function dispatch(state, action, payload = {}, context = {}) {
    const rejected = message => ({ok:false,state,message});
    try {
      const validity=validateState(state); requireValue(validity.ok,validity.message);
      requireValue(object(payload) && object(context),'动作输入或上下文无效');
      requireValue(RESOURCE_ACTIONS.includes(action) || RUNTIME_ACTIONS.includes(action),'未知 AI 动作');
      requireValue(context.role !== 'viewer' && context.scene !== 'denied','只读身份或当前授权不允许管理和运行');
      requireValue(context.scene !== 'saveFailure','模拟保存失败，原输入和状态已保留');
      if (RUNTIME_ACTIONS.includes(action)) {
        const runtime=resolveRuntime(); requireValue(runtime && typeof runtime.dispatch === 'function','AI 运行模块尚未装载');
        let runtimePayload=payload;
        if(action === 'team-save'){
          requireValue(object(payload.config),'团队配置必须是对象');
          for(const field of ['members','taskPlan'])requireValue(payload.config[field] === undefined || Array.isArray(payload.config[field]),'新团队草稿的成员与子任务必须是数组');
          runtimePayload={...copy(payload),config:{...copy(payload.config),members:copy(payload.config.members || []),taskPlan:copy(payload.config.taskPlan || [])}};
        }
        const runtimeResult=runtime.dispatch(state,action,runtimePayload,context);
        if(runtimeResult.ok){const valid=validateState(runtimeResult.state);requireValue(valid.ok,valid.message);}
        return runtimeResult;
      }
      let changed=copy(state), row=payload.id?rawResource(changed,payload.id):null, resultId=payload.id, details;
      if (action === 'resource-save') {
        requireValue(TYPES.includes(payload.type) && text(payload.name),'请选择资源类型并填写名称');
        requireValue(!changed.resources.some(current=>current.id !== payload.id && current.type === payload.type && current.name === payload.name.trim()),'同类型资源名称已存在');
        safeConfig(payload.config);
        requireValue(!row || row.type === payload.type,'稳定资源标识不能变更资源类型');
        const value=copy(payload.config); value.dependencies=value.dependencies || [];
        if (payload.type === 'knowledge') {
          value.documents=(value.documents || []).map(doc=>{
            const previous=row?.draft.documents.find(current=>current.id === doc.id);
            const revised=previous && ['title','content','source','sourceVersion','scope','status','tags','expires','directory','semanticClaims','sourceStatus'].some(key=>JSON.stringify(doc[key]) !== JSON.stringify(previous[key]));
            if (previous && !revised) return copy(previous);
            const history=previous?[...(previous.history || []),{version:previous.version,config:copy({...previous,history:undefined})}]:[];
            return {...doc,tags:doc.tags || [],version:previous?previous.version+1:1,indexVersion:previous?.indexVersion || 0,status:savedDocumentStatus(doc.status,previous?.status),chunks:[],history};
          });
        }
        if (row) { row.name=payload.name.trim(); row.draft=value; row.draftAvailability='unchecked'; if (row.version === 0) row.availability='unchecked'; }
        else { resultId=payload.id || nextId(changed,payload.type,'resources'); requireValue(/^[a-z][a-z0-9-]*$/i.test(resultId),'资源标识只支持字母、数字与连字符'); changed.resources.push({id:resultId,type:payload.type,name:payload.name.trim(),status:'draft',availability:'unchecked',version:0,draft:value,published:null,history:[]}); }
      } else {
        requireValue(row,'资源不存在');
        requireValue(resourceAllowed(row.id,context),'资源没有当前读取或调用授权');
        if (action === 'resource-publish') {
          requireValue(context.scene !== 'applyFailure','配置未应用；草稿和旧版本已保留');
          const checked=checkResource(changed,row.id,context); requireValue(checked.ok,checked.issues.join('；'));
          if (row.version > 0 && !row.history.some(entry=>entry.version === row.version)) row.history.push({version:row.version,config:copy(row.published)});
          row.version++; row.published=copy(row.draft); row.history.push({version:row.version,config:copy(row.draft)}); row.status='active'; row.availability='available'; row.draftAvailability='available';
          details={version:row.version,config:copy(row.published),appliesTo:'后续明确启动',simulated:true};
        } else if (action === 'resource-status') {
          requireValue(['active','disabled','draft'].includes(payload.status),'资源状态无效'); requireValue(payload.status !== 'active' || row.version > 0,'尚无可引用版本的资源不能启用'); row.status=payload.status;
        } else if (action === 'resource-delete') {
          const users=consumers(changed,row.id); requireValue(!users.length,'资源仍被引用，先查看使用者或停用：'+users.map(user=>user.name).join('、')); changed.resources=changed.resources.filter(current=>current.id !== row.id);
        } else if (action.startsWith('knowledge-')) {
          requireValue(row.type === 'knowledge','此动作仅适用于知识库');
          requireValue(!disabled(row),'知识库已经停用或不可用');
          if (action === 'knowledge-document-save') {
            const supplied=copy(payload.document || {...payload,id:payload.documentId}); requireValue(object(supplied) && text(supplied.title) && text(supplied.content) && supplied.source && integer(supplied.sourceVersion,1) && text(supplied.scope),'资料需要标题、原文、来源版本与访问范围'); safeConfig(supplied);
            const documents=row.draft.documents, previous=documents.find(doc=>doc.id === supplied.id); const documentId=supplied.id || nextId(changed,'document','resources');
            requireValue(!documents.some(doc=>doc.id !== documentId && doc.title === supplied.title),'资料标题重复');
            requireValue(supplied.expires === undefined || supplied.expires === '' || Number.isFinite(Date.parse(supplied.expires)),'资料有效时间无效');
            const history=previous?[...(previous.history || []),{version:previous.version,config:copy({...previous,history:undefined})}]:[];
            const doc={...(previous || {}),...supplied,id:documentId,tags:supplied.tags || previous?.tags || [],version:previous?previous.version+1:1,indexVersion:previous?.indexVersion || 0,status:savedDocumentStatus(supplied.status,previous?.status),sourceStatus:supplied.sourceStatus || previous?.sourceStatus || 'available',chunks:[],history};
            if (previous) documents[documents.indexOf(previous)]=doc; else documents.push(doc);
            row.draftAvailability='unchecked'; if (row.version === 0) row.availability='unchecked'; details={document:copy(doc)}; resultId=documentId;
          } else if (action === 'knowledge-document-delete') {
            requireValue(row.draft.documents.some(doc=>doc.id === payload.documentId),'资料不存在'); row.draft.documents=row.draft.documents.filter(doc=>doc.id !== payload.documentId); row.draftAvailability='unchecked'; if (row.version === 0) row.availability='unchecked';
          } else if (action === 'knowledge-index') {
            requireValue(context.scene !== 'sourceUnavailable' && context.scene !== 'loadFailure','来源读取或文档处理失败，未产生新索引');
            const documents=row.draft.documents.filter(doc=>!payload.documentId || doc.id === payload.documentId); requireValue(documents.length>0,'没有可处理的资料');
            requireValue(documents.every(doc=>text(doc.content) && doc.sourceStatus !== 'unavailable'),'资料原文或来源不可用');
            const processed=[];
            for (const doc of documents) if (!inactiveDocument(doc)) { doc.indexVersion++; doc.chunks=chunksFor(doc,doc.indexVersion); doc.status='indexed'; processed.push({documentId:doc.id,documentVersion:doc.version,sourceVersion:doc.sourceVersion,indexVersion:doc.indexVersion,chunks:copy(doc.chunks)}); }
            const record={...recordBase(changed,row,row.draft,undefined,'knowledge-index',context),processed,results:processed}; changed.records.push(record); resultId=record.id; details=copy(record);
          } else if (action === 'knowledge-search') {
            requireValue(text(payload.query),'请输入检索问题'); requireValue(context.scene !== 'sourceUnavailable','资料来源不可用，无法检索');
            const version=payload.version === undefined || payload.version === 'draft'?undefined:Number(payload.version), selected=configOf(row,version); requireValue(selected,'检索资源版本不存在');
            const found=searchDocuments(selected,payload.query,payload.scope,context,row.draft); const record={...recordBase(changed,row,selected,version,'knowledge-search',context),query:payload.query,scope:payload.scope || '当前授权范围',...found}; changed.records.push(record); resultId=record.id; details=copy(record);
          }
        } else if (action === 'resource-test') {
          const version=payload.version === undefined || payload.version === 'draft'?undefined:Number(payload.version), selected=configOf(row,version); requireValue(selected,'试用资源版本不存在');
          const checked=checkResource(changed,row.id,{...context,version}); requireValue(checked.ok,checked.issues.join('；')); requireValue(context.scene !== 'sourceUnavailable','资源来源或服务不可用');
          const input=payload.input === undefined?{}:payload.input; requireValue(object(input),'试用输入必须是对象');
          const kind={knowledge:'knowledge-search',model:'model-call',skill:'skill-test',method:'method-test',mcp:'mcp-test',service:'service-test',dsh:'dsh-test',employee:'employee-test'}[row.type];
          const base=recordBase(changed,row,selected,version,kind,context); let receipt;
          if (row.type === 'model') receipt=modelTrial(changed,row,selected,input,context,version);
          else if (row.type === 'skill') receipt=skillTrial(changed,row,selected,input,context,version);
          else if (row.type === 'method') receipt=methodTrial(changed,selected,input,context);
          else if (row.type === 'mcp') receipt=mcpTrial(selected,input,context,base.id,version === undefined?selected:row.published);
          else if (row.type === 'service') receipt=serviceTrial(selected,input,context,base.id);
          else if (row.type === 'dsh') receipt=dshTrial(selected,input,context,base.id);
          else if (row.type === 'employee') receipt=employeeTrial(changed,row,selected,input,context,version);
          else { requireValue(text(input.query || input.question),'请输入检索问题'); receipt={query:input.query || input.question,...searchDocuments(selected,input.query || input.question,input.scope,context,row.draft)}; }
          const record={...base,...receipt}; changed.records.push(record); row.availability='available'; resultId=record.id; details=copy(record);
        }
      }
      changed.revision++;
      const valid=validateState(changed); requireValue(valid.ok,valid.message);
      return {ok:true,state:changed,message:details?.status === 'timed-out'?'模拟调用超时回执已保存':details?.status === 'pending-confirmation'?'模拟写动作已关联应用协调，等待授权与确认':action === 'resource-save'?'配置草稿已保存':action === 'resource-publish'?'可引用示例版本已形成':'AI 示例状态已更新',id:resultId,...(details?{details}:{} )};
    } catch (error) { return rejected(error.message); }
  }

  return {createDemo,validateState,dispatch,resource,config,consumers,checkResource};
});
