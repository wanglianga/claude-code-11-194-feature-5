import { useLayoutEffect, useRef, useState } from 'react';
import {
  ADJUST_DEFAULT,
  ADJUST_MAX,
  ADJUST_MIN,
  CALIBRATION_POINTS,
  buildFrame,
  formatReading,
  readingFor,
} from './model';
import type { GaugeFace, GaugeFrame, GaugePosition, GaugeUnit } from './model';
import { drawGaugeFrame } from './render';
import { gaugeMetrics } from './metrics';
import type { FrameReason, GaugeConfirmation } from './metrics';
import { loadConfirmations, persistConfirmations } from './storage';
import { GaugePerfPanel } from './GaugePerfPanel';

/**
 * 织尺校准台页面。
 *
 * 状态只有四个：近/远位置、正/反面、毫米/厘米、实测间距百分比。
 * 每次状态变化都在 useLayoutEffect 中同步完成“布局计算 + 整帧绘制 + 指标记录”，
 * 画布 dataset 在绘制完成后才翻转，因此验收轮询到 dataset 时完整标尺必然已上屏。
 */
export function CalibrateApp() {
  const [position, setPosition] = useState<GaugePosition>('near');
  const [face, setFace] = useState<GaugeFace>('front');
  const [unit, setUnit] = useState<GaugeUnit>('mm');
  const [adjust, setAdjust] = useState<number>(ADJUST_DEFAULT);
  const [records, setRecords] = useState<GaugeConfirmation[]>(() => loadConfirmations());

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<GaugeFrame | null>(null);
  /** 下一帧的变更来源，事件处理器写入，布局 effect 读取后复位。 */
  const reasonRef = useRef<FrameReason>('initial');

  // 同步绘制：浏览器呈现前 dataset 已指向当前完整帧。
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const startedAt = performance.now();
    const frame = buildFrame(position, face, unit, adjust);
    const buildMs = performance.now() - startedAt;
    const { drawMs } = drawGaugeFrame(canvas, frame);
    const totalMs = performance.now() - startedAt;
    frameRef.current = frame;

    const reason = reasonRef.current;
    reasonRef.current = 'adjust';

    const frameMetric = gaugeMetrics.recordFrame({
      reason,
      position,
      face,
      unit,
      adjust,
      separated: frame.separated,
      measured: frame.measured,
      kept: frame.kept,
      buildMs,
      drawMs,
      totalMs,
      datumPx: frame.datumPx,
      readingMm: frame.readingMm,
      labels: frame.labels.map((label) => ({
        source: label.source,
        px: label.px,
        width: label.width,
        text: label.text,
        mm: label.mm,
        force: label.force,
        role: label.role,
      })),
    });
    gaugeMetrics.updateLive({
      position,
      face,
      unit,
      adjust,
      separated: frame.separated,
      readingMm: frame.readingMm,
      measured: frame.measured,
      kept: frame.kept,
      frameSeq: frameMetric.seq,
      confirmDisabled: !frame.separated,
      datumPx: frame.datumPx,
    });

    // dataset 是自动化的“完整正确标尺已上屏”判据，仅在整帧绘制后写入。
    canvas.dataset.ready = '1';
    canvas.dataset.frameKey = `${position}:${face}:${unit}:${adjust}`;
    canvas.dataset.position = position;
    canvas.dataset.face = face;
    canvas.dataset.unit = unit;
    canvas.dataset.adjust = String(adjust);
    canvas.dataset.separated = frame.separated ? '1' : '0';
    canvas.dataset.measured = String(frame.measured);
    canvas.dataset.kept = String(frame.kept);
    canvas.dataset.datumPx = String(Math.round(frame.datumPx * 100) / 100);
    canvas.dataset.readingMm = frame.readingMm === null ? '' : frame.readingMm.toFixed(6);
  }, [position, face, unit, adjust]);

  function handleConfirm() {
    if (!separated || readingMm === null) return;
    const record: GaugeConfirmation = {
      position,
      face,
      back: face === 'back',
      physical: point.mark,
      mm: readingMm,
      unit,
      adjust,
      at: Date.now(),
    };
    const next = [...records, record];
    setRecords(next);
    persistConfirmations(next);
    gaugeMetrics.recordConfirmation(record);
  }

  const point = CALIBRATION_POINTS[position === 'near' ? 0 : 1];
  const separated = adjust > 0;
  const readingMm = separated ? readingFor(point, adjust) : null;
  const readingText = readingMm === null ? '两基准重合' : formatReading(readingMm, unit);

  return (
    <main className="gauge-app">
      <header className="gauge-header">
        <h1>织尺校准</h1>
        <a className="gauge-back-link" href="../index.html">
          返回校样台
        </a>
      </header>

      <nav className="gauge-toolbar" aria-label="校准控制">
        <div className="gauge-btn-group" role="group" aria-label="近远点">
          <button
            id="near"
            type="button"
            className={position === 'near' ? 'btn btn-primary' : 'btn'}
            onClick={() => {
              reasonRef.current = 'position';
              setPosition('near');
            }}
          >
            近点
          </button>
          <button
            id="far"
            type="button"
            className={position === 'far' ? 'btn btn-primary' : 'btn'}
            onClick={() => {
              reasonRef.current = 'position';
              setPosition('far');
            }}
          >
            远点
          </button>
        </div>

        <button
          id="unit"
          type="button"
          className="btn"
          onClick={() => {
            reasonRef.current = 'unit';
            setUnit((current) => (current === 'mm' ? 'cm' : 'mm'));
          }}
        >
          切换毫米和厘米（当前 {unit === 'mm' ? '毫米' : '厘米'}）
        </button>

        <button
          id="reverse"
          type="button"
          className="btn"
          data-face={face}
          onClick={() => {
            reasonRef.current = 'face';
            setFace((current) => (current === 'front' ? 'back' : 'front'));
          }}
        >
          {face === 'front' ? '移动至背面' : '移回正面'}
        </button>

        <label className="gauge-scale-field">
          <span>实测间距</span>
          <input
            id="scale"
            aria-label="校准刻度间距"
            type="range"
            min={0}
            max={ADJUST_MAX}
            step={1}
            value={adjust}
            onChange={(event) => {
              reasonRef.current = 'adjust';
              setAdjust(Number(event.target.value));
            }}
          />
          <output id="scale-value" data-adjust={adjust}>
            {adjust}%
          </output>
          <small className="gauge-scale-hint">
            常规区间 {ADJUST_MIN}–{ADJUST_MAX}%；调至 0 两基准重合
          </small>
        </label>

        <button
          id="confirm"
          type="button"
          className="btn btn-primary"
          disabled={!separated}
          onClick={handleConfirm}
        >
          记录实测位置
        </button>
      </nav>

      <div className="gauge-statusline">
        <p id="gauge-meta" className="gauge-meta">
          {position === 'near' ? '近点' : '远点'} · {face === 'front' ? '正面' : '反面'} ·{' '}
          {unit === 'mm' ? '毫米' : '厘米'}
        </p>
        <output id="status" data-separated={separated ? '1' : '0'} aria-live="polite">
          {readingText}
        </output>
      </div>

      <div className="gauge-stage">
        <canvas
          id="cloth"
          width={720}
          height={350}
          aria-label="贴合样布的织尺主线与刻度"
          ref={canvasRef}
        />
      </div>

      <section className="gauge-receipt">
        <h2>确认记录（localStorage: weave-gauge）</h2>
        {records.length === 0 ? (
          <p className="gauge-receipt-empty">尚无确认记录</p>
        ) : (
          <ol id="receipt-list">
            {records.map((record, index) => (
              <li key={`${record.at}-${index}`}>
                {record.position === 'near' ? '近点' : '远点'} ·{' '}
                {record.face === 'back' ? '反面' : '正面'} · 源尺格 {record.physical} ·{' '}
                {formatReading(record.mm, record.unit)}（实测间距 {record.adjust}%）
              </li>
            ))}
          </ol>
        )}
        <output id="receipt" className="gauge-receipt-json">
          {JSON.stringify(records)}
        </output>
      </section>

      <GaugePerfPanel />
    </main>
  );
}
