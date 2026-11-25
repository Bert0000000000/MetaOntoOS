
## 11. Addendum 2026-11-26T03:28+08:00 — 映射物化复核（ACC-003/F2/F3/A9）

触发：lead 在验收环境用既有 BOM 映射计划重建了一个指向 active v23.1 的 run 并 apply，需复核“事实未物化”是否仍准确。本节只追加证据，**不改变 §8/§10 的总体验收结论**。

### 11.1 实测

- 计划来源：既有 run `3172c93f-396f-4d75-bb05-49c933f14713` 的 BOM plan；把 model 换成 active `local-ontology@23.1` + active digest。
- 新 run `669e7554-b7be-4644-b129-4701c18c5714`：`POST /semantic-data-api/mapping/checks` → 200，status `ready`，issues 0。
- apply：200，`state:"committed"`，receipt `{kind:"materializeObjects",entityId:"669e7554-...",revision:1}`。
- coverage：`GET /semantic-data-api/mapping/coverage?assetIds=eab6c3e4...t.54mp5paZ` → 200，status `committed`，issueCount 0。
- 但对象查询仍不可用：
  - `mode=published` 无 version → 422 `BOUND_OBJECT_UNBOUND`（对象尚未绑定可查询来源）。
  - `mode=published, version=23.1` → 422 `BOUND_SOURCE_UNAVAILABLE`（指定正式版本不可读取）。
  - `mode=draft` → 422 `BOUND_VALUE_INVALID`（来源包含无效数值；BOM 数值列存在空值/非数值）。
- 因而无法取得 `totalRows`/行证据，不能把 F3、A9 升为 PASS；ACC-003 仍为阻断，但原因从“mapping 从未 committed”修正为“committed 后仍无 binding，且源数值质量不满足读取校验”。

### 11.2 结论

- ACC-003 仍 **BLOCKED**（F2/F3/A9 不可验收），统计与总体验收结论不变。
- 这证明“mapping 运行→物化回执”链路本身可走通，但“物化→可查询对象”仍断在 binding 与数据质量两处，属于产品缺口而非单纯演示数据缺失。
- 证据：`verification/2026-11-26-round1/fixes/mapping/v231-materialize.json`，脚本 `verification/2026-11-26-round1/tools/materialize-v231.mjs`。
