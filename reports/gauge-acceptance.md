# 织尺校准台验收报告

生成时间：2026-12-11T17:13:48.026Z

## 验收条件

| 项 | 值 |
| --- | --- |
| 视口 | 800×680（deviceScaleFactor=1） |
| CPU 降速 | 4×（Emulation.setCPUThrottlingRate） |
| 网络 | 校准页纯本地静态资源，无限速 |
| 浏览器 | /home/node/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell |

## 题目要求记录的标签数量

| 指标 | 实测值 |
| --- | --- |
| 首开重新测量的标签数 | **1991** |
| 首开浏览器保留的标签尺寸数 | **13** |
| 40 次调节每帧重新测量标签数 | **1991**（恒定，无跨帧复用） |
| 40 次调节保留标签尺寸数（最小/最大） | **13 / 14** |

## 性能硬指标

- 40 次连续调节的画面更新间隔 **P95 = 53.6 ms**（题目硬指标，限值 140），该序列最大间隔 58.0 ms；单次调节动作到整帧完成最大 27 ms（页面时钟；Node 墙钟含协议往返最大 53 ms）。
- 全程会话 P95 = 152.2 ms、最大间隔 30173.3 ms（**参考值**：含冷开后核对、截图、换单位/换面各节之间的操作停顿，不是连续调节口径，不与 140ms 限值比较）；连续工作时整帧计算+绘制最大耗时 37.2 ms。
- 每次单位/近远/换面切换的端到端上屏耗时：

| 切换 | 值 | 页面 ms | Node 墙钟 ms |
| --- | --- | --- | --- |
| unit | cm | 10 | 24 |
| face | back | 12 | 24 |
| position | far | 11 | 31 |
| unit | mm | 8 | 27 |
| face | front | 9 | 26 |
| position | near | 8 | 30 |

## 全部检查结果

