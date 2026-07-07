import { useEffect, useRef, useState } from 'react';
import type { MatchReplay } from './types';
import { HexMap } from './components/HexMap';
import { Controls } from './components/Controls';
import { Scoreboard } from './components/Scoreboard';
import { Legend } from './components/Legend';

export function App() {
  const [replay, setReplay] = useState<MatchReplay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<string>('');
  const [day, setDay] = useState(1);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const raf = useRef<number | null>(null);
  const lastT = useRef<number>(0);

  // リプレイ読み込み。
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}replay.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: MatchReplay) => {
        setReplay(data);
        setSelectedTeam(data.teams[0] ?? '');
      })
      .catch((e) => setError(String(e)));
  }, []);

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

  if (error) {
    return (
      <div className="app error-screen">
        <div className="error-box">
          <h1>リプレイの読み込みに失敗しました</h1>
          <p className="mono">{error}</p>
          <p>
            <code>public/replay.json</code> が見つからない可能性があります。<br />
            次のコマンドでフィクスチャを生成してください:
          </p>
          <pre>npx tsx apps/visualizer/scripts/gen-replay.ts</pre>
        </div>
      </div>
    );
  }

  if (!replay) {
    return <div className="app loading-screen">読み込み中…</div>;
  }

  const dayEntry = replay.days[day - 1];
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
            <p className="subtitle">讃岐うどん・巡回ビジュアライザ</p>
          </div>
        </div>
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
      </header>

      <div className="layout">
        <main className="map-area">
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
        </main>

        <aside className="side">
          <Scoreboard
            replay={replay}
            selectedTeam={selectedTeam}
            onSelectTeam={setSelectedTeam}
            day={day}
            step={step}
            stepsPerDay={stepsPerDay}
          />
          <Legend replay={replay} />
        </aside>
      </div>
    </div>
  );
}
