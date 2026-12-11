# 织造工坊试织校样台（React + TypeScript + Vite 修订版）

织工在平板上核对试织布样中需要补织的格位：按**批次（A / B，同款号的两次试织）**与**样号（每批 12 张）**开样，**翻面**核对正/反两面（同一片布，从右边翻过时左右换位、表面纱色切换），**点选实际补织格**并**签认**。签认位置带批次、样号、布面与物理坐标，关页重开后可恢复到当时那片布的布面位置。

本仓库同时交付题目要求的**织尺校准台**（多页入口 `calibrate/`）：布样下机缩水后，按近、远位置各两处基准点与随尺基准距离，结合可调的实测间距，把出样图瑕疵换算为校准后的毫米读数报给复检台；支持厘米/毫米切换、正反面零点与读数方向切换、确认记录持久化。

本仓库是对题目附件中初版校样台的修订交付：源码可维护、`npm ci && npm run build` 可复现构建、`dist/` 为可直接静态托管的发布版，并附带一键 Docker / Compose 配置与按题目条件执行的自动验收脚本及报告（校样台两轮验收 + 织尺校准台专项验收）。

## 功能与修订要点

| 初版问题 | 本版修订 |
| --- | --- |
| 首开拉取 `A-whole.bin`（3.5 MiB / 3,686,400 B，12 张 concatenate），限速下等待很久 | 只按 `批次-样号` 拉单张 `{A\|B}-{n}.bin`，每张恰好 640×480 = **307,200 B = 300 KiB**，满足第一轮织样资料 ≤ 340 KiB |
| 每格一次 `fillRect` + 切换 `fillStyle`，307,200 次状态调用，4× CPU 降速下翻面慢 | 预计算 256 项 Uint32 颜色查找表，整帧写入 `ImageData` 后单次 `putImageData`；每次翻面仍完整重处理 307,200 格，实测绘制 ≤ 9 ms（4× 降速） |
| 快速换批次时旧请求晚返回会覆盖新画面（“还显示上一片布”），旧画布继续按新状态收点 | 加载代次令牌 + `AbortController` + 提交前校验；切换瞬间令当前帧身份失效；点击只接受 `data-paint` 与当前选择一致的已绘帧；加载遮罩拦截在途点击 |
| 反面点击未做左右还原，物理坐标错误 | 严格按题目规则换算：反面屏幕列 `sx` ↔ 记录经纱 `warp = 639 - sx`；纬纱行不变。标记也按同一映射定位 |
| 签认只存列表、重开回到默认正面 | `localStorage` 持久化签认记录（沿用原键 `weave-marks` 并增量扩展 `face/id/signedAt`，兼容旧数据）与最近会话 `weave-proof:session:v1`（批次/样号/布面/待选点）；刷新与关页重开均恢复 |
| 画面未完整显示也可签认 | 签认按钮仅在“整帧 `putImageData` 完成且画面键等于当前选择且已选格”时可用；处理函数内还有身份二次校验 |
| 无验收度量 | 内置 `window.__WEAVE_PROOF__` 指标单例与页面“校样性能记录”面板；`scripts/acceptance.mjs` 产出 JSON/Markdown 报告与截图 |

界面保留了初版的自动化契约元素 id：`#batch`、`#sample`、`#flip`、`#weave`（canvas，`data-paint="{批次}:{样号}:{正|反}"`）、`#label`、`#cursor`、`#sign`、`#message`、`#history`。

## 数据与坐标规则

- 每个 `public/weave/{A,B}-{1..12}.bin` 是一张 640×480 织样的逐格记录，每格 1 字节：**低四位为正面色号、高四位为反面色号**，16 色板与附件一致。
- 记录坐标从左上角 `(0,0)` 起：`warp` 为正面从左到右的经纱编号 0..639，`weft` 为纬纱行 0..479。
- 正面视图：屏幕坐标 = 记录坐标。从右边翻布后，正面第 0 根经纱移到视图最右侧：反面屏幕 `x = 639 - warp`，颜色取高四位。两面使用同一份物理格记录。
- 附件中的 `*-whole.bin`（12 张拼接）与 `*-group*.bin`（无映射清单的 200 字节行块重组文件）本应用不使用，故未随发布版携带。

## 织尺校准台（`calibrate/`）

布样取下织机后会缩水，且同一把织尺在正、反两面要从不同边读数。校准台把出样图瑕疵换算成校准后的毫米数，供复检台复核。打开 **http://127.0.0.1:8765/calibrate/**（首页右上角“织尺校准 →”同样可进入；多页入口 `calibrate/index.html`）。

