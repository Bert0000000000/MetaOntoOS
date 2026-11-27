# F4 受控本体版本切换证据

`STATUS: PASS`

## 目的

验证已发布 AI 员工绑定的本体版本不随 active 模型切换而漂移，并在切换回原 active 后保持一致。

## 操作

1. 读取 active：`local-ontology@snapshot-5`，revision 6，digest `111e64f0cd5368dfbc3dd079f9031809a15612ea4959cdbe729f928c4a5496ee`。
2. 执行 `activateModel` 切换到 `local-ontology@23.1`，返回 active revision 4，digest `ab894eb300a28f6af50426af06eaa2b0399a058908594e1c620dae59d714886d`。
3. 切换期间读取两个已发布员工的版本详情：
   - `18fa3696-1978-4d57-9c7d-1104ed40a33a`（key `f4-pin-ontology-23`）→ `ontology.version=23.1`。
   - `97e7fdf0-ec96-4543-993c-6f5f70552285` → `ontology.version=snapshot-5`。
4. 执行 `activateModel` 恢复 `local-ontology@snapshot-5`，active revision 6，digest 与切换前一致。
5. 恢复后再读两个员工版本详情，绑定分别为 23.1 与 snapshot-5，未漂移。

## 断言

- `beforeSnapshot5: true`
- `switchedTo231: true`
- `aPinned231: true`
- `bPinnedSnapshot5: true`
- `restoredSnapshot5: true`
- `aStill231: true`
- `bStillSnapshot5: true`
- `verdict: true`

## 证据

- `result.json`：完整响应、命令 operationId、切换前后 active 元数据、员工版本详情。
- 执行脚本：`.local/f4-controlled-switch.mjs`（临时脚本，不提交）。

## 边界

- 这是受控切换演练，不是员工发布新版本；员工发布版本在切换前后均固定其创建时绑定的本体版本。
- active 切换是全局操作，脚本在 finally 中恢复；恢复后再次读取 active 与员工版本，均与切换前一致。
