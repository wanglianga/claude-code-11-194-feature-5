import { CANVAS_HEIGHT, CANVAS_WIDTH } from './model';
import type { GaugeFrame, GaugeLabel } from './model';

/**
 * 标尺画布渲染。所有几何与初版附件一致（720×350，主线 y=63，布面 y=44..326），
 * 但把初版“每列一次 fillRect + 每标签一次 fillText 状态切换”改为：
 *   1. 布面纹样一次性写入 ImageData（行间用 copyWithin 整块复制），单次 putImageData；
 *   2. 主线 / 刻度 / 文字按去重后的标签一次性绘制，文本状态只设置两次。
 * 主线与刻度都落在布面区域内，视觉上贴合样布。
 */

const CLOTH_TOP = 44;
const CLOTH_BOTTOM = 326;
const LINE_Y = 63;
const TICK_TOP = 54;
const FORCE_TICK_BOTTOM = 117;
const NORMAL_TICK_BOTTOM = 76;
const NORMAL_LABEL_Y = 44;
const FORCE_LABEL_ROWS = [136, 155, 174];

const BG_FILL = '#e2d5c1';
const STRIPE_A = '#bca384';
const STRIPE_B = '#d3be9d';
const LINE_COLOR = '#374b6b';
const FORCE_COLOR = '#98523d';
const NORMAL_COLOR = '#263759';
const DATUM_COLOR = '#98523d';
const READING_COLOR = '#2f5d50';

function hexToRgba(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  // Canvas 为 little-endian RGBA 字节序。
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

const STRIPE_A_RGBA = hexToRgba(STRIPE_A);
const STRIPE_B_RGBA = hexToRgba(STRIPE_B);

export interface DrawResult {
  drawMs: number;
}

/**
 * 绘制一帧。separated=false 时只画布面（两基准重合，标尺停用）。
 * 绘制完成后由调用方写入 canvas.dataset，因此 dataset 更新即代表完整标尺已上屏。
 */
export function drawGaugeFrame(
  canvas: HTMLCanvasElement,
  frame: GaugeFrame,
): DrawResult {
  if (canvas.width !== CANVAS_WIDTH) canvas.width = CANVAS_WIDTH;
  if (canvas.height !== CANVAS_HEIGHT) canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D 上下文不可用');

  const startedAt = performance.now();

  // 1. 整幅底衬。
  ctx.fillStyle = BG_FILL;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // 2. 布面竖纹：只算第一行，其余行整块复制，避免逐像素状态调用。
  const clothHeight = CLOTH_BOTTOM - CLOTH_TOP;
  const image = ctx.createImageData(CANVAS_WIDTH, clothHeight);
  const words = new Uint32Array(image.data.buffer);
  const faceOffset = frame.face === 'back' ? 7 : 0;
  const origin = (frame.point.start + frame.point.end) / 2;
  for (let x = 0; x < CANVAS_WIDTH; x += 1) {
    words[x] = (x + origin + faceOffset) % 23 < 12 ? STRIPE_A_RGBA : STRIPE_B_RGBA;
  }
  const rowBytes = CANVAS_WIDTH;
  for (let row = 1; row < clothHeight; row += 1) {
    words.copyWithin(row * rowBytes, 0, rowBytes);
  }
  ctx.putImageData(image, 0, CLOTH_TOP);

  if (frame.separated) {
    // 3. 贴合布面的主线：整数像素 fillRect，避免描边抗锯齿导致验收像素核对不确定。
    ctx.fillStyle = LINE_COLOR;
    ctx.fillRect(0, LINE_Y, CANVAS_WIDTH, 1);

    // 4. 刻度线（强制标签更长、用基准色）。
    const forced: GaugeLabel[] = [];
    ctx.font = '13px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const label of frame.labels) {
      ctx.fillStyle = label.force ? FORCE_COLOR : NORMAL_COLOR;
      ctx.fillRect(
        Math.round(label.px),
        TICK_TOP,
        1,
        label.force ? FORCE_TICK_BOTTOM - TICK_TOP : NORMAL_TICK_BOTTOM - TICK_TOP,
      );
      if (label.force) forced.push(label);
      else {
        ctx.fillStyle = NORMAL_COLOR;
        ctx.fillText(label.text, label.px, NORMAL_LABEL_Y);
      }
    }

    // 5. 基准/读数标签固定排在主线下方，避免与密集刻度互相盖住。
    const forcedOrder = ['datum-start', 'datum-end', 'reading'] as const;
    const ordered = forced
      .map((label) => ({ label, row: forcedOrder.indexOf(label.role as (typeof forcedOrder)[number]) }))
      .sort((a, b) => a.row - b.row);
    ctx.fillStyle = FORCE_COLOR;
    ordered.forEach(({ label }, index) => {
      ctx.fillText(label.text, label.px, FORCE_LABEL_ROWS[index] ?? FORCE_LABEL_ROWS[FORCE_LABEL_ROWS.length - 1]);
    });

    // 6. 两处基准点（实心菱形）与读数点（空心圆），落在主线上，便于核对重合。
    for (const label of frame.labels) {
      if (label.role === 'datum-start' || label.role === 'datum-end') {
        ctx.fillStyle = DATUM_COLOR;
        ctx.beginPath();
        ctx.moveTo(label.px, LINE_Y - 5);
        ctx.lineTo(label.px + 5, LINE_Y);
        ctx.lineTo(label.px, LINE_Y + 5);
        ctx.lineTo(label.px - 5, LINE_Y);
        ctx.closePath();
        ctx.fill();
      } else if (label.role === 'reading') {
        ctx.strokeStyle = READING_COLOR;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(label.px, LINE_Y, 4.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
      }
    }
  }

  return { drawMs: performance.now() - startedAt };
}
