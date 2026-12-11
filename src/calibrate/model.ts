/**
 * 织尺校准领域模型（与题目附件初版 calibrate/app.js 同一套校准数学，纯函数无 DOM）。
 *
 * 源尺一格为 100 微米；样布的近、远位置各有两处基准点（start/end），
 * 两基准“随尺的基准距离”已知（span，毫米）。实测间距通过滑杆以百分比
 * adjust 给出（100 = 与随尺基准一致），读数按当前面与实测间距换算：
 *
 *   mm(source) = (source - start) / (end - start) * span * adjust / 100
 *
 * 正反两面的零点和读数方向不同：正面源尺坐标向右增大，反面（从右边翻过）
 * 以同一中心为零点向镜像方向读数。
 */

export const CANVAS_WIDTH = 720;
export const CANVAS_HEIGHT = 350;
/** 源尺一格 = 100 微米 = 0.1 毫米。 */
export const SOURCE_TICK_MICRONS = 100;
/** 实测间距滑杆范围（百分比，100 为随尺基准间距）。 */
export const ADJUST_MIN = 78;
export const ADJUST_MAX = 122;
export const ADJUST_DEFAULT = 100;
/** 候选刻度在源尺坐标上的步长（格）。 */
export const TICK_STEP = 4;
/** 候选刻度相对两基准向外扩展的源尺范围（格）。 */
export const TICK_PADDING = 3800;
/** 标签之间允许的最小额外间隙（像素）。 */
export const LABEL_GAP_PX = 6;

export type GaugePosition = 'near' | 'far';
export type GaugeFace = 'front' | 'back';
export type GaugeUnit = 'mm' | 'cm';

export interface CalibrationPoint {
  /** 第一处基准点的源尺坐标（格，每格 100µm）。 */
  start: number;
  /** 第二处基准点的源尺坐标。 */
  end: number;
  /** 待报复检台的读数点（瑕疵位）源尺坐标。 */
  mark: number;
  /** 两基准随尺的基准距离（毫米）。 */
  span: number;
  /** 0 = 近点，1 = 远点。 */
  gauge: 0 | 1;
}

/**
 * 近、远两处待校准位置。数值与初版附件一致，保证修订前后读数可对照。
 * 每处各含两处基准点（start/end）与一个读数点（mark）。
 */
export const CALIBRATION_POINTS: readonly CalibrationPoint[] = [
  { start: 1420, end: 1780, mark: 1680, span: 36, gauge: 0 },
  { start: 9090, end: 9600, mark: 9385, span: 57, gauge: 1 },
];

export interface GaugeLabel {
  /** 源尺坐标（格）。 */
  source: number;
  /** 投影到布面画布上的 x 像素。 */
  px: number;
  /** 当前单位下的显示文本。 */
  text: string;
  /** 校准后的毫米读数。 */
  mm: number;
  /** 估算文本宽度（像素，含安全余量）。 */
  width: number;
  /** 基准点 / 读数点标签：密集去重时必须保留。 */
  force: boolean;
  /** 标签角色，供渲染与验收区分。 */
  role: 'datum-start' | 'datum-end' | 'reading' | 'tick';
}

export interface GaugeFrame {
  point: CalibrationPoint;
  face: GaugeFace;
  unit: GaugeUnit;
  adjust: number;
  /** 两基准在当前实测间距下是否无法分开（实测间距 ≤ 0）。 */
  separated: boolean;
  /** 读数点校准后的毫米值；无法分开时为 null。 */
  readingMm: number | null;
  /** 去重后实际绘制的标签。 */
  labels: GaugeLabel[];
  /** 本轮参与测量的候选标签总数（= 重新测量的标签数）。 */
  measured: number;
  /** 去重后保留的标签数（其文本尺寸被浏览器保留用于碰撞判定）。 */
  kept: number;
  /** 两基准在画布上的投影像素距离。 */
  datumPx: number;
}

/** 线性换算：源尺坐标 -> 校准后的毫米数。 */
export function metricFor(point: CalibrationPoint, source: number, adjust: number): number {
  const fraction = (source - point.start) / (point.end - point.start);
  return fraction * point.span * (adjust / 100);
}

/** 读数点的校准毫米值。 */
export function readingFor(point: CalibrationPoint, adjust: number): number {
  return metricFor(point, point.mark, adjust);
}

/** 当前面的零点（源尺中心）。 */
export function originOf(point: CalibrationPoint): number {
  return (point.start + point.end) / 2;
}

