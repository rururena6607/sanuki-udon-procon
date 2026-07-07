'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import type { AgentDayResult, MatchConfig, RoadState } from '@udon/engine';
import { hexKey } from '@udon/engine';
import { hexToPixel, hexCorners, lerp } from '../lib/hexUtils';
import { TERRAIN_COLORS, ROAD_COLORS, AGENT_COLORS, seriesColor } from '../lib/theme';

interface Props {
  config: MatchConfig;
  roadStates: Record<string, RoadState>;
  agents: AgentDayResult[];
  inventory: Record<number, number>;
  /** 連続ステップ値 (0 .. stepsPerDay-1)。補間に使う。 */
  step: number;
}

const HEX_SIZE = 26;

export function HexMap({ config, roadStates, agents, inventory, step }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ scale: 1, ox: 0, oy: 0 });
  const [fitted, setFitted] = useState(false);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  // 初期フィット。
  useEffect(() => {
    if (fitted || !wrapRef.current) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const c of config.cells) {
      const p = hexToPixel(c.coord, HEX_SIZE);
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    const w = wrapRef.current.clientWidth;
    const h = wrapRef.current.clientHeight;
    const bw = maxX - minX + HEX_SIZE * 3;
    const bh = maxY - minY + HEX_SIZE * 3;
    const scale = Math.min(w / bw, h / bh);
    setView({
      scale,
      ox: w / 2 - ((minX + maxX) / 2) * scale,
      oy: h / 2 - ((minY + maxY) / 2) * scale,
    });
    setFitted(true);
  }, [config, fitted]);

  // config が変わったら再フィット。
  useEffect(() => { setFitted(false); }, [config]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const dpr = window.devicePixelRatio || 1;
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(view.ox, view.oy);
    ctx.scale(view.scale, view.scale);

    // --- セル描画 ---
    for (const cell of config.cells) {
      const { x, y } = hexToPixel(cell.coord, HEX_SIZE);
      const corners = hexCorners(x, y, HEX_SIZE - 0.6);
      ctx.beginPath();
      corners.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.closePath();

      let fill = TERRAIN_COLORS[cell.terrain];
      if (cell.terrain === 'road') {
        fill = ROAD_COLORS[roadStates[hexKey(cell.coord)] ?? 'smooth'];
      }
      ctx.fillStyle = fill;
      ctx.fill();

      // 池: 斜線ハッチで進入不可を強調。
      if (cell.terrain === 'pond') {
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 1.4;
        for (let d = -HEX_SIZE * 2; d < HEX_SIZE * 2; d += 6) {
          ctx.beginPath();
          ctx.moveTo(x + d, y - HEX_SIZE);
          ctx.lineTo(x + d + HEX_SIZE * 2, y + HEX_SIZE);
          ctx.stroke();
        }
        ctx.restore();
      }
      // 山地: 上向き三角の陰影。
      if (cell.terrain === 'mountain') {
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.beginPath();
        ctx.moveTo(x, y - HEX_SIZE * 0.5);
        ctx.lineTo(x + HEX_SIZE * 0.42, y + HEX_SIZE * 0.32);
        ctx.lineTo(x - HEX_SIZE * 0.42, y + HEX_SIZE * 0.32);
        ctx.closePath();
        ctx.fill();
      }

      ctx.strokeStyle = 'rgba(60,50,40,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // --- スポット描画（丼アイコン + 系列色 + 在庫数） ---
    for (const spot of config.spots) {
      const { x, y } = hexToPixel(spot.coord, HEX_SIZE);
      const col = seriesColor(spot.series);
      const r = HEX_SIZE * 0.5;
      // 丼（半円 + 縁）。
      ctx.beginPath();
      ctx.arc(x, y + 1, r, 0, Math.PI, false);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();
      // 縁のライン。
      ctx.beginPath();
      ctx.moveTo(x - r - 2, y + 1);
      ctx.lineTo(x + r + 2, y + 1);
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.stroke();
      // 湯気（麺のイメージ）。
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x - 4, y - 2);
      ctx.quadraticCurveTo(x - 7, y - 7, x - 3, y - 11);
      ctx.moveTo(x + 4, y - 2);
      ctx.quadraticCurveTo(x + 7, y - 7, x + 3, y - 11);
      ctx.stroke();
      // 在庫数（開始在庫）。
      const inv = inventory[spot.id] ?? spot.maxInventory;
      ctx.fillStyle = '#2b2118';
      ctx.font = `bold ${HEX_SIZE * 0.5}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(inv), x, y + r * 0.55);
      // 系列ラベル。
      ctx.fillStyle = 'rgba(43,33,24,0.75)';
      ctx.font = `${HEX_SIZE * 0.34}px system-ui, sans-serif`;
      ctx.fillText(`系${spot.series}`, x, y - HEX_SIZE * 0.62);
    }

    // --- エージェント描画 ---
    const last = config.stepsPerDay - 1;
    const idx = Math.min(Math.floor(step), last);
    const frac = Math.min(1, step - idx);
    for (const ag of agents) {
      const p0 = ag.path[idx] ?? ag.path[ag.path.length - 1];
      const p1 = ag.path[Math.min(idx + 1, last)] ?? p0;
      if (!p0) continue;
      const a = hexToPixel(p0, HEX_SIZE);
      const b = hexToPixel(p1, HEX_SIZE);
      const x = lerp(a.x, b.x, frac);
      const y = lerp(a.y, b.y, frac);
      const col = AGENT_COLORS[ag.type];

      // 軌跡（薄く）。
      ctx.strokeStyle = ag.type === 'patrol' ? 'rgba(47,111,159,0.28)' : 'rgba(224,138,60,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      let started = false;
      for (let s = 0; s <= idx; s++) {
        const cell = ag.path[s];
        if (!cell) continue;
        const pp = hexToPixel(cell, HEX_SIZE);
        if (!started) { ctx.moveTo(pp.x, pp.y); started = true; }
        else ctx.lineTo(pp.x, pp.y);
      }
      ctx.stroke();

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 4;
      if (ag.type === 'patrol') {
        ctx.beginPath();
        ctx.arc(x, y, HEX_SIZE * 0.36, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
      } else {
        const s = HEX_SIZE * 0.32;
        ctx.fillStyle = col;
        ctx.fillRect(x - s, y - s, s * 2, s * 2);
      }
      ctx.restore();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      if (ag.type === 'patrol') {
        ctx.beginPath();
        ctx.arc(x, y, HEX_SIZE * 0.36, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const s = HEX_SIZE * 0.32;
        ctx.strokeRect(x - s, y - s, s * 2, s * 2);
      }
      // エージェントID。
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${HEX_SIZE * 0.34}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(ag.agentId), x, y);
    }

    ctx.restore();
  }, [config, roadStates, agents, inventory, step, view]);

  useEffect(() => { draw(); }, [draw]);

  // リサイズ対応。
  useEffect(() => {
    const onResize = () => draw();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [draw]);

  // ホイールズーム。
  const onWheel = (e: React.WheelEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    setView((v) => {
      const scale = Math.max(0.3, Math.min(4, v.scale * factor));
      const k = scale / v.scale;
      return { scale, ox: mx - (mx - v.ox) * k, oy: my - (my - v.oy) * k };
    });
  };

  const onDown = (e: React.MouseEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy };
  };
  const onMove = (e: React.MouseEvent) => {
    if (!drag.current) return;
    setView((v) => ({
      ...v,
      ox: drag.current!.ox + (e.clientX - drag.current!.x),
      oy: drag.current!.oy + (e.clientY - drag.current!.y),
    }));
  };
  const onUp = () => { drag.current = null; };

  return (
    <div ref={wrapRef} className="hexmap-wrap">
      <canvas
        ref={canvasRef}
        onWheel={onWheel}
        onMouseDown={onDown}
        onMouseMove={onMove}
        onMouseUp={onUp}
        onMouseLeave={onUp}
      />
      <div className="hexmap-hint">ホイール=拡大縮小 / ドラッグ=移動</div>
    </div>
  );
}
