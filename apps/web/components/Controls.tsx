'use client';

interface Props {
  days: number;
  day: number;
  onDay: (d: number) => void;
  playing: boolean;
  onPlayToggle: () => void;
  onStepBack: () => void;
  onStepFwd: () => void;
  step: number;
  stepsPerDay: number;
  onScrub: (s: number) => void;
  speed: number;
  onSpeed: (s: number) => void;
}

const SPEEDS = [0.5, 1, 2, 4];

export function Controls(p: Props) {
  return (
    <div className="panel controls">
      <div className="control-row">
        <label className="ctl-label">Day</label>
        <select value={p.day} onChange={(e) => p.onDay(Number(e.target.value))}>
          {Array.from({ length: p.days }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>Day {d}</option>
          ))}
        </select>

        <button className="btn" onClick={p.onStepBack} title="1ステップ戻す">⏮</button>
        <button className="btn primary" onClick={p.onPlayToggle}>
          {p.playing ? '⏸ 一時停止' : '▶ 再生'}
        </button>
        <button className="btn" onClick={p.onStepFwd} title="1ステップ送り">⏭</button>

        <label className="ctl-label">速度</label>
        <div className="speed-group">
          {SPEEDS.map((s) => (
            <button
              key={s}
              className={`btn small ${p.speed === s ? 'active' : ''}`}
              onClick={() => p.onSpeed(s)}
            >
              {s}×
            </button>
          ))}
        </div>
      </div>

      <div className="control-row">
        <span className="step-readout">Step {Math.min(Math.floor(p.step) + 1, p.stepsPerDay)} / {p.stepsPerDay}</span>
        <input
          className="scrubber"
          type="range"
          min={0}
          max={p.stepsPerDay - 1}
          step={1}
          value={Math.min(Math.floor(p.step), p.stepsPerDay - 1)}
          onChange={(e) => p.onScrub(Number(e.target.value))}
        />
      </div>
    </div>
  );
}