| 结果 | 检查 | 明细 |
| --- | --- | --- |
| ✅ PASS | 冷开后近点正面毫米标尺完整上屏 | {"coldOpenMs":496,"coldData":{"ready":"1","frameKey":"near:front:mm:100","position":"near","face":"front","unit":"mm","adjust":"100","separated":"1","measured":"1991","kept":"13","datumPx":"360","readingMm":"26.000000"}} |
| ✅ PASS | 近点读数 = 26.0 mm（独立复算校准公式） | {"statusText":"26.0 mm","readingMm":"26.000000","expected":26} |
| ✅ PASS | 近点三处强制标签（两基准+读数）位置/文本正确 | {"forcedOk":true,"positionsOk":true,"inBounds":true,"noCover":true,"firstBad":null,"directionOk":true,"forcedCount":3,"kept":13} |
| ✅ PASS | 近点标签均在画布内且普通刻度不互相盖住 | {"firstBad":null,"kept":13} |
| ✅ PASS | 正面读数方向随源尺坐标向右增大 | {"kept":13} |
| ✅ PASS | 两基准投影像素距离 = 360 px | {"datumPx":"360"} |
| ✅ PASS | 主线像素贴合布面（y=63 全线为尺线色） | [{"x":8,"rgba":[55,75,107,255]},{"x":120,"rgba":[55,75,107,255]},{"x":360,"rgba":[55,75,107,255]},{"x":600,"rgba":[55,75,107,255]},{"x":712,"rgba":[55,75,107,255]}] |
| ✅ PASS | 布面竖纹已绘制（非底衬色） | [{"x":8,"rgba":[211,190,157,255]},{"x":120,"rgba":[211,190,157,255]},{"x":360,"rgba":[188,163,132,255]},{"x":600,"rgba":[211,190,157,255]},{"x":712,"rgba":[211,190,157,255]}] |
| ✅ PASS | 首开重新测量标签数 = 1991（全候选，无跨帧复用） | {"measured":1991,"kept":13} |
| ✅ PASS | 首开保留标签尺寸数 > 0 且 ≤ 候选数 | {"measured":1991,"kept":13} |
| ✅ PASS | 40 次间距调节全部在 220ms 内完成对应帧 | {"over220":0,"frames":40,"maxElapsed":27} |
| ✅ PASS | 连续画面更新间隔 P95 ≤ 140ms | {"p95Ms":53.60000000055879,"maxMs":58,"samples":39,"limitMs":140} |
| ✅ PASS | 反复调节时每帧重新测量标签数恒定 = 1991 | {"unique":[1991]} |
| ✅ PASS | 反复调节时保留标签尺寸数始终 > 0 | {"minKept":13,"maxKept":14} |
| ✅ PASS | 调节后读数按实测间距线性换算 | {"lastAdjust":47,"readingMm":"12.220000","expected":12.219999999999999} |
| ✅ PASS | 间距为 0 时两基准重合：确认停用、状态提示、无标尺标签 | {"confirmDisabled":true,"zeroStatus":"两基准重合","labels":0,"separated":"0"} |
| ✅ PASS | 重合态点击确认不产生记录 | {"beforeCount":0,"afterCount":0} |
| ✅ PASS | 重合态移除尺线但布面仍在 | {"lineGone":true,"clothStill":true} |
| ✅ PASS | 切换 unit=cm 后 220ms 内完整标尺上屏 | {"pageMs":10,"nodeMs":24,"key":"near:front:cm:100"} |
| ✅ PASS | near/front/cm 读数与标签布局正确 | {"status":"2.60 cm","mm":26,"validation":{"forcedOk":true,"positionsOk":true,"inBounds":true,"noCover":true,"firstBad":null,"directionOk":true,"forcedCount":3,"kept":13}} |
| ✅ PASS | 正面读数方向 | {"face":"front"} |
| ✅ PASS | 切换 face=back 后 220ms 内完整标尺上屏 | {"pageMs":12,"nodeMs":24,"key":"near:back:cm:100"} |
| ✅ PASS | near/back/cm 读数与标签布局正确 | {"status":"2.60 cm","mm":26,"validation":{"forcedOk":true,"positionsOk":true,"inBounds":true,"noCover":true,"firstBad":null,"directionOk":true,"forcedCount":3,"kept":13}} |
| ✅ PASS | 反面镜像读数方向（源尺增大→px 减小） | {"face":"back"} |
| ✅ PASS | 切换 position=far 后 220ms 内完整标尺上屏 | {"pageMs":11,"nodeMs":31,"key":"far:back:cm:100"} |
| ✅ PASS | far/back/cm 读数与标签布局正确 | {"status":"3.30 cm","mm":32.97058823529412,"validation":{"forcedOk":true,"positionsOk":true,"inBounds":true,"noCover":true,"firstBad":null,"directionOk":true,"forcedCount":3,"kept":13}} |
| ✅ PASS | 反面镜像读数方向（源尺增大→px 减小） | {"face":"back"} |
| ✅ PASS | 切换 unit=mm 后 220ms 内完整标尺上屏 | {"pageMs":8,"nodeMs":27,"key":"far:back:mm:100"} |
| ✅ PASS | far/back/mm 读数与标签布局正确 | {"status":"33.0 mm","mm":32.97058823529412,"validation":{"forcedOk":true,"positionsOk":true,"inBounds":true,"noCover":true,"firstBad":null,"directionOk":true,"forcedCount":3,"kept":13}} |
| ✅ PASS | 反面镜像读数方向（源尺增大→px 减小） | {"face":"back"} |
| ✅ PASS | 切换 face=front 后 220ms 内完整标尺上屏 | {"pageMs":9,"nodeMs":26,"key":"far:front:mm:100"} |
| ✅ PASS | far/front/mm 读数与标签布局正确 | {"status":"33.0 mm","mm":32.97058823529412,"validation":{"forcedOk":true,"positionsOk":true,"inBounds":true,"noCover":true,"firstBad":null,"directionOk":true,"forcedCount":3,"kept":13}} |
| ✅ PASS | 正面读数方向 | {"face":"front"} |
| ✅ PASS | 切换 position=near 后 220ms 内完整标尺上屏 | {"pageMs":8,"nodeMs":30,"key":"near:front:mm:100"} |
| ✅ PASS | near/front/mm 读数与标签布局正确 | {"status":"26.0 mm","mm":26,"validation":{"forcedOk":true,"positionsOk":true,"inBounds":true,"noCover":true,"firstBad":null,"directionOk":true,"forcedCount":3,"kept":13}} |
| ✅ PASS | 正面读数方向 | {"face":"front"} |
| ✅ PASS | 同一物理点换单位只变显示（毫米值不变，文本换成 cm） | {"cmStatus":"2.60 cm","readingMm":"26.000000"} |
| ✅ PASS | 换面后零点与读数方向按反面规则镜像（180/540 互换，读数 280） | {"startPx":540,"endPx":180,"readingPx":280} |
| ✅ PASS | 远点毫米读数 = 33.0 mm | {"farStatusMm":"33.0 mm","farMm":32.97058823529412} |
| ✅ PASS | 远点厘米读数 = 3.30 cm 且毫米值仍为 32.970588… | {"farStatusCm":"3.30 cm","readingMm":"32.970588"} |
| ✅ PASS | 两次确认写入指标单例（远点 + 近点） | {"count":2} |
| ✅ PASS | localStorage weave-gauge 记录字段与校准值正确 | {"stored":[{"position":"far","face":"front","back":false,"physical":9385,"mm":32.97058823529412,"unit":"mm","adjust":100,"at":1797009227605},{"position":"near","face":"front","back":false,"physical":1680,"mm":26,"unit":"mm","adjust":100,"at":1797009227740}]} |
| ✅ PASS | 确认记录列表渲染 2 条 | {"receiptItems":2} |
| ✅ PASS | 刷新后确认记录从 localStorage 恢复 | {"stored":2,"items":2,"receipt":"[{\"position\":\"far\",\"face\":\"front\",\"back\":false,\"physical\":9385,\"mm\":32.97058823529412,\"unit\":\"mm\",\"adjust\":100,\"at\":1797009227605},{\"position\":\"near\",\"face\":\"front\",\"back\":false,\"physical\":1680,\"mm\":26,\"unit\":\"mm\",\"adjust\":100,\"at\":1797009227740}]"} |
| ✅ PASS | 全程无未捕获页面错误或 console.error | [] |

**总体结论：ALL CHECKS PASSED**（45/45）
