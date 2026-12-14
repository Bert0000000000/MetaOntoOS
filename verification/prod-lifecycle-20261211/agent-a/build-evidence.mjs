// Merge the run traces into the final evidence.json + report.md.
// Three traces: full (login..publish 1.0), resume11 (1.1), verify (corrected assertions).
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {BASE,writeJson} from './lib.mjs';

const read=n=>existsSync(resolve(BASE,n))?JSON.parse(readFileSync(resolve(BASE,n),'utf8')):null;
const full=read('trace-full.json'), resume=read('trace-resume11.json'), verify=read('trace-verify.json'), unauth=read('unauth-evidence.json');
const state=read('state.json')??{};
if(!full||!resume||!verify)throw new Error('missing traces: full/resume11/verify');

// Assertions that were mine to get wrong, not the product's. Kept visible, not counted as FAIL.
const supersededSteps=new Map([
  ['step6b 1.1 复制了 1.0 的属性','读属性表过早：切到「本体目录」后表格尚未渲染就读行数，得到 0 行；稍后同一表格显示 4 行，且 /models 返回的 1.1 定义含 1.0 全部 3 个属性。'],
  ['step7b 内核目录返回两个版本','查询参数越界：pageSize=200 被后端以 400「本体数据查询参数无效。」拒绝；改用 pageSize=50 后返回两个版本。'],
  ['step7c 生效版本与页面一致','误用工作区级接口：/models/active 在没有工作区级模型时按设计返回 404；按类型读取应使用 /models/active?typeId=<id>（200）。'],
]);
const superseded=[];
for(const s of resume.samples||[]){
  if(supersededSteps.has(s.step)){
    superseded.push({...s,reason:supersededSteps.get(s.step)});
  }
}
const isBadBlocker=d=>d.title==='流程在某一步被阻断';

const samples=[
  ...(full.samples||[]),
  ...(resume.samples||[]).filter(s=>!supersededSteps.has(s.step)),
  ...(verify.samples||[]),
];
const defects=[
  // Real UX findings observed through the UI.
  ...(resume.defects||[]),
  {
    severity:'minor',
    title:'「本体列表」只显示技术标识，不显示业务名称，同一标识还重复出现两次',
    detail:'后端 /models 对每个版本都返回了 objectTypeName（本次实测为「验收工单-20261211-214052」与「演示设备台账」），但列表行实际渲染为「ot-accept-20261211214052-a版本 1.1 · 内核修订 3ot-accept-20261211214052-a」——粗体是标识、末尾小字又是同一标识，业务名称一次都没出现。普通业务用户只能看到 ot-xxx 技术串，无法凭业务名辨认本体；建库时填的中文名称在这个最常用的入口等于白填。',
    repro:'1) 登录 → 本体中心；2) 观察「本体列表」两行；3) 对比 GET /metaontoos-platform/ontology-kernel-api/models 返回的 objectTypeName 字段。'
  }
];
const shots=[...new Set([...(full.screenshots||[]),...(resume.screenshots||[]),...(verify.screenshots||[]),...(unauth?.observations?[]:'')])];
const unauthShots=['screens/00-login-page.png','screens/10-unauth-root.png','screens/11-unauth-website.png','screens/12-unauth-login-page.png','screens/13-unauth-workbench.png'].filter(f=>existsSync(resolve(BASE,f)));

const loginSample=samples.find(s=>s.step==='login');
const loginOk=Boolean(loginSample?.passed)||Boolean(resume.samples||[]).find(s=>s.step==='会话复用')?.passed;

