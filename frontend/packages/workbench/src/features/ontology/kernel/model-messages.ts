const messages:Record<string,string>={
 REVISION_CONFLICT:'本体修订已变化。输入已保留，请明确放弃后读取当前版本，再合并修改。',
 MODEL_IMMUTABLE:'已发布版本不可修改，请复制新版本。',MODEL_NOT_FOUND:'本体版本不存在，请刷新目录。',
 TYPE_MODEL_HAS_EXTRA_OBJECT_TYPES:'该版本同时包含多个对象类型，不符合“一个本体=一个对象类型”。请从该类型的历史已发布版本复制新版本，或联系管理员修复旧混合版本后再编辑。',
 FORBIDDEN:'当前账号没有此操作的权限，请联系管理员。',AUTHORIZATION_CHANGED:'权限已变化，请重新读取后再操作。',
 SEMANTIC_REVISION_CHANGED:'本体版本目录已变化，请刷新目录。',MODEL_DIRECTORY_UNAVAILABLE:'本体版本目录暂不可用，请重试。',
 SEMANTIC_UNCONFIGURED:'语义内核尚未配置，请配置 Neo4j 后重新读取。',SEMANTIC_UNAVAILABLE:'本体服务暂不可用，请重新读取。',
 EMPTY_MODEL:'至少需要一个对象类型。',DUPLICATE_DEFINITION:'同一范围内的类型、属性或角色标识不能重复。',
 INVALID_IDENTIFIER:'标识不能为空，最长 128 字，且不能包含路径符号、百分号或控制字符。',
 INVALID_PROPERTY:'属性类型须为文本、数字或布尔值，并选择是否必填。',EMPTY_ROLES:'每个关系类型至少需要一个参与角色。',
 CARDINALITY:'角色基数必须为非负整数，最大数量不能小于最小数量；每对象关系上限至少为 1。',
 UNKNOWN_OBJECT_TYPE:'角色包含未选择或已移除的对象类型，请在允许对象类型中修正。',
 OPERATION_CONFLICT:'操作标识已对应其他命令，请保留输入并核对原操作。',
 AUTHORIZATION_UNAVAILABLE:'权限服务暂不可用，请稍后重新读取。',
 MODEL_API_UNAVAILABLE:'本体服务暂不可用，请重新读取。',INVALID_MODEL_RESPONSE:'模型响应与请求不一致，请重新读取。',
 MODEL_RESPONSE_TOO_LARGE:'模型响应超过 2 MiB，请缩小页面后重试。',
 UNSUPPORTED_PROPERTY_TYPE:'属性业务类型不受语义内核支持，请改为文本、数值、布尔、日期、枚举或对象引用。',
 UNSUPPORTED_CARDINALITY:'关系的数量约束不受语义内核支持，请改为 1:1、1:n、n:1 或 n:n。',
 INVALID_RELATION:'关系缺少起点或终点对象，请补全后重试。',
 SECTIONS_MISSING:'模型缺少可编辑的工作区内容，请重新读取本体版本。',
 TYPE_MODEL_IDENTITY_LOCKED:'该本体已登记为独立对象类型，保存时必须保留与其本体标识一致且唯一的对象类型，不能替换成其他对象。请恢复原对象定义；如需下架类型，请通过类型退役流程。',
 RESERVED_INTERNAL_VERSION:'以 auto- 开头的版本标识是识别采纳、数据登记内部工作副本的保留通道，不能在用户版本中使用。请改用普通版本号（例如 1.2）。',
 PUBLISH_BASE_CONFLICT:'当前生效版本已变化，该草稿基于较早版本创建。为避免覆盖他人或后续的发布，本次发布已拒绝；请从当前生效版本重新创建下一版本并带上你的修改。',
 PUBLISH_BASE_REQUIRED:'该草稿创建较早，没有记录发布基线。为避免覆盖不确定的生效版本，请从当前生效版本重新创建下一版本后再发布。',
 PUBLISH_TYPE_IN_USE:'该版本要删除的对象类型仍有实例数据。请先迁移这些对象或走类型退役流程，不能直接发布。',
 PUBLISH_PROPERTY_IN_USE:'该版本要删除的属性仍被已有对象实例写入。请先迁移历史数据或保留只读字段，不能直接发布。',
 PUBLISH_RELATION_TYPE_IN_USE:'该版本要删除的关系类型仍有关系实例。请先迁移或清理这些实例，不能直接发布。',
 PUBLISH_DATA_SCAN_TRUNCATED:'该类型实例数量超过发布前扫描上限，无法确认删除类型/属性是否会丢数据。请先迁移或缩小范围后再发布。',
};
export function modelIssue(code:string):string{return messages[code]??'本体操作未完成，请核对输入或重新读取。';}
export function modelError(error:unknown):string{
 const e=error as {code?:string;message?:string};return e?.code?modelIssue(e.code)+'（'+e.code+'）':e?.message??'本体操作未完成，请重试。';
}
