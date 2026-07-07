'use client';
import type { MatchReplay } from '../lib/types';
import {
  TERRAIN_COLORS,
  TERRAIN_LABELS,
  ROAD_COLORS,
  ROAD_LABELS,
  AGENT_COLORS,
  seriesColor,
} from '../lib/theme';

export function Legend({ replay }: { replay: MatchReplay }) {
  const series = Array.from(new Set(replay.config.spots.map((s) => s.series))).sort((a, b) => a - b);
  return (
    <div className="panel legend">
      <h2>凡例</h2>

      <div className="legend-group">
        <h4>地形</h4>
        {(['plain', 'mountain', 'pond'] as const).map((t) => (
          <div key={t} className="legend-item">
            <span className="swatch" style={{ background: TERRAIN_COLORS[t] }} />
            {TERRAIN_LABELS[t]}
          </div>
        ))}
      </div>

      <div className="legend-group">
        <h4>道路状態</h4>
        {(['smooth', 'congested', 'jam'] as const).map((s) => (
          <div key={s} className="legend-item">
            <span className="swatch" style={{ background: ROAD_COLORS[s] }} />
            {ROAD_LABELS[s]}
          </div>
        ))}
      </div>

      <div className="legend-group">
        <h4>エージェント</h4>
        <div className="legend-item">
          <span className="agent-mark circle" style={{ background: AGENT_COLORS.patrol }} />
          巡回車 (patrol)
        </div>
        <div className="legend-item">
          <span className="agent-mark square" style={{ background: AGENT_COLORS.supply }} />
          補給車 (supply)
        </div>
      </div>

      <div className="legend-group">
        <h4>系列 (うどんの種類)</h4>
        <div className="series-legend">
          {series.map((s) => (
            <div key={s} className="legend-item">
              <span className="swatch round" style={{ background: seriesColor(s) }} />
              系列 {s}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