### 校准模型与读数规则

- 源尺一格 = **100 微米**；近、远两个位置各有**两处基准点**（`start`/`end`）与一个读数点（瑕疵位 `mark`），两基准**随尺的基准距离**已知（近点 36 mm、远点 57 mm），数值与题目附件初版完全一致。
- 实测间距以滑杆百分比 `adjust` 调节（常规区间 78–122%，100% = 与随尺基准一致；可下调到 0 模拟两基准无法分开）。读数按当前面与实测间距线性换算：

  ```
  mm(source) = (source - start) / (end - start) × span × adjust / 100
  ```

- **换单位只变显示**：内部始终保存校准毫米值，切到厘米仅把显示改为 `mm/10` 两位小数；切回毫米原值不变。
- **换面规则**：以两基准中心为零点，正面源尺坐标向右增大（`px = 360 + rel`），反面从右边翻过、零点与读数方向镜像（`px = 360 − rel`），两面使用同一份源尺记录。
- **两基准无法分开时停用确认**：`adjust = 0` 时确认按钮 `#confirm` 置灰、状态显示“两基准重合”、不绘制主线与刻度（布面仍在），任何点击都不会写入确认记录。
- 确认记录写入 localStorage `weave-gauge`（沿用初版键与字段 `position/back/physical/mm/unit/adjust`，增量加入 `face/at`，兼容旧记录），刷新或关页重开后记录仍在。

### 标签防遮挡与渲染性能（对照初版的修订）

| 初版问题 | 本版修订 |
| --- | --- |
| 每帧约 1991 个候选标签各做一次隐藏 DOM `getBoundingClientRect()` 同步排版，4× 降速下调节卡顿 | 文本尺寸改为纯函数估算（等宽字体按字符推进上取整，只偏保守），零强制排版；每帧重新测量全部 1991 个候选标签，不做跨帧复用 |
| 布面竖纹每列一次 `fillRect`（720 次状态调用） | 竖纹一次写入 `ImageData`（行间 `copyWithin` 整块复制）后单次 `putImageData`；主线用整数像素 `fillRect`，无抗锯齿 |
| 密集刻度标签互相盖住；基准/读数标签与刻度挤在同一行 | 普通刻度碰撞去重，**两处基准点与读数点为强制标签一律保留**并固定排在主线下方独立行；验收逐对核对刻度标签不互相盖住 |
| 指标 `kept` 是死变量，无更新间隔度量 | `window.__GAUGE_CALIBRATION__` 指标单例记录每帧重新测量标签数、保留标签尺寸数、帧间隔与确认记录，页面内“校准性能记录”面板同步展示 |

画布 `#cloth` 的 `dataset.frameKey`（`位置:面:单位:间距`）只在整帧布局+绘制完成后写入，自动化以其翻转作为“完整正确标尺已上屏”的判据；DOM id 与初版契约一致：`#near`、`#far`、`#unit`、`#reverse`、`#scale`、`#confirm`、`#cloth`、`#status`、`#receipt`。

## 环境要求

- Node.js 22（题目容器预装 `/opt/node-22/bin/node`，npm 10）；或任意带 Docker / Docker Compose 的环境。
- 纯静态前端，**无后端、无数据库、无登录**；浏览器需支持 Canvas 2D 与 ES2022（验收使用 Chromium 1255 / Chrome for Testing 159 内核的 headless shell）。

## 本地启动（开发）

```bash
# 已配置 npmmirror  registry（题目容器内默认即是）；如在别处可先：
# npm config set registry https://registry.npmmirror.com
npm ci
npm run dev
# 打开 http://127.0.0.1:5173
```

## 可复现构建与静态托管发布版

```bash
npm ci
npm run build        # tsc --noEmit 类型检查 + vite build，产物在 dist/
```

`vite.config.ts` 使用 `base: './'`，`dist/` 可托管在根路径或任意子目录。三种本地托管方式任选：

```bash
# 方式一：仓库自带零依赖静态服务器（127.0.0.1:8765）
npm run serve:dist

# 方式二：Python 内置静态服务器
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist

# 方式三：Vite 预览
npm run preview      # http://127.0.0.1:4173
```

打开 **http://127.0.0.1:8765/** 即可使用校样台，打开 **http://127.0.0.1:8765/calibrate/** 使用织尺校准台。发布版 `dist/` 已随仓库提供且与当前源码构建哈希一致。

## Docker 一键启动

