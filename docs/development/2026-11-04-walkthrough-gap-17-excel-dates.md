# 走查条目 17：Excel 日期不再按序列号存储（2026-11-04）

**背景：** [2026-10-27 走查复核](2026-11-04-walkthrough-gap-recheck.md) 条目 17：MPS 交付日期显示为 `46037`（Excel 序列号）。复核确认解析器原样读取 `cell.v`，不读 `xl/styles.xml` 的 `numFmt`，也没有 1900/1904 基准换算；`date` 映射只做 `Date.parse` 校验，所以序列号被当成合法字符串继续传输。

## 修改

`backend/src/recognition/parser-worker.mjs`（XLSX 分支）：

1. 读取 `xl/styles.xml`：`cellXfs` 的 `numFmtId` + 自定义 `numFmts` 的 `formatCode`，得到每个单元格样式的日期/时间类型；
2. 日期格式识别忽略引号字面量与 `[...]` 区段（避免 `"m"`、`[Red]` 误判）；内置格式区分日期（14–17、22、27–36、50–58）与纯时间（18–21、45–47）；
3. 数值单元格命中日期/时间样式时转换：
   - 日期：Excel 序列号 → ISO 文本；1900 系统保留闰日偏移（`n>=60` 用 1899-12-30 基准），`date1904` 工作簿用 1904-01-01 基准；整日输出 `YYYY-MM-DD`，带小数输出 `YYYY-MM-DDTHH:mm:ss`；
   - 纯时间：输出 `HH:mm:ss`，不再伪造成 1899 年日期；
4. 普通数值、共享字符串、布尔、公式缓存值行为不变。

`backend/tests/recognition-parser.test.ts`：`xlsx()` 辅助函数支持注入 `styles` 与 `workbookPr`；新增用例覆盖
- 内置日期格式 `46037` → `2026-01-15`；
- 自定义格式 `yyyy"年"m"月"d"日"`（numFmtId 164）；
- 日期时间格式 `46037.5` → `2026-01-15T12:00:00`；
- 纯时间格式 `0.5` → `12:00:00`；
- 无样式数字 `46037` 保持原样；
- `date1904="1"` 工作簿 `46037` → `2030-01-16`（同一套用例双跑）。

## 验证记录

```bash
cd backend
npx tsx --test tests/recognition-parser.test.ts     # tests 10 / pass 10 / fail 0
npx tsx --test tests/data-mapping-validation.test.ts # tests 7 / pass 7 / fail 0
npm run typecheck                                    # 0 error
```

## 边界

- 只影响**新解析**的文件；已入库的旧数据集仍是序列号文本，需要重新上传/重新解析才能得到日期。
- CSV 未做日期推断（CSV 无单元格样式，保持原文本）。
- 映射层 `convertMappingValue('date')` 仍只做 `Date.parse` 校验（历史数据兼容考虑，本次未收紧）；日期正确性来源改为解析器输出的 ISO 文本。
- 未新增迁移、未改后端接口、未动生产。
