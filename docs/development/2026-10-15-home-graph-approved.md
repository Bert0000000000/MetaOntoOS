# 首页本体图谱确认版

2026-10-15，用户确认当前视觉效果并要求提交、合并 main、推送远端。本记录描述最终版本；本地临时迭代稿和历史截图不作为最终验收基准。

## 视觉与交互

- 3D 中所有真实本体粒子组成中央球体，根对象与分支保留内层层次；外围仅保留三条低亮倾斜轨道和三个运行光点。核心点阵、星尘与短尾迹均为装饰，不计入本体、关系或属性统计。
- 2D 中全部本体组成一个圆形知识网络，保留局部聚类、细线关系与可见节点避让；支持缩放、平移和适应画布。600 个隔离样本在桌面与手机视口均无可见球体重叠。
- 两种模式均读取平台解析后的主题色。独立预览跟随系统主题，平台内嵌跟随宿主；模式切换不改变主题。深色沿用平台黑金，浅色沿用蓝青。
- 搜索结果只旋转或移动目标到画面中央，关闭详情；点击真实球体后才向左移动，并展开直属下级或对象属性。支持直接返回祖先、取消搜索、刷新恢复和模型异常恢复。
- 默认播放遵循系统减少动态设置，用户明确选择播放或暂停后持久保存；明确播放可以覆盖系统减少动态。离屏暂停，回到可见区域自动恢复。
- 几何与材质贴图复用缓存；标签避让使用空间索引，缩放时剔除离屏节点，指针坐标不在每帧重新测量布局。

## 平台集成

`OrbitHome.tsx` 内嵌图谱 HTML、CSS、`orbit-effects.js` 和 `orbit.js`，使用现有 `useOntologyOrbit` 提供的实际模型。主题适配器为首页 srcdoc 同步平台色值，同时保留旧页面主题支持。新增渲染器由现有原型快照流程递归收录，没有增加第三方运行时依赖。

实际本地日常客户端的四份嵌入图谱资源已逐字节核对，与确认版一致；本次提交不重启日常服务。8788 页面是明确标注的 600 个模拟本体预览，隔离模型见 [model.json](../../integrations/dsh-workbench/verification/orbit-scale-600/model.json)，不代表业务数据库数据。

## 合并前验证

- 完整源码测试：720 项通过，0 失败、0 跳过。
- 官网与工作台类型检查，官网、旧插件及正式平台客户端构建通过。
- 布局 9 项、效果与实际 OrbitHome 19 项、搜索与层级导航 18 项、状态恢复 4 项，共 50 项浏览器检查通过；页面错误和非预期请求为 0，应用源码指纹稳定。
- 性能 14 组、36 项断言通过，覆盖默认 24 / 180 对象与 600 对象的 2D、3D、下钻、放大拖动、减少动态及离屏恢复；所有采样的帧内几何读取均为 0。600 对象桌面 3D 约 29.84fps、rAF P95 5.2ms，手机视口约 18.97fps、P95 4.8ms。
- 合并前只读审查无 Critical / Important / Minor 问题，差异检查通过。

可重跑的浏览器命令：

```powershell
npm run test:orbit-layout --prefix integrations/dsh-workbench
npm run test:orbit-effects --prefix integrations/dsh-workbench
npm run test:orbit-globe --prefix integrations/dsh-workbench
node integrations/dsh-workbench/scripts/test-orbit-state-browser.mjs
npm run test:orbit-performance --prefix integrations/dsh-workbench
$env:ORBIT_PERF_MODEL_FILE = 'integrations/dsh-workbench/verification/orbit-scale-600/model.json'
$env:ORBIT_PERF_FILTER = '600'
npm run test:orbit-performance --prefix integrations/dsh-workbench
```

最终本地报告保存在 `integrations/dsh-workbench/verification/` 下的 `orbit-layout/release`、`orbit-effects/release`、`orbit-globe/release`、`orbit-state/release`、`orbit-performance/release` 和 `orbit-performance/release-600`。新增四套浏览器测试已加入 package.json 和 GitHub 平台 CI，CI 会重新生成报告，而不以历史报告判定通过。

浏览器检查使用只读模型与主题 fixture，没有登录日常账户、写入业务数据或调用模型服务。性能样本使用当前机器 Chromium 和 DPR=1；手机为 390×844 视口，rAF CPU 不包括 GPU / compositor 时间，不能作为全部设备的帧率承诺。

## 确认版截图

以下为用户确认时的 600 本体隔离预览，保留有限截图作为视觉基准：

![深色 3D 中央本体球与三条淡轨道](../../integrations/dsh-workbench/verification/orbit-scale-600/approved/desktop-overview.png)

![深色 2D 圆形知识网络](../../integrations/dsh-workbench/verification/orbit-scale-600/approved/desktop-knowledge-2d.png)

![浅色 2D 圆形知识网络](../../integrations/dsh-workbench/verification/orbit-scale-600/approved/desktop-knowledge-light-2d.png)

![手机视口 3D 图谱](../../integrations/dsh-workbench/verification/orbit-scale-600/approved/mobile-overview.png)
