# 失败的分析不再抹掉可审核候选

- 日期：2026-11-25
- 范围：本体中心「上传文档识别」AI 分析失败时的任务状态
- 关联：`docs/development/2026-11-25-recognition-inference-dsh-0.2.3.md`（本轮三层修复）、
  `docs/development/2026-11-25-personal-runtime-lease-recovery.md`（D1）

## 现象

交叉验证（A）复现：文档解析完成、AI 分析产出 3 个候选后采纳其中 1 个，再点「重新分析」，
`/start` 返回 200，但任务很快变成「分析失败」，错误为
`ENGINE_RESULT_INVALID：逆向发现结果含无效引用或缺少可核对来源。`，候选从 3 个变成 0 个；
同一任务重试 4 次全部失败。同文件新建任务、同模型修订分析成功，说明文件与模型都不是触发条件。

引擎阶段回放显示：相同输入下模型阶段偶发产出内部引用不一致的合并草稿（例如 contract 修复后
属性 id 改名、关系 joins 仍引用旧 id），后端 `adaptEngineResult` 在 `:57` 起校验失败并抛出
不带定位信息的 `ENGINE_RESULT_INVALID`。

## 根因

1. `RecognitionRepository.begin()`（`backend/src/recognition/repository.ts`）在分析开始时立即
   清空 `task.candidates` / `task.questions`，这是“重新分析将替换未采纳候选”的既有设计。
2. 同文件 `settle()` 的失败分支只写 `run.error` / `task.error`，**不恢复**上一轮成功结果。
   于是一次失败就把最后一次可审核的候选清成 0，用户既看不到、也无法继续审核。
3. `adoptRecognitionCandidates()` 要求 `task.status==='ready'`，因此即使候选被恢复，
   失败状态下也无法采纳。

## 修复

- `settle()` 失败分支：从 `task.runs` 里找到最近一次 `succeeded` 且带 `result` 的运行，
  恢复其 `candidates` / `questions`，并把 `task.targetModelRevision` 一并恢复到该次运行
  的模型修订。任务状态仍为 `failed`，最新失败仍记录在 `runs` 与 `task.error`。
- `adoptRecognitionCandidates()`：允许 `status==='failed'` 且仍有候选的任务采纳
  （其余状态不变）。模型修订已按上一可用结果钉住，模型已前移时仍由
  `MODEL_CHANGED` 要求显式 `acknowledgeModelChange`；候选本身在采纳时按当前模型重新校验。
- 不改引擎合并/校验逻辑：本次只保证“失败不替换上一可用结果”，模型阶段产出不稳定的
  健壮性问题列为遗留项。

## 证据

- 新增 `backend/tests/recognition-analysis-recovery.test.ts`：构造一个只抛
  `ENGINE_RESULT_INVALID` 的分析器，验证
  1) `submitCandidates` 后 2 个候选可审核；
  2) 失败后状态为 `failed`、`runs` 记录失败、候选仍是 2 个、`targetModelRevision` 保持；
  3) 连续第二次失败仍保留同一组候选；
  4) 失败状态下仍可按钉住的模型修订采纳。
- 回归：`recognition-review-recovery`、`recognition-workflow`、`recognition-kernel-adoption`、
  `recognition-domain` 共 13 项通过；`recognition-api` 4 项通过；`npm run typecheck --prefix backend`
  0 error。

## 边界与后续

- 不诊断“哪个引用坏了”：`fail()` 仍只抛统一文案；模型原始草稿不落盘，事后定位仍困难。
  建议后续在 `adaptEngineResult` 的失败里带上阶段与字段路径（不落模型原文）。
- 未做自动重试：一次失败仍立刻暴露给用户，只是不再清空上一可用候选。
- 前端“重新分析”的提示语已说明会替换未采纳候选；失败时保留候选与提示语不冲突，
  但面板仍需区分“结果是上一轮的”。后续可在任务状态区标注候选所属修订。
