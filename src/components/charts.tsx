import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { evalWinPct, formatEval } from '../lib/analysis';
import type { Eval, Ply } from '../lib/pgn';

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function Tooltip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return <div className="tooltip" style={{ left: x, top: y }}>{children}</div>;
}

const M = { l: 34, r: 12, t: 10, b: 22 };

/* ------------------------------------------------------------------------- match progression */
export function MatchChart({ progression, players, totalGames, target }: {
  progression: { game: number; scores: Record<string, number> }[];
  players: { key: string; short: string; color: string }[];
  totalGames: number;
  target: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 200;
  const iw = width - M.l - M.r - 70;
  const ih = H - M.t - M.b;
  const maxY = Math.ceil(target) + 0.5;
  const x = (g: number) => M.l + (g / totalGames) * iw;
  const y = (s: number) => M.t + (1 - s / maxY) * ih;
  const last = progression[progression.length - 1];
  const hp = hover != null ? progression.find((p) => p.game === hover) : undefined;
  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={H} role="img" aria-label="Match score progression">
        <g className="grid">
          {[0, 2, 4, 6].map((s) => <line key={s} x1={M.l} x2={M.l + iw} y1={y(s)} y2={y(s)} />)}
        </g>
        <line x1={M.l} x2={M.l + iw} y1={y(target)} y2={y(target)} stroke="var(--good)" strokeDasharray="4 3" />
        <text x={M.l + iw} y={y(target) - 4} textAnchor="end" fontSize={10.5} fill="var(--text-secondary)">{target} wins the match</text>
        {players.map((p, k) => {
          const d = progression.map((pt, i) => `${i ? 'L' : 'M'}${x(pt.game)},${y(pt.scores[p.key] ?? 0) + (k ? 1.5 : -1.5)}`).join('');
          const ly = y(last.scores[p.key] ?? 0) + (k ? 12 : -4);
          return (
            <g key={p.key}>
              <path d={d} fill="none" stroke={p.color} strokeWidth={2} strokeLinejoin="round" />
              {progression.map((pt) => <circle key={pt.game} cx={x(pt.game)} cy={y(pt.scores[p.key] ?? 0) + (k ? 1.5 : -1.5)} r={3} fill={p.color} />)}
              <text x={x(last.game) + 8} y={ly} fontSize={11.5} fill="var(--text-primary)">{p.short} {last.scores[p.key]}</text>
            </g>
          );
        })}
        <g className="axis">
          {[0, 2, 4, 6, 8].filter((s) => s <= maxY).map((s) => <text key={s} x={M.l - 6} y={y(s) + 4} textAnchor="end">{s}</text>)}
          {Array.from({ length: totalGames }, (_, i) => i + 1).map((g) => <text key={g} x={x(g)} y={H - 6} textAnchor="middle">{g}</text>)}
        </g>
        {progression.slice(1).map((pt) => (
          <rect key={pt.game} className="hit" x={x(pt.game) - iw / totalGames / 2} y={M.t} width={iw / totalGames} height={ih}
            onMouseEnter={() => setHover(pt.game)} onMouseLeave={() => setHover(null)} />
        ))}
      </svg>
      {hp && (
        <Tooltip x={x(hp.game)} y={M.t + 6}>
          <div className="tt-title">After game {hp.game}</div>
          {players.map((p) => <div className="tt-row" key={p.key}><span className="sw" style={{ background: p.color }} />{p.short} <b>{hp.scores[p.key]}</b></div>)}
        </Tooltip>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------- mini eval sparkline (stage) */
export function MiniEval({ plies, evals, current, onSelect }: { plies: Ply[]; evals: (Eval | undefined)[]; current: number; onSelect: (ply: number) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 54;
  const n = Math.max(plies.length, 40);
  const x = (i: number) => (i / n) * width;
  const y = (w: number) => (1 - w / 100) * H;
  const pts = evals.map((e, i) => ({ i, w: evalWinPct(e) })).filter((p): p is { i: number; w: number } => p.w != null && p.i <= plies.length);
  const line = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.w).toFixed(1)}`).join('');
  const area = pts.length ? `${line}L${x(pts[pts.length - 1].i)},${H}L${x(pts[0].i)},${H}Z` : '';
  const hp = hover != null && hover > 0 ? plies[hover - 1] : undefined;
  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={H} role="img" aria-label="Winning chances over the game">
        <rect x={0} y={0} width={x(plies.length)} height={H} rx={4} fill="var(--eval-black)" />
        {area && <path d={area} fill="var(--eval-white)" />}
        <line x1={0} x2={width} y1={H / 2} y2={H / 2} stroke="var(--faint)" strokeDasharray="2 3" />
        <line x1={x(current)} x2={x(current)} y1={0} y2={H} stroke="var(--sharp)" strokeWidth={2} />
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="var(--muted)" />}
        <rect className="hit" x={0} y={0} width={width} height={H}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const i = Math.round(((e.clientX - r.left) / r.width) * n);
            setHover(i >= 0 && i <= plies.length ? i : null);
          }}
          onMouseLeave={() => setHover(null)}
          onClick={() => hover != null && onSelect(hover)} />
      </svg>
      {hp && (
        <Tooltip x={Math.min(Math.max(x(hover!), 70), width - 70)} y={0}>
          <div className="tt-title">{hp.moveNumber}{hp.color === 'w' ? '.' : '…'}{hp.san}</div>
          <div className="tt-row">Eval <b>{formatEval(evals[hover!])}</b></div>
        </Tooltip>
      )}
    </div>
  );
}
