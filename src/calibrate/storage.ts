import type { GaugeConfirmation } from './metrics';
import type { GaugeFace, GaugePosition, GaugeUnit } from './model';

/**
 * 织尺校准确认记录的本地持久化。
 * 沿用初版附件的 localStorage 键 `weave-gauge` 与记录字段
 * （position/back/physical/mm/unit/adjust），增量加入 face 与 at，
 * 读取旧记录时归一化，不破坏历史数据。
 */

const GAUGE_KEY = 'weave-gauge';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isPosition(value: unknown): value is GaugePosition {
  return value === 'near' || value === 'far';
}

function isFace(value: unknown): value is GaugeFace {
  return value === 'front' || value === 'back';
}

function isUnit(value: unknown): value is GaugeUnit {
  return value === 'mm' || value === 'cm';
}

function normalize(raw: unknown): GaugeConfirmation | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const item = raw as Record<string, unknown>;
  if (!isPosition(item.position)) return null;
  if (typeof item.physical !== 'number' || typeof item.mm !== 'number') return null;
  if (typeof item.adjust !== 'number') return null;
  const unit = isUnit(item.unit) ? item.unit : 'mm';
  const face: GaugeFace = isFace(item.face)
    ? item.face
    : item.back === true
      ? 'back'
      : 'front';
  return {
    position: item.position,
    face,
    back: face === 'back',
    physical: item.physical,
    mm: item.mm,
    unit,
    adjust: item.adjust,
    at: typeof item.at === 'number' ? item.at : 0,
  };
}

export function loadConfirmations(): GaugeConfirmation[] {
  const store = storage();
  if (!store) return [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(GAUGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalize).filter((item): item is GaugeConfirmation => item !== null);
  } catch {
    return [];
  }
}

export function persistConfirmations(records: GaugeConfirmation[]): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(GAUGE_KEY, JSON.stringify(records));
  } catch {
    // 配额/隐私模式下降级为内存态，校准流程仍可继续。
  }
}
