'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MatchReplay } from '../lib/types';
import { HexMap } from './HexMap';
import { Controls } from './Controls';
import { Scoreboard } from './Scoreboard';
import { Legend } from './Legend';
import { Generator, type GenParams } from './Generator';

const DEFAULT_PARAMS: GenParams = {
  seed: 7,
  teams: 3,
  days: 6,
  agentCount: 5,
  spotCount: 10,
  radius: 5,
};

function buildQuery(p: GenParams): string {
  const q = new URLSearchParams({
    seed: String(p.seed),
    teams: String(p.teams),
    days: String(p.days),
    agentCount: String(p.agentCount),
    spotCount: String(p.spotCount),
    radius: String(p.radius),
  });
  return q.toString();
}

export function VisualizerApp() {
  const [replay, setReplay] = useState<MatchReplay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [params, setParams] = useState<GenParams>(DEFAULT_PARAMS);
  const [selectedTeam, setSelectedTeam] = useState<string>('');
  const [day, setDay] = useState(1);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const raf = useRef<number | null>(null);
  const lastT = useRef<number>(0);

  const load = useCallback((p: GenParams) => {
    setLoading(true);
    setError(null);
    fetch(`/api/replay?${buildQuery(p)}`)
      .then(async (r) => {
        if (!r.ok) {
          const body = await r.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${r.status}`);
        }
        return r.json();
      })
      .then((data: MatchReplay) => {
        setReplay(data);
        setSelectedTeam(data.teams[0] ?? '');
        setDay(1);
        setStep(0);
        setPlaying(false);
        setParams(p);
      })
      .catch((e) => setError(String(e.message ?? e)))
      .finally(() => setLoading(false));
  }, []);

  // 初回ロード。
  useEffect(() => { load(DEFAULT_PARAMS); }, [load]);

  const stepsPerDay = replay?.config.stepsPerDay ?? 1;

  // 再生アニメーション。
  useEffect(() => {
    if (!playing || !replay) return;
    const tick = (t: number) => {
      if (!lastT.current) lastT.current = t;
      const dt = (t - lastT.current) / 1000;
      lastT.current = t;
      setStep((s) => {
        const next = s + dt * 5 * speed; // 基準 5 step/秒。
        if (next >= stepsPerDay - 1) {
          setPlaying(false);
          return stepsPerDay - 1;
        }
        return next;
      });
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
      lastT.current = 0;
    };
  }, [playing, speed, replay, stepsPerDay]);

  const changeDay = (d: number) => {
    setDay(d);
    setStep(0);
    setPlaying(false);
  };

  const dayEntry = replay?.days[day - 1];
  const teamResult = dayEntry?.results[selectedTeam];
  const roadStates = dayEntry?.roadStates ?? {};
  const inventory = dayEntry?.inventoryStart[selectedTeam] ?? {};
  const agents = teamResult?.agents ?? [];

  return (
    <div className="app">
      <header className="app-header">
        <div className="title">
          <span className="bowl">🍜</span>
          <div>
            <h1>うどん収集 ビジュアライザ</h1>
            <p className="subtitle">讃岐うどん・巡回ビジュアライザ（Next.js / Vercel）</p>
          </div>
        </div>
        {replay && (
          <div className="team-switch">
            <span>チーム:</span>
            {replay.teams.map((t) => (
              <button
                key={t}
                className={`team-btn ${t === selectedTeam ? 'active' : ''}`}
                onClick={() => setSelectedTeam(t)}
              >
                {t}
              </button>
            ))}
          </div>
        )}
      </header>

      {error && (
        <div className="banner error-banner">
          リプレイ生成に失敗しました: <span className="mono">{error}</span>
        </div>
      )}

      <div className="layout">
        <main className="map-area">
          {replay ? (
            <>
              <HexMap
                config={replay.config}
                roadStates={roadStates}
                agents={agents}
                inventory={inventory}
                step={step}
              />
              <Controls
                days={replay.config.days}
                day={day}
                onDay={changeDay}
                playing={playing}
                onPlayToggle={() => {
                  if (!playing && step >= stepsPerDay - 1) setStep(0);
                  setPlaying((p) => !p);
                }}
                onStepBack={() => { setPlaying(false); setStep((s) => Math.max(0, Math.floor(s) - 1)); }}
                onStepFwd={() => { setPlaying(false); setStep((s) => Math.min(stepsPerDay - 1, Math.floor(s) + 1)); }}
                step={step}
                stepsPerDay={stepsPerDay}
                onScrub={(s) => { setPlaying(false); setStep(s); }}
                speed={speed}
                onSpeed={setSpeed}
              />
            </>
          ) : (
            <div className="hexmap-wrap placeholder">{loading ? '生成中…' : '準備中…'}</div>
          )}
        </main>

        <aside className="side">
          <Generator params={params} loading={loading} onGenerate={load} />
          {replay && (
            <>
              <Scoreboard
                replay={replay}
                selectedTeam={selectedTeam}
                onSelectTeam={setSelectedTeam}
                day={day}
                step={step}
                stepsPerDay={stepsPerDay}
              />
              <Legend replay={replay} />
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
