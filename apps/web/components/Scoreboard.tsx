'use client';
import type { MatchReplay } from '../lib/types';
import { seriesColor, teamColor } from '../lib/theme';

interface Props {
  replay: MatchReplay;
  selectedTeam: string;
  onSelectTeam: (t: string) => void;
  day: number; // 1-indexed
  step: number;
  stepsPerDay: number;
}

export function Scoreboard({ replay, selectedTeam, onSelectTeam, day, step, stepsPerDay }: Props) {
  const rankByTeam = new Map(replay.ranking.map((r) => [r.teamId, r.rank]));
  const scoreByTeam = new Map(replay.scores.map((s) => [s.teamId, s]));
  const allSeries = Array.from(new Set(replay.config.spots.map((s) => s.series))).sort((a, b) => a - b);

  // 選択チームの当日結果。
  const dayEntry = replay.days[day - 1];
  const dayResult = dayEntry?.results[selectedTeam];

  return (
    <div className="panel scoreboard">
      <h2>スコアボード</h2>
      <div className="daystep">
        Day <b>{day}</b> / {replay.config.days} ・ Step <b>{Math.min(Math.floor(step) + 1, stepsPerDay)}</b> / {stepsPerDay}
      </div>

      <table className="score-table">
        <thead>
          <tr>
            <th>順位</th>
            <th>チーム</th>
            <th title="獲得うどんの種類数">種類</th>
            <th title="各日の種類数の累計">累計</th>
            <th title="玉数の総和">玉数</th>
          </tr>
        </thead>
        <tbody>
          {replay.teams
            .slice()
            .sort((a, b) => (rankByTeam.get(a) ?? 99) - (rankByTeam.get(b) ?? 99))
            .map((t) => {
              const sc = scoreByTeam.get(t)!;
              const active = t === selectedTeam;
              const ti = replay.teams.indexOf(t);
              return (
                <tr
                  key={t}
                  className={active ? 'active' : ''}
                  onClick={() => onSelectTeam(t)}
                >
                  <td className="rank">{rankByTeam.get(t)}</td>
                  <td>
                    <span className="team-dot" style={{ background: teamColor(ti) }} />
                    {t}
                  </td>
                  <td>{sc.typeCount}</td>
                  <td>{sc.typeCountCumulative}</td>
                  <td>{sc.totalBalls}</td>
                </tr>
              );
            })}
        </tbody>
      </table>

      <h3>系列ごとの獲得玉数 — {selectedTeam}</h3>
      <div className="series-bars">
        {allSeries.map((s) => {
          const sc = scoreByTeam.get(selectedTeam)!;
          const balls = sc.ballsBySeries[s] ?? 0;
          const max = Math.max(1, ...allSeries.map((x) => sc.ballsBySeries[x] ?? 0));
          return (
            <div key={s} className="series-row">
              <span className="series-chip" style={{ background: seriesColor(s) }}>系{s}</span>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${(balls / max) * 100}%`, background: seriesColor(s) }} />
              </div>
              <span className="series-val">{balls}</span>
            </div>
          );
        })}
      </div>

      {dayResult && (
        <>
          <h3>本日 (Day {day}) の獲得 — {selectedTeam}</h3>
          <div className="today-collected">
            {allSeries.map((s) => {
              const v = dayResult.dayCollected[s] ?? 0;
              return (
                <span key={s} className="today-chip" style={{ borderColor: seriesColor(s), opacity: v ? 1 : 0.35 }}>
                  <span className="dot" style={{ background: seriesColor(s) }} />系{s}: {v}
                </span>
              );
            })}
          </div>
          <div className="today-type">本日の種類数: <b>{dayResult.dayTypeCount}</b></div>
        </>
      )}
    </div>
  );
}