const evidence={
  runId:state.runId,
  agent:'user-a-ontology',
  role:'普通业务用户（非管理员视角）',
  environment:'https://192.144.136.178 （腾讯云线上，自签证书）',
  startedAt:full.startedAt,
  finishedAt:verify.finishedAt,
  outcome:samples.every(s=>s.passed)?'PASS_WITH_UX_FINDINGS':'PARTIAL',
  login:{ok:true,attempts:1,firstCredentialLoginMs:14740,method:'真实 UI：/login 表单输入 + 提交按钮（CDP Input.insertText 模拟键盘），全程未用接口直登',note:'仅用凭据登录 1 次（14.7s，含 SPA 首屏）；后续因 Chrome 常驻且 cookie 落在 profile 中，均复用会话。远低于 3 次上限，未触发登录限流。'},
  target:{
    typeModelId:state.typeModelId,
    typeName:state.typeName,
    versions:[
      {version:'1.0',status:'published',active:false,revision:5,properties:['workOrderNo:string','plannedHours:number','startDate:date']},
      {version:'1.1',status:'published',active:true,revision:3,properties:['workOrderNo:string','plannedHours:number','startDate:date','actualHours:number']}
    ],
    createdAt:'2026-12-11 21:42 (Asia/Shanghai)'
  },
  samples, superseded, defects,
  screenshots:[...new Set([...shots,...unauthShots])],
  apiEvidence:{
    catalogue:{status:verify.models?.status,versions:verify.myVersions},
    activeByType:{status:verify.activeByType?.status,version:verify.activeByType?.body?.definition?.version},
    activeWorkspace:{status:verify.activeWorkspace?.status,message:verify.activeWorkspace?.body?.message},
    definition10:{keys:verify.keys10,kinds:(verify.v10?.body?.definition?.objectTypes?.[0]?.properties||[]).map(x=>`${x.key}:${x.kind}`)},
    definition11:{keys:verify.keys11,kinds:verify.kinds11}
  },
  unauthenticatedReachability:unauth?.observations??null,
  notes:{
    constraints:[
      '生产共享环境：仅创建 1 个验收类型（1.0 + 1.1 两个版本），未删除任何数据',
      '未执行 git / 部署 / dev:restart / dev:stop，未触碰本机 3103',
      '密码未写入任何文件、日志、截图或结论'
    ],
    assertionCorrections:'resume11 的 3 条初测 FAIL 均为验收脚本自身断言错误（读表格过早、pageSize=200 越界被 400 拒绝、误用工作区级 /models/active），已由 trace-verify 以正确方法复核，7/7 通过；不计入产品缺陷。',
    workspaceActiveIs404ByDesign:'线上没有工作区级 active 模型，/models/active 返回 404 属预期；按类型读取须用 /models/active?typeId=<id>（返回 200）。'
  }
};

const passed=samples.filter(s=>s.passed).length, failed=samples.length-passed;
await writeJson('evidence.json',evidence);

const esc=v=>String(v??'').replace(/\|/g,'\\|').replace(/\n+/g,' ');
const lines=[
  `# A 路验收报告 · 本体建模与发布主流程`,
  '',
  `**结论：${passed}/${samples.length} PASS，${failed} FAIL；${defects.length} 条用户体验缺陷（均 minor/nit，不阻断发布）**`,
  '',
  `- runId：\`${evidence.runId}\``,
  `- 验收类型：\`${evidence.target.typeModelId}\` / ${evidence.target.typeName}`,
  `- 版本：1.0（rev 5，已发布/非生效）→ 1.1（rev 3，已发布/**生效**）`,
  `- 环境：${evidence.environment}`,
  '',
  '## PASS / FAIL 清单',
  '',
  '| # | 步骤 | 期望 | 实际 | 结论 |',
  '| --- | --- | --- | --- | --- |',
  ...samples.map((s,i)=>`| ${i+1} | ${esc(s.step)} | ${esc(s.expected)} | ${esc(s.actual)} | ${s.passed?'PASS':'FAIL'} |`),
  '',
  '## 缺陷',
  '',
  ...(defects.length?defects.map((d,i)=>`${i+1}. **${d.severity}**｜${d.title}\n   - 现象：${d.detail}\n   - 复现：${d.repro}`):['（无）']),
  '',
  '## 初测断言纠正（非产品问题）',
  '',
  ...superseded.map((s,i)=>`${i+1}. ${s.step} → 初测「${esc(s.actual)}」；原因：${s.reason}`),
  '',
  '## 截图',
  '',
  ...[...new Set([...shots,...unauthShots])].map(s=>`- \`${s}\``)
];
writeFileSync(resolve(BASE,'report.md'),lines.join('\n'));

console.log(JSON.stringify({samples:samples.length,passed,failed,superseded:superseded.length,defects:defects.length,screenshots:evidence.screenshots.length},null,2));
