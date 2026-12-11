import type { GaugeFace, GaugePosition, GaugeUnit, GaugeLabel } from './model';

/**
 * 织尺校准台运行指标（挂到 window.__GAUGE_CALIBRATION__，供自动化验收读取）。
 *
 * 题目要求记录的两类数量：
 * - 每帧“重新测量的标签数”（measured）：每次状态变化都会对当前位置的全部候选
 *   刻度标签重新计算读数与文本尺寸，不做跨帧复用；
 * - “浏览器保留的标签尺寸数”（kept）：去重后实际保留、其文本尺寸仍留在内存中
 *   参与碰撞判定与绘制的标签数。
 * 另外记录每帧完成时刻，得到连续画面更新间隔及其第 95 百分位（P95）。
 */

export type FrameReason = 'initial' | 'adjust' | 'position' | 'face' | 'unit';

export interface GaugeFrameMetric {
  seq: number;
  reason: FrameReason;
  position: GaugePosition;
  face: GaugeFace;
  unit: GaugeUnit;
  adjust: number;
  separated: boolean;
  /** 本帧重新测量的候选标签数。 */
  measured: number;
  /** 本帧去重后保留的标签尺寸数。 */
  kept: number;
  /** 标尺布局纯计算耗时（ms）。 */
  buildMs: number;
  /** 画布绘制耗时（ms）。 */
  drawMs: number;
  /** 整帧总耗时（ms）。 */
  totalMs: number;
  /** 距上一帧完成的画面更新间隔（ms）；首帧为 null。 */
  intervalMs: number | null;
  /** 两基准在画布上的投影像素距离。 */
  datumPx: number;
  /** 读数点校准毫米值（无法分开时为 null）。 */
  readingMm: number | null;
  at: number;
}

export interface GaugeConfirmation {
  position: GaugePosition;
  face: GaugeFace;
  /** 兼容初版字段：back = face === 'back'。 */
  back: boolean;
  /** 读数点的源尺物理坐标（格）。 */
  physical: number;
  mm: number;
  unit: GaugeUnit;
  adjust: number;
  at: number;
}

export interface GaugeLabelSnapshot {
  source: number;
  px: number;
  width: number;
  text: string;
  mm: number;
  force: boolean;
  role: GaugeLabel['role'];
}

export interface GaugeLiveSnapshot {
  position: GaugePosition;
  face: GaugeFace;
  unit: GaugeUnit;
  adjust: number;
  separated: boolean;
  readingMm: number | null;
  measured: number;
  kept: number;
  frameSeq: number;
  confirmDisabled: boolean;
  datumPx: number;
}

export interface GaugeStateSnapshot extends GaugeLiveSnapshot {
  startedAt: number;
  firstOpen: { measured: number; kept: number } | null;
  frames: GaugeFrameMetric[];
  confirmations: GaugeConfirmation[];
  /** 最近一帧去重后保留的标签快照（位置/尺寸/角色），供验收核对不互盖与强制保留。 */
  lastFrame: (GaugeFrameMetric & { labels: GaugeLabelSnapshot[] }) | null;
  /** 首帧之后全部画面更新间隔的 P95（ms）。 */
  p95IntervalMs: number | null;
  maxIntervalMs: number | null;
  maxTotalMs: number;
}

export interface GaugeMetrics {
  readonly app: 'weave-gauge-calibration';
  readonly version: string;
  recordFrame(
    frame: Omit<GaugeFrameMetric, 'seq' | 'at' | 'intervalMs'> & {
      labels: GaugeLabelSnapshot[];
    },
  ): GaugeFrameMetric;
  recordConfirmation(confirmation: GaugeConfirmation): void;
  updateLive(snapshot: GaugeLiveSnapshot): void;
  getState(): GaugeStateSnapshot;
  subscribe(listener: () => void): () => void;
  getVersion(): number;
}

function percentile95(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

class GaugeMetricsImpl implements GaugeMetrics {
  readonly app = 'weave-gauge-calibration' as const;
  readonly version = '1.0.0';
  readonly startedAt = performance.now();

  private frames: GaugeFrameMetric[] = [];
  private lastLabels: GaugeLabelSnapshot[] = [];
  private confirmations: GaugeConfirmation[] = [];
  private live: GaugeLiveSnapshot | null = null;
  private lastCompleteAt: number | null = null;
  private versionCounter = 0;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.versionCounter;

  private emit(): void {
    this.versionCounter += 1;
    this.listeners.forEach((listener) => listener());
  }

  recordFrame(
    frame: Omit<GaugeFrameMetric, 'seq' | 'at' | 'intervalMs'> & {
      labels: GaugeLabelSnapshot[];
    },
  ): GaugeFrameMetric {
    const at = performance.now();
    const { labels, ...rest } = frame;
    const metric: GaugeFrameMetric = {
      ...rest,
      seq: this.frames.length + 1,
      at,
      intervalMs: this.lastCompleteAt === null ? null : at - this.lastCompleteAt,
    };
    this.lastCompleteAt = at;
    this.lastLabels = labels;
    this.frames.push(metric);
    this.emit();
    return metric;
  }

  recordConfirmation(confirmation: GaugeConfirmation): void {
    this.confirmations.push(confirmation);
    this.emit();
  }

  updateLive(snapshot: GaugeLiveSnapshot): void {
    this.live = snapshot;
    this.emit();
  }

  getState(): GaugeStateSnapshot {
    const intervals = this.frames
      .map((frame) => frame.intervalMs)
      .filter((value): value is number => value !== null);
    const first = this.frames[0] ?? null;
    return {
      ...(this.live ?? {
        position: 'near',
        face: 'front',
        unit: 'mm',
        adjust: 100,
        separated: true,
        readingMm: null,
        measured: 0,
        kept: 0,
        frameSeq: 0,
        confirmDisabled: false,
        datumPx: 0,
      }),
      startedAt: this.startedAt,
      firstOpen: first ? { measured: first.measured, kept: first.kept } : null,
      frames: this.frames,
      confirmations: this.confirmations,
      lastFrame: first ? { ...this.frames[this.frames.length - 1], labels: this.lastLabels } : null,
      p95IntervalMs: percentile95(intervals),
      maxIntervalMs: intervals.length ? Math.max(...intervals) : null,
      maxTotalMs: this.frames.reduce((max, frame) => Math.max(max, frame.totalMs), 0),
    };
  }
}

export const gaugeMetrics: GaugeMetrics = new GaugeMetricsImpl();

declare global {
  interface Window {
    __GAUGE_CALIBRATION__?: GaugeMetrics;
  }
}

if (typeof window !== 'undefined') {
  window.__GAUGE_CALIBRATION__ = gaugeMetrics;
}
