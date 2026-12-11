import { useSyncExternalStore } from 'react';
import { gaugeMetrics } from './metrics';

/**
 * 校准台页面内的验收指标面板：
 * 首开 / 最近一帧重新测量的标签数、浏览器保留的标签尺寸数、
 * 画面更新间隔 P95 与确认条数，数据全部来自 window.__GAUGE_CALIBRATION__。
 */
export function GaugePerfPanel() {
  useSyncExternalStore(gaugeMetrics.subscribe, gaugeMetrics.getVersion);
  const state = gaugeMetrics.getState();
  const latest = state.frames.at(-1);

  return (
    <details className="gauge-perf-panel" id="gauge-perf-panel">
      <summary>校准性能记录（验收指标）</summary>
      <dl className="gauge-perf-grid">
        <div>
          <dt>首开重新测量标签数</dt>
          <dd data-gauge-perf="first-measured">{state.firstOpen?.measured ?? '—'}</dd>
        </div>
        <div>
          <dt>首开保留标签尺寸数</dt>
          <dd data-gauge-perf="first-kept">{state.firstOpen?.kept ?? '—'}</dd>
        </div>
        <div>
          <dt>最近一帧重新测量标签数</dt>
          <dd data-gauge-perf="last-measured">{latest?.measured ?? '—'}</dd>
        </div>
        <div>
          <dt>最近一帧保留标签尺寸数</dt>
          <dd data-gauge-perf="last-kept">{latest?.kept ?? '—'}</dd>
        </div>
        <div>
          <dt>画面更新间隔 P95（ms，限值 140）</dt>
          <dd data-gauge-perf="p95-interval">
            {state.p95IntervalMs === null ? '—' : state.p95IntervalMs.toFixed(1)}
          </dd>
        </div>
        <div>
          <dt>最大更新间隔 / 最大整帧耗时（ms）</dt>
          <dd data-gauge-perf="max-interval">
            {state.maxIntervalMs === null
              ? '—'
              : `${state.maxIntervalMs.toFixed(1)} / ${state.maxTotalMs.toFixed(1)}`}
          </dd>
        </div>
        <div>
          <dt>已完成帧数</dt>
          <dd data-gauge-perf="frame-count">{state.frames.length}</dd>
        </div>
        <div>
          <dt>确认记录条数</dt>
          <dd data-gauge-perf="confirm-count">{state.confirmations.length}</dd>
        </div>
      </dl>
    </details>
  );
}