```bash
docker compose up --build        # 构建并前台启动；或加 -d 后台
# 访问 http://127.0.0.1:8765
docker compose down              # 停止并移除容器
```

- `Dockerfile` 为多阶段构建：`node:22-alpine` 中 `npm ci && npm run build`，运行阶段仅 `nginx:1.27-alpine` 托管 `dist/`（配置见 `docker/nginx.conf`，含哈希资源长缓存、`/weave/` 二进制不压缩、`/index.html` 与 `/calibrate/` 入口 HTML 不缓存）。
- Compose 默认把端口绑定到 `127.0.0.1:8765`；如需平板等局域网设备访问，把 `docker-compose.yml` 端口改为 `"8765:80"`。
- 构建默认使用 npmmirror，可用 `docker compose build --build-arg NPM_REGISTRY=https://registry.npmjs.org` 覆盖。
- 本仓库交付环境未提供 Docker 守护进程，因此镜像未在本容器内实际构建；容器内执行的构建步骤（`npm ci` 与 `npm run build`）已在本机用相同 Node 版本验证通过。

## 测试账号

本项目为**纯静态前端，不设登录与测试账号**，打开页面即为校样台。内置全部合成试织数据：批次 `A`、`B`，样号 `1..12`；默认进入 **A 批 · 1 号 · 正面**。签认数据保存在浏览器本地，可在浏览器开发者工具中清除 `weave-marks` 与 `weave-proof:session:v1` 后回到初始状态；织尺校准台的确认记录键为 `weave-gauge`（清除后校准记录归零，页面本身无需登录）。

## 本题验证方式（两轮验收）

仓库自带 Playwright 验收脚本，按题目规定的条件自动执行两轮：800×680 视口、空缓存（每轮全新 BrowserContext + `Network.clearBrowserCache`）、CPU 4 倍降速、下载 4 MiB/s、往返延迟 100 ms。

```bash
npm ci                      # 已包含 playwright@1.65.1（浏览器使用本机已缓存的 Chromium 1255）
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci   # 若浏览器已预装缓存，可跳过浏览器下载
npm run acceptance
# 产物：
#   reports/acceptance.json   完整结构化结果（时序/字节/像素/指标/全部检查明细）
#   reports/acceptance.md     可读报告
#   reports/round1-*.png、reports/round2-*.png、reports/round2-race-b1.png 截图
```

脚本自动发现 `/home/node/.cache/ms-playwright/chromium_headless_shell-1255/...` 的 headless shell，也可用环境变量 `WEAVE_CHROME_EXE=/path/to/chrome` 指定浏览器；可用 `PORT=xxxx npm run acceptance` 改端口。硬指标失败时脚本以非零码退出。

也可以按以下人工步骤核对：

1. **第一轮**：打开页面（默认 A-1 正面），确认 2 秒内画面可点；DevTools Network 中织样资料只有 `weave/A-1.bin`（300 KiB，≤ 340 KiB）；点一个格位，`#cursor` 显示记录坐标；不翻面、不签认，关闭页面。
2. **第二轮**：重新打开（冷）A-1，连续点 12 次“翻面”（六次正反往返），每次画面即时切换且坐标规则正确；在反面点选并确认坐标已按左右镜像还原；点“签认补织”；刷新/重开页面确认恢复 A 批 1 号、正面与签认位置；切到 B 批 1 号确认画面为 B 的纹样且旧 A 图不收点；快速来回切批次确认最终稳定在所选批次。

### 最近一次实际执行结果（2026-12-11，本容器内 headless Chromium 1255 + 上述限速，经 `npm run acceptance` 复跑）

结果 **42/42 项检查全部通过（退出码 0）**，完整明细以仓库内 `reports/acceptance.md` / `reports/acceptance.json` 为准（每次运行都会重新生成）。该次关键实测：

