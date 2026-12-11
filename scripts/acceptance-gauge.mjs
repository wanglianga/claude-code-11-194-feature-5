#!/usr/bin/env node
/**
 * 织尺校准台验收脚本（题目指定条件）：
 *   - 800×680 视口、CPU 4 倍降速（Emulation.setCPUThrottlingRate=4）
 *   - 校准页为纯本地静态资源，无织样 bin 请求，不做网络限速。
 *
 * 流程严格对应题目：
 *   1. 冷开先核对近点（基准位置、读数、尺线、首开标签测量/保留数）；
 *   2. 连续调节实测间距 40 次，记录每帧重新测量标签数与保留标签尺寸数，
 *      统计连续画面更新间隔的第 95 百分位（限值 140 ms）；
 *   3. 两基准重合（间距调 0）时确认按钮停用、无标尺标签；
 *   4. 用毫米/厘米两种单位往返近远点并换面，每次切换 220 ms 内看到完整正确标尺，
 *      核对换单位只变显示、换面零点与读数方向镜像；
 *   5. 核对确认记录（localStorage weave-gauge）与刷新恢复。
 *
 * 产物：reports/gauge-acceptance.json、reports/gauge-acceptance.md、reports/gauge-*.png
 * 硬指标失败时进程以非零码退出。
 */
import { chromium } from 'playwright';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStaticServer } from './serve-dist.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const DIST_DIR = join(ROOT, 'dist');
const REPORT_DIR = join(ROOT, 'reports');
mkdirSync(REPORT_DIR, { recursive: true });

const W = 720;
const H = 350;
const CPU_RATE = 4;
const P95_INTERVAL_LIMIT_MS = 140;
const SWITCH_LIMIT_MS = 220;
const ADJUST_BURST = 40;

// 与 src/calibrate/model.ts 同源数据的独立副本（验收复算，不引用应用源码）。
const POINTS = {
  near: { start: 1420, end: 1780, mark: 1680, span: 36 },
  far: { start: 9090, end: 9600, mark: 9385, span: 57 },
};

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

function resolveBrowserExe() {
  const candidates = [
    process.env.WEAVE_CHROME_EXE,
    '/home/node/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell',
    '/home/node/.cache/ms-playwright/chromium_headless_shell-1148/chrome-headless-shell-linux/chrome-headless-shell',
    '/home/node/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? undefined;
}

// ---------- 独立复算 ----------

function expectedMm(position, adjust) {
  const p = POINTS[position];
  return ((p.mark - p.start) / (p.end - p.start)) * p.span * (adjust / 100);
}

function expectedPx(position, source, face) {
  const p = POINTS[position];
  const origin = (p.start + p.end) / 2;
  const rel = source - origin;
  return W / 2 + (face === 'back' ? -rel : rel);
}

function expectedText(mm, unit) {
  return unit === 'cm' ? `${(mm / 10).toFixed(2)} cm` : `${mm.toFixed(1)} mm`;
}

function frameKeyOf(position, face, unit, adjust) {
  return `${position}:${face}:${unit}:${adjust}`;
}

function percentile95(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

async function waitForFrameKey(page, key, timeoutMs = 2000) {
  const started = now();
  let last = '';
  while (now() - started < timeoutMs) {
    last = await page.$eval('#cloth', (el) => el.dataset.frameKey || '').catch(() => '');
    if (last === key) return { ok: true, elapsedMs: Math.round(now() - started) };
    await sleep(2);
  }
  return { ok: false, elapsedMs: Math.round(now() - started), last };
}

async function readCanvasData(page) {
  return page.$eval('#cloth', (el) => ({ ...el.dataset }));
}

async function readMetrics(page) {
  return page.evaluate(() => window.__GAUGE_CALIBRATION__.getState());
}

async function setScale(page, value) {
  // range 输入：必须经原生 value setter 再派发 InputEvent，
  // 直接赋值会被 React 的 value tracker 忽略，onChange 不触发。
  // 返回派发前的页面时钟，作为“切换后 220ms”计时起点（不含 Playwright 协议开销）。
  return page.evaluate((v) => {
    const el = document.getElementById('scale');
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set;
    const t0 = performance.now();
    setter.call(el, String(v));
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: String(v) }));
    return t0;
  }, value);
}

