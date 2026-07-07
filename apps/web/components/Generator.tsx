'use client';
import { useState } from 'react';

export interface GenParams {
  seed: number;
  teams: number;
  days: number;
  agentCount: number;
  spotCount: number;
  radius: number;
}

interface Props {
  params: GenParams;
  loading: boolean;
  onGenerate: (p: GenParams) => void;
}

const FIELDS: Array<{ key: keyof GenParams; label: string; min: number; max: number }> = [
  { key: 'seed', label: 'シード', min: 0, max: 99999 },
  { key: 'teams', label: 'チーム数', min: 2, max: 4 },
  { key: 'days', label: '日数', min: 1, max: 12 },
  { key: 'agentCount', label: 'エージェント数', min: 3, max: 8 },
  { key: 'spotCount', label: 'スポット数', min: 3, max: 24 },
  { key: 'radius', label: 'マップ半径', min: 3, max: 7 },
];

export function Generator({ params, loading, onGenerate }: Props) {
  const [local, setLocal] = useState<GenParams>(params);

  const set = (k: keyof GenParams, v: number) => setLocal((p) => ({ ...p, [k]: v }));

  return (
    <div className="panel generator">
      <h2>対戦を生成</h2>
      <p className="gen-note">エンジンAPI (<code>/api/replay</code>) でその場に自己対戦を生成します。</p>
      <div className="gen-grid">
        {FIELDS.map((f) => (
          <label key={f.key} className="gen-field">
            <span>{f.label}</span>
            <input
              type="number"
              min={f.min}
              max={f.max}
              value={local[f.key]}
              onChange={(e) => set(f.key, Number(e.target.value))}
            />
          </label>
        ))}
      </div>
      <div className="gen-actions">
        <button className="btn primary" disabled={loading} onClick={() => onGenerate(local)}>
          {loading ? '生成中…' : '生成する'}
        </button>
        <button
          className="btn"
          disabled={loading}
          onClick={() => {
            const p = { ...local, seed: Math.floor(Math.random() * 100000) };
            setLocal(p);
            onGenerate(p);
          }}
        >
          🎲 ランダム
        </button>
      </div>
    </div>
  );
}