- 第一轮 A-1 正面：首次正确画面可点 **867 ms**（Node 墙钟含导航；页面时钟 451 ms，限值 2000 ms）；织样资料 **307,200 B = 300.00 KiB**（限值 340 KiB），仅请求 `A-1.bin`；与 bin 复算逐像素比对 **0 不一致**；正面点 (123,234) 坐标映射正确。
- 第二轮 A-1 冷开首帧 **637 ms**；12 次翻面端到端观测 **60–174 ms**（最大 174 ms，限值 400 ms），页面内整帧绘制 **1.1–6.9 ms**（4× CPU 降速下），每次重处理 **307,200 格**，12 次校验和全部与独立复算一致；反面点击屏幕列 539/行 200 正确还原物理坐标 `warp=100, weft=200`。
- 签认 `A/1/front (320,240)` 写入 `weave-marks`；刷新后与关页新开页面后均恢复 A-1 正面、`(320,240)` 光标与历史条目。
- 切 B-1 在 2000 ms 内可点且逐像素 0 不一致，点 (400,120) 归属 B；快速 A→B 连切最终稳定 B-1。
- 冷缓存竞态：切 B 后 **139 ms**（B 请求受 100 ms RTT + 4 MiB/s 限速在途）立即点击画布中心，点击被加载遮罩/帧身份闸拦截，光标保持“请点补织格”、无新增签认；B 帧 **308 ms** 内正确呈现，之后点击映射正确。
- 全程无未捕获页面错误或 `console.error`。

> 同条件此前一次复跑：首轮可点 842 ms、翻面最大 334 ms、冷开 944 ms；时序随机器负载波动，但所有硬性阈值均有充足余量。

题目要求记录的三项容量/处理量（同时由页面 `window.__WEAVE_PROOF__` 与报告给出）：

| 指标 | 数值 |
| --- | --- |
| 首次可点前准备的纹样格数 | **307,200**（640×480 整帧一次准备） |
| 翻面时重新处理的格数 | **307,200 格/次**（本轮 12 次翻面合计 3,686,400 格） |
| 浏览器同时保留的已绘像素数 | **307,200**（仅 `#weave` 一块 640×480 图案画布；格位标记为 DOM 覆盖层，不另占画布像素） |

> 时序数字随机器负载与浏览器版本会有波动；以 `reports/acceptance.md` / `reports/acceptance.json` 中最近一次运行为准，脚本可随时重跑复现。

## 织尺校准台验证方式（专项验收）

专项脚本按题目条件执行：800×680 视口、CPU 4 倍降速（校准页为纯本地静态资源，无网络请求，不做网络限速）。流程严格对应题目——**冷开先核对近点 → 连续调节实测间距 40 次 → 两种单位往返近远点并换面 → 两基准重合停用确认 → 确认记录与刷新恢复**。

```bash
npm run acceptance:gauge
# 产物：
#   reports/gauge-acceptance.json   结构化结果（每帧测量/保留数、帧间隔、切换耗时、全部检查明细）
#   reports/gauge-acceptance.md     可读报告
#   reports/gauge-*.png             近点正面/反面、远点厘米、重合态、确认记录截图
```

也可人工核对：打开 `calibrate/`，确认近点正面读数为 **26.0 mm**、两基准菱形分别落在 x=180/540、读数圆环在 x=280；拖动“实测间距”滑杆读数随百分比线性变化；点“切换毫米和厘米”后同一读数点变为 **2.60 cm** 且内部毫米值不变；点“移动至背面”后刻度左右镜像（基准变为 x=540/180、读数 x=280，读数方向相反）；切到远点读数为 **33.0 mm / 3.30 cm**；把滑杆调至 0 时“记录实测位置”置灰、提示“两基准重合”；恢复到 100% 后点确认，刷新页面记录仍在。

### 最近一次实际执行结果（2026-12-11，本容器内 headless Chromium 1255、4× CPU 降速，经 `npm run acceptance:gauge` 复跑）

结果 **45/45 项检查全部通过（退出码 0）**，明细以 `reports/gauge-acceptance.md` / `gauge-acceptance.json` 为准。关键实测：

- **冷开核对近点**：近点正面毫米标尺完整上屏，读数 **26.0 mm**（独立复算校准公式一致）；两基准投影像素距离 **360 px**；主线 y=63 抽样像素全部为尺线色、贴合布面；三处强制标签（两基准 + 读数）位置/文本全部正确，普通刻度逐对核对无互相盖住。
- **连续调节 40 次**：每次调节都在 220 ms 内完成对应帧（页面时钟最大 **27 ms**，含 Playwright 协议往返的 Node 墙钟最大 53 ms）；连续画面更新间隔 **P95 = 53.6 ms（限值 140 ms）**，序列最大间隔 58.0 ms。
- **标签数量（题目要求记录）**：首开与每帧调节**重新测量的标签数恒为 1,991**（全部候选重新计算，无跨帧复用）；浏览器**保留的标签尺寸数**首开 13、40 次调节中 13–14（碰撞去重后实际保留）。
- **两基准重合**：间距调 0 后 `#confirm` 停用、状态“两基准重合”、标尺标签数 0、尺线移除而布面保留，点击确认不产生任何记录。
- **单位/近远/换面往返**：6 次切换（毫米↔厘米、正↔反、近↔远）页面时钟上屏 **8–12 ms（限值 220 ms）**，每次切换后完整标尺均正确；换单位毫米值不变只换显示；反面零点与读数方向镜像（近点基准 540/180、读数 280）；远点 33.0 mm ↔ 3.30 cm 换算一致。
- **确认记录**：远点、近点各确认一次，`localStorage.weave-gauge` 字段（position/face/back/physical/mm/unit/adjust/at）与校准值一致；刷新后记录完整恢复；全程无未捕获页面错误或 `console.error`。
- 参考值：整段会话（含节间截图/核对停顿）最大帧间隔为操作停顿所致，不属于“连续调节”口径，报告中单独标注、不与 140 ms 限值比较；连续工作时单帧布局+绘制最大耗时 **37.2 ms**。

