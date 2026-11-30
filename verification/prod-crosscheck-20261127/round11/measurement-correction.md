# Round 11 — 测量修正

`U11-17`（本体中心首屏 45.4–45.8s）是探针等待条件造成的假阳性，不是产品性能缺陷。

## 独立复测

2026-11-30 18:25，使用 Chrome 158 headless、同一 dev-login 会话、同一 1440×820 视口，直接采样：

| 相对导航时间 | readyState | path | body 文本长度 | 本体行数 | 加载中 |
| ---: | --- | --- | ---: | ---: | --- |
| 472ms | loading | /workbench | 0 | 0 | false |
| 1,489ms | complete | /workbench | 24 | 0 | false |
| 2,525ms | complete | /workbench | 299 | 0 | true |
| 3,533ms | complete | /workbench | 318 | 0 | true |
| **4,540ms** | complete | /workbench | 1,976 | **34** | **false** |

本体中心实际在 **4.54s** 内可读，34 行对象全部出现，与 DATA 4.54s / AI 4.88s / APP 4.18s / SHARED 4.42s 同量级。

## 原因

round11 UI 探针的 `settle()` 要求 `document.readyState === 'complete'`，且 body 文本长度连续两次相同才返回；本轮在导航后先经过一次 303 到 `/workbench`、再异步选中心，探针把等待/稳定窗口计入了首屏耗时，最终在 45s 上限返回。内容实际早已可读。

## 结论

- U11-17 撤销，不登记为性能 issue。
- 修正后 UI：18 状态，16 pass、2 fail（U11-16 P3 URL 归一化、U11-82 P2 无 git SHA），P0/P1=0。
- 原始 `agent-ui11.json` 保留作为探针原始证据，不追改；以本修正与 `final-report.md` 为准。