/** 页面时钟口径的切换测量：动作派发 t0 -> 对应帧布局 effect 完成时刻 frame.at。 */
async function measureSwitch(page, expectedKey, action) {
  const nodeStarted = now();
  const t0 = await action();
  const waited = await waitForFrameKey(page, expectedKey, SWITCH_LIMIT_MS + 800);
  const nodeElapsed = Math.round(now() - nodeStarted);
  const frame = await page.evaluate(() => window.__GAUGE_CALIBRATION__.getState().frames.at(-1));
  const pageElapsed = Math.round((frame?.at ?? t0) - t0);
  return { ok: waited.ok, pageElapsed, nodeElapsed, frameSeq: frame?.seq ?? null };
}

async function clickAt(page, id) {
  return page.evaluate((elementId) => {
    const t0 = performance.now();
    document.getElementById(elementId.replace(/^#/, '')).click();
    return t0;
  }, id);
}

async function sampleCanvas(page) {
  // 取主线 y=63 与布面 y=200 的像素，独立核对尺线贴合布面。
  return page.evaluate(() => {
    const canvas = document.getElementById('cloth');
    const ctx = canvas.getContext('2d');
    const line = [];
    const cloth = [];
    for (const x of [8, 120, 360, 600, 712]) {
      line.push({ x, rgba: Array.from(ctx.getImageData(x, 63, 1, 1).data) });
      cloth.push({ x, rgba: Array.from(ctx.getImageData(x, 200, 1, 1).data) });
    }
    return { line, cloth };
  });
}

// ---------- 检查收集 ----------

const checks = [];
const pageErrors = [];
function check(name, pass, detail = '') {
  checks.push({ name, pass: Boolean(pass), detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  return Boolean(pass);
}

function validateLabels(labels, position, face, unit, adjust) {
  const p = POINTS[position];
  const forced = labels.filter((l) => l.force);
  const forcedRoles = forced.map((l) => l.role).sort();
  const forcedOk =
    forced.length === 3 &&
    forcedRoles.join(',') === ['datum-end', 'datum-start', 'reading'].sort().join(',');
  const expect = (source, role) => {
    const label = forced.find((l) => l.role === role);
    if (!label) return false;
    const mm = expectedMm(position, adjust);
    const roleMm =
      role === 'reading'
        ? mm
        : ((source - p.start) / (p.end - p.start)) * p.span * (adjust / 100);
    return (
      Math.abs(label.px - expectedPx(position, source, face)) < 0.01 &&
      label.text === expectedText(roleMm, unit) &&
      label.source === source
    );
  };
  const positionsOk =
    expect(p.start, 'datum-start') && expect(p.end, 'datum-end') && expect(p.mark, 'reading');

  // 全部标签在画布内；普通刻度两两不互相盖住（强制标签在密集处优先保留）。
  const inBounds = labels.every((l) => l.px - l.width / 2 >= 2 && l.px + l.width / 2 <= W - 2);
  const ticks = labels.filter((l) => !l.force).sort((a, b) => a.px - b.px);
  let noCover = true;
  let firstBad = null;
  for (let i = 1; i < ticks.length; i += 1) {
    const gap = ticks[i].px - ticks[i - 1].px;
    const need = (ticks[i].width + ticks[i - 1].width) / 2 + 6;
    if (gap < need) {
      noCover = false;
      firstBad = { a: ticks[i - 1].text, b: ticks[i].text, gap, need };
      break;
    }
  }
  // 读数方向：正面源尺坐标增大 -> px 增大；反面反之。
  const sortedBySource = [...labels].sort((a, b) => a.source - b.source);
  const directionOk =
    sortedBySource.length >= 2 &&
    sortedBySource.slice(1).every((l, i) =>
      face === 'front' ? l.px > sortedBySource[i].px : l.px < sortedBySource[i].px,
    );
  return { forcedOk, positionsOk, inBounds, noCover, firstBad, directionOk, forcedCount: forced.length, kept: labels.length };
}

// ---------- 主流程 ----------

if (!existsSync(join(DIST_DIR, 'calibrate', 'index.html'))) {
  console.error('未找到 dist/calibrate/index.html，请先运行 npm run build。');
  process.exit(2);
}

const exe = resolveBrowserExe();
const server = await startStaticServer({
  port: Number(process.env.PORT ?? 8765),
  host: '127.0.0.1',
  root: DIST_DIR,
  quiet: false,
});
console.log(`静态服务器已启动：${server.url}calibrate/（浏览器：${exe ?? 'Playwright 默认'}）`);

let exitCode = 0;
const switchTimings = [];

try {
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    timeout: 30000,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({ viewport: { width: 800, height: 680 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(`pageerror: ${error.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') pageErrors.push(`console.error: ${msg.text()}`);
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.clearBrowserCache').catch(() => {});
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_RATE });

  // ---------- 1. 冷开核对近点 ----------
  console.log('\n=== 1. 冷开核对近点 ===');
  const openStarted = now();
  await page.goto(`${server.url}calibrate/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  const cold = await waitForFrameKey(page, frameKeyOf('near', 'front', 'mm', 100), 5000);
  const coldOpenMs = Math.round(now() - openStarted);
  const coldData = await readCanvasData(page);
  check('冷开后近点正面毫米标尺完整上屏', cold.ok && coldData.ready === '1' && coldData.separated === '1', { coldOpenMs, coldData });

  const metrics0 = await readMetrics(page);
  const nearMm = expectedMm('near', 100);
  const statusText = await page.$eval('#status', (el) => el.textContent || '');
  check('近点读数 = 26.0 mm（独立复算校准公式）', statusText === expectedText(nearMm, 'mm') && Number(coldData.readingMm) === nearMm, { statusText, readingMm: coldData.readingMm, expected: nearMm });

  const coldLabels = metrics0.lastFrame.labels;
  const coldValidation = validateLabels(coldLabels, 'near', 'front', 'mm', 100);
  check('近点三处强制标签（两基准+读数）位置/文本正确', coldValidation.forcedOk && coldValidation.positionsOk, coldValidation);
  check('近点标签均在画布内且普通刻度不互相盖住', coldValidation.inBounds && coldValidation.noCover, { firstBad: coldValidation.firstBad, kept: coldValidation.kept });
  check('正面读数方向随源尺坐标向右增大', coldValidation.directionOk, { kept: coldValidation.kept });
  check('两基准投影像素距离 = 360 px', Number(coldData.datumPx) === 360, { datumPx: coldData.datumPx });

  const pixels = await sampleCanvas(page);
  const lineRgb = [55, 75, 107]; // #374b6b
  const bgRgb = [226, 213, 193]; // #e2d5c1
  const lineOnCloth = pixels.line.every((s) => s.rgba.slice(0, 3).join(',') === lineRgb.join(','));
  const clothPainted = pixels.cloth.some((s) => s.rgba.slice(0, 3).join(',') !== bgRgb.join(','));
  check('主线像素贴合布面（y=63 全线为尺线色）', lineOnCloth, pixels.line);
  check('布面竖纹已绘制（非底衬色）', clothPainted, pixels.cloth);
  await page.screenshot({ path: join(REPORT_DIR, 'gauge-near-front.png') });

  const firstOpen = { measured: metrics0.firstOpen.measured, kept: metrics0.firstOpen.kept };
  check('首开重新测量标签数 = 1991（全候选，无跨帧复用）', firstOpen.measured === 1991, firstOpen);
  check('首开保留标签尺寸数 > 0 且 ≤ 候选数', firstOpen.kept > 0 && firstOpen.kept <= firstOpen.measured, firstOpen);

  // ---------- 2. 连续调节间距 40 次 ----------
  console.log('\n=== 2. 连续调节实测间距 40 次 ===');
  const burstValues = Array.from({ length: ADJUST_BURST }, (_, i) => 1 + ((i + 1) * 53) % 122); // 1..122 确定性散布
  const adjustElapsed = [];
  const adjustNodeElapsed = [];
  const keptSeries = [];
  const measuredSeries = [];
  let over220 = 0;
  for (let i = 0; i < burstValues.length; i += 1) {
    const value = burstValues[i];
    const measured = await measureSwitch(page, frameKeyOf('near', 'front', 'mm', value), () => setScale(page, value));
    adjustElapsed.push(measured.pageElapsed);
    adjustNodeElapsed.push(measured.nodeElapsed);
    if (!measured.ok || measured.pageElapsed > SWITCH_LIMIT_MS) over220 += 1;
    const m = await readMetrics(page);
    measuredSeries.push(m.measured);
    keptSeries.push(m.kept);
    if (!measured.ok) break;
  }
  const metricsBurst = await readMetrics(page);
  const burstFrames = metricsBurst.frames.filter((f) => f.reason === 'adjust').slice(-ADJUST_BURST);
  // 只统计 40 次调节序列内部相邻帧的间隔；首帧 interval 相对的是冷开帧，不计入。
  const burstIntervals = burstFrames
    .slice(1)
    .map((f, i) => f.at - burstFrames[i].at);
  const burstP95 = percentile95(burstIntervals);
  const burstMax = Math.max(...burstIntervals);
  check('40 次间距调节全部在 220ms 内完成对应帧', over220 === 0 && burstFrames.length === ADJUST_BURST, { over220, frames: burstFrames.length, maxElapsed: Math.max(...adjustElapsed) });
  check('连续画面更新间隔 P95 ≤ 140ms', burstP95 !== null && burstP95 <= P95_INTERVAL_LIMIT_MS, {
    p95Ms: burstP95,
    maxMs: burstMax,
    samples: burstIntervals.length,
    limitMs: P95_INTERVAL_LIMIT_MS,
  });
  check('反复调节时每帧重新测量标签数恒定 = 1991', measuredSeries.every((v) => v === 1991), { unique: [...new Set(measuredSeries)] });
  check('反复调节时保留标签尺寸数始终 > 0', keptSeries.every((v) => v > 0), { minKept: Math.min(...keptSeries), maxKept: Math.max(...keptSeries) });

  // 末帧读数随间距线性变化的独立复算。
  const lastAdjust = burstValues[burstValues.length - 1];
  const lastData = await readCanvasData(page);
  const lastExpectedMm = expectedMm('near', lastAdjust);
  check('调节后读数按实测间距线性换算', Number(lastData.adjust) === lastAdjust && Math.abs(Number(lastData.readingMm) - lastExpectedMm) < 1e-6, { lastAdjust, readingMm: lastData.readingMm, expected: lastExpectedMm });

  // ---------- 3. 两基准重合 ----------
  console.log('\n=== 3. 两基准重合停用确认 ===');
  await setScale(page, 0);
  await waitForFrameKey(page, frameKeyOf('near', 'front', 'mm', 0), 1000);
  const zeroData = await readCanvasData(page);
  const zeroStatus = await page.$eval('#status', (el) => el.textContent || '');
  const confirmDisabled = await page.$eval('#confirm', (el) => el.disabled);
  const zeroMetrics = await readMetrics(page);
  const beforeCount = zeroMetrics.confirmations.length;
  await page.click('#confirm').catch(() => {});
  await sleep(50);
  const afterCount = (await readMetrics(page)).confirmations.length;
  check('间距为 0 时两基准重合：确认停用、状态提示、无标尺标签', confirmDisabled && zeroStatus === '两基准重合' && zeroData.separated === '0' && zeroMetrics.lastFrame.labels.length === 0, { confirmDisabled, zeroStatus, labels: zeroMetrics.lastFrame.labels.length, separated: zeroData.separated });
  check('重合态点击确认不产生记录', beforeCount === afterCount, { beforeCount, afterCount });
  const zeroPixels = await sampleCanvas(page);
  const lineGone = zeroPixels.line.every((s) => s.rgba.slice(0, 3).join(',') !== lineRgb.join(','));
  const clothStill = zeroPixels.cloth.some((s) => s.rgba.slice(0, 3).join(',') !== bgRgb.join(','));
  check('重合态移除尺线但布面仍在', lineGone && clothStill, { lineGone, clothStill });
  await page.screenshot({ path: join(REPORT_DIR, 'gauge-coincident.png') });
  await setScale(page, 100);
  await waitForFrameKey(page, frameKeyOf('near', 'front', 'mm', 100), 1000);

  // ---------- 4. 两种单位往返近远点并换面 ----------
  console.log('\n=== 4. 单位/近远/正反面往返 ===');
  const tour = [
    { patch: { unit: 'cm' }, state: { position: 'near', face: 'front', unit: 'cm', adjust: 100 } },
    { patch: { face: 'back' }, state: { position: 'near', face: 'back', unit: 'cm', adjust: 100 } },
    { patch: { position: 'far' }, state: { position: 'far', face: 'back', unit: 'cm', adjust: 100 } },
    { patch: { unit: 'mm' }, state: { position: 'far', face: 'back', unit: 'mm', adjust: 100 } },
    { patch: { face: 'front' }, state: { position: 'far', face: 'front', unit: 'mm', adjust: 100 } },
    { patch: { position: 'near' }, state: { position: 'near', face: 'front', unit: 'mm', adjust: 100 } },
  ];

  for (const step of tour) {
    const id = Object.keys(step.patch)[0];
    const value = Object.values(step.patch)[0];
    const key = frameKeyOf(step.state.position, step.state.face, step.state.unit, step.state.adjust);
    const action =
      id === 'unit'
        ? () => clickAt(page, '#unit')
        : id === 'face'
          ? () => clickAt(page, '#reverse')
          : () => clickAt(page, value === 'far' ? '#far' : '#near');
    const measured = await measureSwitch(page, key, action);
    switchTimings.push({ step: id, value, elapsed: measured.pageElapsed, nodeElapsed: measured.nodeElapsed, ok: measured.ok });
    check(`切换 ${id}=${value} 后 ${SWITCH_LIMIT_MS}ms 内完整标尺上屏`, measured.ok && measured.pageElapsed <= SWITCH_LIMIT_MS, { pageMs: measured.pageElapsed, nodeMs: measured.nodeElapsed, key });

    const data = await readCanvasData(page);
    const m = await readMetrics(page);
    const mm = expectedMm(step.state.position, step.state.adjust);
    const status = await page.$eval('#status', (el) => el.textContent || '');
    const validation = validateLabels(m.lastFrame.labels, step.state.position, step.state.face, step.state.unit, step.state.adjust);
    check(
      `${step.state.position}/${step.state.face}/${step.state.unit} 读数与标签布局正确`,
      status === expectedText(mm, step.state.unit) &&
        Math.abs(Number(data.readingMm) - mm) < 1e-6 &&
        validation.forcedOk && validation.positionsOk && validation.inBounds && validation.noCover,
      { status, mm, validation: { ...validation, firstBad: validation.firstBad } },
    );
    check(`${step.state.face === 'back' ? '反面镜像读数方向（源尺增大→px 减小）' : '正面读数方向'}`, validation.directionOk, { face: step.state.face });
  }

  // 换单位只变显示：同一物理点毫米值不变。
  await page.click('#unit'); // near front mm -> cm
  await waitForFrameKey(page, frameKeyOf('near', 'front', 'cm', 100), SWITCH_LIMIT_MS);
  const cmData = await readCanvasData(page);
  const cmStatus = await page.$eval('#status', (el) => el.textContent || '');
  check('同一物理点换单位只变显示（毫米值不变，文本换成 cm）', cmStatus === expectedText(nearMm, 'cm') && Math.abs(Number(cmData.readingMm) - nearMm) < 1e-6, { cmStatus, readingMm: cmData.readingMm });
  await page.click('#unit'); // 回到 mm
  await waitForFrameKey(page, frameKeyOf('near', 'front', 'mm', 100), SWITCH_LIMIT_MS);

  // 反面零点/方向专项：近点反面两基准与读数投影镜像。
  await page.click('#reverse');
  await waitForFrameKey(page, frameKeyOf('near', 'back', 'mm', 100), SWITCH_LIMIT_MS);
  const backMetrics = await readMetrics(page);
  const backLabels = backMetrics.lastFrame.labels;
  const getRole = (role) => backLabels.find((l) => l.role === role);
  const backMirrorOk =
    Math.abs(getRole('datum-start').px - expectedPx('near', POINTS.near.start, 'back')) < 0.01 &&
    Math.abs(getRole('datum-end').px - expectedPx('near', POINTS.near.end, 'back')) < 0.01 &&
    Math.abs(getRole('reading').px - expectedPx('near', POINTS.near.mark, 'back')) < 0.01;
  check('换面后零点与读数方向按反面规则镜像（180/540 互换，读数 280）', backMirrorOk, {
    startPx: getRole('datum-start').px,
    endPx: getRole('datum-end').px,
    readingPx: getRole('reading').px,
  });
  await page.screenshot({ path: join(REPORT_DIR, 'gauge-near-back.png') });
  await page.click('#reverse');
  await waitForFrameKey(page, frameKeyOf('near', 'front', 'mm', 100), SWITCH_LIMIT_MS);

  // 远点两种单位各看一次（往返远点）。
  await page.click('#far');
  await waitForFrameKey(page, frameKeyOf('far', 'front', 'mm', 100), SWITCH_LIMIT_MS);
  const farMm = expectedMm('far', 100);
  const farStatusMm = await page.$eval('#status', (el) => el.textContent || '');
  check('远点毫米读数 = 33.0 mm', farStatusMm === expectedText(farMm, 'mm'), { farStatusMm, farMm });
  await page.click('#unit');
  await waitForFrameKey(page, frameKeyOf('far', 'front', 'cm', 100), SWITCH_LIMIT_MS);
  const farStatusCm = await page.$eval('#status', (el) => el.textContent || '');
  const farDataCm = await readCanvasData(page);
  check('远点厘米读数 = 3.30 cm 且毫米值仍为 32.970588…', farStatusCm === expectedText(farMm, 'cm') && Math.abs(Number(farDataCm.readingMm) - farMm) < 1e-6, { farStatusCm, readingMm: farDataCm.readingMm });
  await page.screenshot({ path: join(REPORT_DIR, 'gauge-far-front-cm.png') });

  // ---------- 5. 确认记录与刷新恢复 ----------
  console.log('\n=== 5. 确认记录与刷新恢复 ===');
  await page.click('#unit'); // far front mm
  await waitForFrameKey(page, frameKeyOf('far', 'front', 'mm', 100), SWITCH_LIMIT_MS);
  await page.click('#confirm');
  await page.waitForFunction(() => window.__GAUGE_CALIBRATION__.getState().confirmations.length === 1, { timeout: 2000 });
  await page.click('#near');
  await waitForFrameKey(page, frameKeyOf('near', 'front', 'mm', 100), SWITCH_LIMIT_MS);
  await page.click('#confirm');
  const confirmState = await readMetrics(page);
  check('两次确认写入指标单例（远点 + 近点）', confirmState.confirmations.length === 2, { count: confirmState.confirmations.length });
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('weave-gauge') || '[]'));
  const farRecord = stored.find((r) => r.position === 'far');
  const nearRecord = stored.find((r) => r.position === 'near');
  check(
    'localStorage weave-gauge 记录字段与校准值正确',
    farRecord && nearRecord &&
      farRecord.physical === POINTS.far.mark && farRecord.back === false && farRecord.unit === 'mm' &&
      Math.abs(farRecord.mm - farMm) < 1e-6 && farRecord.adjust === 100 &&
      nearRecord.physical === POINTS.near.mark && Math.abs(nearRecord.mm - nearMm) < 1e-6,
    { stored },
  );
  const receiptItems = await page.$$eval('#receipt-list li', (items) => items.length);
  check('确认记录列表渲染 2 条', receiptItems === 2, { receiptItems });
  await page.screenshot({ path: join(REPORT_DIR, 'gauge-receipt.png') });

  // 刷新前先抓取整段会话指标（刷新后指标单例会随页面重置）。
  const preReloadMetrics = await readMetrics(page);

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await waitForFrameKey(page, frameKeyOf('near', 'front', 'mm', 100), 5000);
  const restored = await page.evaluate(() => ({
    stored: JSON.parse(localStorage.getItem('weave-gauge') || '[]').length,
    items: document.querySelectorAll('#receipt-list li').length,
    receipt: document.getElementById('receipt')?.textContent || '',
  }));
  check('刷新后确认记录从 localStorage 恢复', restored.stored === 2 && restored.items === 2 && restored.receipt.includes('"position":"near"'), restored);

  // ---------- 汇总指标（取刷新前的完整会话） ----------
  const finalMetrics = preReloadMetrics;
  const allIntervals = finalMetrics.frames.map((f) => f.intervalMs).filter((v) => v !== null);
  const sessionP95 = percentile95(allIntervals);
  const summary = {
    firstOpen,
    burst: {
      adjustments: ADJUST_BURST,
      measuredPerFrame: 1991,
      keptMin: Math.min(...keptSeries),
      keptMax: Math.max(...keptSeries),
      p95IntervalMs: burstP95,
      maxIntervalMs: burstMax,
      maxActionPageMs: Math.max(...adjustElapsed),
      maxActionNodeMs: Math.max(...adjustNodeElapsed),
    },
    session: {
      frames: finalMetrics.frames.length,
      p95IntervalMs: sessionP95,
      maxIntervalMs: Math.max(...allIntervals),
      maxTotalMs: finalMetrics.maxTotalMs,
    },
    switchTimings,
    confirmations: finalMetrics.confirmations.length,
  };

  check('全程无未捕获页面错误或 console.error', pageErrors.length === 0, pageErrors.slice(0, 10));
  const allPass = checks.every((c) => c.pass);

  // ---------- 报告 ----------
  const report = {
    generatedAt: new Date().toISOString(),
    conditions: {
      viewport: { width: 800, height: 680 },
      cpuThrottlingRate: CPU_RATE,
      networkThrottling: '校准页无外部数据请求，不做网络限速',
      browserExecutable: exe ?? 'playwright-default',
      playwright: '1.65.1',
    },
    limits: { p95IntervalMs: P95_INTERVAL_LIMIT_MS, switchMs: SWITCH_LIMIT_MS },
    summary,
    checks,
    pageErrors,
    allPass,
  };
  writeFileSync(join(REPORT_DIR, 'gauge-acceptance.json'), JSON.stringify(report, null, 2), 'utf8');

  const md = [];
  md.push('# 织尺校准台验收报告');
  md.push('');
  md.push(`生成时间：${report.generatedAt}`);
  md.push('');
  md.push('## 验收条件');
  md.push('');
  md.push('| 项 | 值 |');
  md.push('| --- | --- |');
  md.push('| 视口 | 800×680（deviceScaleFactor=1） |');
  md.push(`| CPU 降速 | ${CPU_RATE}×（Emulation.setCPUThrottlingRate） |`);
  md.push('| 网络 | 校准页纯本地静态资源，无限速 |');
  md.push(`| 浏览器 | ${report.conditions.browserExecutable} |`);
  md.push('');
  md.push('## 题目要求记录的标签数量');
  md.push('');
  md.push('| 指标 | 实测值 |');
  md.push('| --- | --- |');
  md.push(`| 首开重新测量的标签数 | **${firstOpen.measured}** |`);
  md.push(`| 首开浏览器保留的标签尺寸数 | **${firstOpen.kept}** |`);
  md.push(`| 40 次调节每帧重新测量标签数 | **${summary.burst.measuredPerFrame}**（恒定，无跨帧复用） |`);
  md.push(`| 40 次调节保留标签尺寸数（最小/最大） | **${summary.burst.keptMin} / ${summary.burst.keptMax}** |`);
  md.push('');
  md.push('## 性能硬指标');
  md.push('');
  md.push(`- 40 次连续调节的画面更新间隔 **P95 = ${burstP95?.toFixed(1)} ms**（题目硬指标，限值 ${P95_INTERVAL_LIMIT_MS}），该序列最大间隔 ${burstMax?.toFixed(1)} ms；单次调节动作到整帧完成最大 ${summary.burst.maxActionPageMs} ms（页面时钟；Node 墙钟含协议往返最大 ${summary.burst.maxActionNodeMs} ms）。`);
  md.push(`- 全程会话 P95 = ${sessionP95?.toFixed(1)} ms、最大间隔 ${summary.session.maxIntervalMs?.toFixed(1)} ms（**参考值**：含冷开后核对、截图、换单位/换面各节之间的操作停顿，不是连续调节口径，不与 140ms 限值比较）；连续工作时整帧计算+绘制最大耗时 ${finalMetrics.maxTotalMs?.toFixed(1)} ms。`);
  md.push('- 每次单位/近远/换面切换的端到端上屏耗时：');
  md.push('');
  md.push('| 切换 | 值 | 页面 ms | Node 墙钟 ms |');
  md.push('| --- | --- | --- | --- |');
  for (const t of switchTimings) md.push(`| ${t.step} | ${t.value} | ${t.elapsed} | ${t.nodeElapsed} |`);
  md.push('');
  md.push('## 全部检查结果');
  md.push('');
  md.push('| 结果 | 检查 | 明细 |');
  md.push('| --- | --- | --- |');
  for (const c of checks) md.push(`| ${c.pass ? '✅ PASS' : '❌ FAIL'} | ${c.name} | ${String(c.detail).replaceAll('|', '\\|')} |`);
  md.push('');
  md.push(`**总体结论：${allPass ? 'ALL CHECKS PASSED' : 'HAS FAILURES'}**（${checks.filter((c) => c.pass).length}/${checks.length}）`);
  md.push('');
  writeFileSync(join(REPORT_DIR, 'gauge-acceptance.md'), md.join('\n'), 'utf8');

  console.log(`\n报告已写入：reports/gauge-acceptance.json / reports/gauge-acceptance.md`);
  console.log(`总体：${allPass ? 'ALL CHECKS PASSED' : 'HAS FAILURES'}（${checks.filter((c) => c.pass).length}/${checks.length}）`);
  if (!allPass) exitCode = 1;
  await context.close();
  await browser.close();
} catch (error) {
  console.error('验收脚本异常：', error);
  exitCode = 2;
} finally {
  await new Promise((resolvePromise) => server.server.close(resolvePromise));
}
process.exit(exitCode);