/** 按当前面规则把源尺坐标投影到布面画布 x：反面零点与读数方向镜像。 */
export function projectX(point: CalibrationPoint, source: number, face: GaugeFace): number {
  const rel = source - originOf(point);
  return CANVAS_WIDTH / 2 + (face === 'back' ? -rel : rel);
}

/** 毫米数按当前单位格式化（同一物理点换单位只改变显示）。 */
export function formatReading(mm: number, unit: GaugeUnit): string {
  return unit === 'cm' ? `${(mm / 10).toFixed(2)} cm` : `${mm.toFixed(1)} mm`;
}

/**
 * 等宽字体下的文本宽度估算，替代初版每标签一次隐藏 DOM + getBoundingClientRect。
 * 13px monospace 在 Chromium 下每字符推进约 7.8px，按 8px 上取整并留 2px 余量，
 * 估算只会偏保守（略宽），因此“不互相盖住”的判定只会更严格、不会漏判。
 */
export function estimateTextWidth(text: string): number {
  let units = 0;
  for (const ch of text) {
    if (ch === ' ') units += 0.55;
    else if (/\d|\./.test(ch)) units += 1;
    else units += 1.25; // 字母（m/c/空格单位）略宽
  }
  return Math.ceil(units * 8) + 2;
}

function roleOf(point: CalibrationPoint, source: number): GaugeLabel['role'] {
  if (source === point.start) return 'datum-start';
  if (source === point.end) return 'datum-end';
  if (source === point.mark) return 'reading';
  return 'tick';
}

/** 生成当前位置的全部候选标签（基准/读数标签强制保留，其余为普通刻度）。 */
export function buildCandidates(
  point: CalibrationPoint,
  face: GaugeFace,
  unit: GaugeUnit,
  adjust: number,
): GaugeLabel[] {
  const labels: GaugeLabel[] = [];
  for (let source = point.start - TICK_PADDING; source <= point.end + TICK_PADDING; source += TICK_STEP) {
    if (source === point.start || source === point.end || source === point.mark) continue;
    const mm = metricFor(point, source, adjust);
    const text = formatReading(mm, unit);
    labels.push({
      source,
      px: projectX(point, source, face),
      text,
      mm,
      width: estimateTextWidth(text),
      force: false,
      role: 'tick',
    });
  }
  // 三处强制标签：两处基准点 + 读数点，密集去重时优先保留。
  for (const source of [point.start, point.end, point.mark]) {
    const mm = metricFor(point, source, adjust);
    const text = formatReading(mm, unit);
    labels.push({
      source,
      px: projectX(point, source, face),
      text,
      mm,
      width: estimateTextWidth(text),
      force: true,
      role: roleOf(point, source),
    });
  }
  return labels;
}

/**
 * 标签去重：画布外的丢弃；普通刻度相互重叠时丢弃后出现者，
 * 强制标签（基准/读数）即使落在密集处也一律保留。
 * 返回按投影位置排序的标签。
 */
export function dedupeLabels(candidates: GaugeLabel[]): GaugeLabel[] {
  const kept: GaugeLabel[] = [];
  for (const label of candidates) {
    if (label.px - label.width / 2 < 2 || label.px + label.width / 2 > CANVAS_WIDTH - 2) continue;
    const overlap = kept.some(
      (other) => Math.abs(label.px - other.px) < (label.width + other.width) / 2 + LABEL_GAP_PX,
    );
    if (!overlap || label.force) kept.push(label);
  }
  return kept.sort((a, b) => a.px - b.px);
}

/** 计算一帧完整的标尺布局（纯数据，渲染层只负责画）。 */
export function buildFrame(
  position: GaugePosition,
  face: GaugeFace,
  unit: GaugeUnit,
  adjust: number,
): GaugeFrame {
  const point = CALIBRATION_POINTS[position === 'near' ? 0 : 1];
  const separated = adjust > 0;
  const candidates = separated ? buildCandidates(point, face, unit, adjust) : [];
  const labels = separated ? dedupeLabels(candidates) : [];
  return {
    point,
    face,
    unit,
    adjust,
    separated,
    readingMm: separated ? readingFor(point, adjust) : null,
    labels,
    measured: candidates.length,
    kept: labels.length,
    datumPx: Math.abs(projectX(point, point.end, face) - projectX(point, point.start, face)),
  };
}