> 同条件此前复跑的连续调节 P95 分别为 67.0 ms、50.9 ms；时序随机器负载波动，硬性阈值均有充足余量。

## 目录结构

```
.
├── Dockerfile                  # 多阶段构建 + nginx 托管
├── docker-compose.yml          # 一键启动（127.0.0.1:8765）
├── docker/nginx.conf           # 静态托管/缓存/压缩配置
├── index.html                  # 校样台多页入口
├── calibrate/index.html        # 织尺校准台多页入口（发布为 /calibrate/）
├── package.json                # React 19 / Vite 6 / TS / Playwright(验收)
├── package-lock.json           # 可复现依赖锁定
├── tsconfig.json
├── vite.config.ts              # base: './'，多页构建（main + calibrate）
├── public/weave/               # 24 张单样 bin：A-1..12、B-1..12（各 300 KiB）
├── src/
│   ├── main.tsx
│   ├── App.tsx                 # 状态机：加载代次/帧身份/签认/会话恢复
│   ├── styles.css
│   ├── components/             # Toolbar / WeaveStage / HistoryList / PerfPanel
│   ├── weave/                  # types / palette(LUT) / geometry(镜像换算)
│   │                           # data(单样加载+缓存) / render(ImageData 快绘)
│   │                           # storage(localStorage) / metrics(验收指标)
│   └── calibrate/              # 织尺校准台：
│                               #   model(校准公式/标签布局纯函数)
│                               #   render(ImageData 布面 + 主线/刻度快绘)
│                               #   metrics(__GAUGE_CALIBRATION__ 指标单例)
│                               #   storage(weave-gauge 持久化)
│                               #   CalibrateApp / GaugePerfPanel / calibrate.css
├── scripts/
│   ├── serve-dist.mjs          # 零依赖静态服务器（npm run serve:dist）
│   ├── acceptance.mjs          # 校样台两轮 Playwright 验收（npm run acceptance）
│   └── acceptance-gauge.mjs    # 织尺校准台专项验收（npm run acceptance:gauge）
└── reports/                    # 两套验收报告 JSON/MD 与截图（实际执行产物）
```

## 浏览器内调试入口

页面加载后可在控制台使用：

```js
window.__WEAVE_PROOF__.getState()        // 当前批次/样号/布面/画面键/可点状态/计数
window.__WEAVE_PROOF__.flips             // 每次翻面的格数与绘制耗时
window.__WEAVE_PROOF__.paints           // 每帧绘制记录（initial/switch/flip）
window.__WEAVE_PROOF__.loads             // 加载请求与 commit/stale/abort 结果
window.__WEAVE_PROOF__.signs            // 签认记录
```

自动化脚本以 `#weave` 的 `dataset.paint` 作为“正确画面已完整上屏”的判据；该属性只在整帧 `putImageData` 之后写入。

织尺校准台（`calibrate/`）的调试入口：

```js
window.__GAUGE_CALIBRATION__.getState()      // 位置/面/单位/间距/读数/测量与保留标签数/帧间隔 P95
window.__GAUGE_CALIBRATION__.getState().frames        // 每帧：原因、measured、kept、build/draw/total、intervalMs
window.__GAUGE_CALIBRATION__.getState().confirmations // 确认记录（与 localStorage weave-gauge 一致）
window.__GAUGE_CALIBRATION__.getState().p95IntervalMs // 帧间隔 P95（ms）
```

校准自动化以 `#cloth` 的 `dataset.frameKey` 作为“完整正确标尺已上屏”的判据；该属性只在整帧布局与绘制完成后写入。开发模式下校准台地址为 http://127.0.0.1:5173/calibrate/ 。
