import { useState } from 'react';
import { MATCH } from '../config';
import { evalWinPct, fmtClock, fmtDuration, formatEval, type GameAnalysis } from '../lib/analysis';
import type { Eval, Ply } from '../lib/pgn';
import type { Moment, Tone } from '../lib/story';
import type { Decision } from '../hooks/useSharpness';
import { useWidth } from './charts';

interface Props {
  plies: Ply[];
  evals: (Eval | undefined)[];
  analysis: GameAnalysis;
  decisions: Decision[];
  moments: Moment[];
  current: number;
  names: { w: string; b: string };
  colorOf: (c: 'w' | 'b') => string;
  onSelect: (ply: number) => void;
}

export const TONE_COLOR: Record<Tone, string> = {
  good: 'var(--good)',
  bad: 'var(--critical)',
  warn: 'var(--warning)',
  neutral: 'var(--muted)',
};

const GUTTER = 104;
const PAD_R = 14;
const MARK_ROW = 22;
const LANES = [
  { key: 'marks', h: MARK_ROW, label: '' },
  { key: 'eval', h: 78, label: 'Evaluation', hint: 'White ↑ · Black ↓' },
  { key: 'sharp', h: 54, label: 'Sharpness', hint: 'cost of 2nd-best move' },
  { key: 'time', h: 54, label: 'Time per move', hint: 'dashed = 10 min' },
  { key: 'clock', h: 70, label: 'Clocks', hint: 'remaining time' },
] as const;
const LANE_GAP = 12;

/**
 * Every per-move signal of the game on one shared move axis, so cause and effect line up:
 * a long think, a sharp position and an eval swing sit in the same column.
 */
export function GameTimeline({ plies, evals, analysis, decisions, moments, current, names, colorOf, onSelect }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = Math.max(plies.length, 40);
  const iw = width - GUTTER - PAD_R;
  const x = (ply: number) => GUTTER + (ply / n) * iw;
  const slot = iw / n;
  const bw = Math.max(1.5, Math.min(6, slot * 0.7));

  // key-moment markers: stack into rows when they would overlap
  const rowEnds: number[] = [];
  const numbered = moments.map((m, i) => {
    const px = x(m.ply);
    let row = rowEnds.findIndex((end) => px - end >= 20);
    if (row < 0) { row = rowEnds.length; rowEnds.push(px); } else rowEnds[row] = px;
    return { ...m, n: i + 1, row };
  });
  const markRows = Math.max(1, rowEnds.length);

  // lane geometry
  const heights: Record<string, number> = Object.fromEntries(LANES.map((l) => [l.key, l.key === 'marks' ? markRows * MARK_ROW : l.h]));
  const tops: Record<string, number> = {};
  let yy = 0;
  for (const l of LANES) { tops[l.key] = yy; yy += heights[l.key] + (l.key === 'marks' ? 6 : LANE_GAP); }
  const H = yy + 14;
  const lane = (k: string) => ({ h: heights[k] });
  const yIn = (k: string, frac: number) => tops[k] + (1 - frac) * lane(k).h;

  // evaluation
  const pts = evals.map((e, i) => ({ i, w: evalWinPct(e) })).filter((p): p is { i: number; w: number } => p.w != null && p.i <= plies.length);
  const evLine = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${yIn('eval', p.w / 100).toFixed(1)}`).join('');
  const evArea = pts.length ? `${evLine}L${x(pts[pts.length - 1].i)},${yIn('eval', 0)}L${x(pts[0].i)},${yIn('eval', 0)}Z` : '';

  // time + clocks
  const maxSpent = Math.max(600, ...plies.map((p) => p.spent ?? 0));
  const maxClock = Math.max(MATCH.tc.base, ...plies.map((p) => p.clock ?? 0));
  const clockPath = (c: 'w' | 'b') => {
    let d = `M${x(0)},${yIn('clock', MATCH.tc.base / maxClock)}`;
    for (const p of plies) if (p.color === c && p.clock != null) d += `L${x(p.ply)},${yIn('clock', p.clock / maxClock)}`;
    return d;
  };
  const clockAt = (c: 'w' | 'b', ply: number) => {
    let v: number | undefined = MATCH.tc.base;
    for (const p of plies) { if (p.ply > ply) break; if (p.color === c && p.clock != null) v = p.clock; }
    return v;
  };

  const tcPly = MATCH.tc.controlMove * 2;
  const hp = hover != null ? plies[hover - 1] : undefined;
  const hd = hover != null ? decisions[hover - 1] : undefined;
  const ha = hover != null ? analysis.moves[hover - 1] : undefined;

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const ply = Math.round(((e.clientX - r.left) / r.width) * n);
    setHover(ply >= 1 && ply <= plies.length ? ply : null);
  };

  return (
    <div className="chart timeline" ref={ref}>
      <svg width={width} height={H} role="img" aria-label="Game timeline: evaluation, sharpness, time per move and clocks">
        {/* lane labels */}
        {LANES.filter((l) => l.label).map((l) => (
          <g key={l.key}>
            <text x={0} y={tops[l.key] + 13} fontSize={12} fill="var(--text)">{l.label}</text>
            <text x={0} y={tops[l.key] + 28} fontSize={10.5} fill="var(--faint)">{'hint' in l ? l.hint : ''}</text>
            <line x1={GUTTER} x2={GUTTER + iw} y1={tops[l.key] + heights[l.key]} y2={tops[l.key] + heights[l.key]} stroke="var(--line)" />
          </g>
        ))}

        {/* move-40 control and current position, across all lanes */}
        {plies.length >= tcPly - 6 && <line x1={x(tcPly)} x2={x(tcPly)} y1={tops.eval} y2={H - 14} stroke="var(--muted)" strokeDasharray="3 3" opacity={0.8} />}
        <line x1={x(current)} x2={x(current)} y1={tops.eval} y2={H - 14} stroke="var(--sharp)" strokeWidth={1.5} />

        {/* evaluation */}
        <rect x={GUTTER} y={tops.eval} width={Math.max(0, x(plies.length) - GUTTER)} height={lane('eval').h} rx={3} fill="var(--eval-black)" />
        {evArea && <path d={evArea} fill="var(--eval-white)" />}
        <line x1={GUTTER} x2={GUTTER + iw} y1={yIn('eval', 0.5)} y2={yIn('eval', 0.5)} stroke="var(--faint)" strokeDasharray="2 3" />
        {analysis.moves.map((m) => {
          if (!m || (m.judgement !== 'mistake' && m.judgement !== 'blunder')) return null;
          const w = evalWinPct(evals[m.ply]);
          return w == null ? null : <circle key={m.ply} cx={x(m.ply)} cy={yIn('eval', w / 100)} r={4} fill={m.judgement === 'blunder' ? 'var(--critical)' : 'var(--serious)'} stroke="var(--panel)" strokeWidth={2} />;
        })}

        {/* sharpness */}
        {decisions.map((d) => {
          if (!d.sharp || d.sharp.level === 'forced') return null;
          const h = Math.max(1, (d.sharp.score / 100) * lane('sharp').h);
          return <rect key={d.ply} x={x(d.ply) - bw / 2} y={tops.sharp + lane('sharp').h - h} width={bw} height={h} rx={1} fill={colorOf(d.mover)} opacity={d.sharp.obvious ? 0.22 : 0.9} />;
        })}

        {/* time per move */}
        <line x1={GUTTER} x2={GUTTER + iw} y1={tops.time + lane('time').h * (1 - 600 / maxSpent)} y2={tops.time + lane('time').h * (1 - 600 / maxSpent)} stroke="var(--line-strong)" strokeDasharray="3 3" />
        {plies.map((p) => {
          if (p.spent == null) return null;
          const h = Math.max(1, (p.spent / maxSpent) * lane('time').h);
          return <rect key={p.ply} x={x(p.ply) - bw / 2} y={tops.time + lane('time').h - h} width={bw} height={h} rx={1} fill={colorOf(p.color)} opacity={0.9} />;
        })}

        {/* clocks */}
        {(['w', 'b'] as const).map((c) => <path key={c} d={clockPath(c)} fill="none" stroke={colorOf(c)} strokeWidth={2} strokeLinejoin="round" />)}

        {/* key-moment markers */}
        {numbered.map((m) => (
          <g key={`${m.kind}-${m.ply}-${m.n}`}>
            <line x1={x(m.ply)} x2={x(m.ply)} y1={tops.marks + m.row * MARK_ROW + 20} y2={tops.eval} stroke={TONE_COLOR[m.tone]} opacity={0.45} />
          </g>
        ))}

        {/* x axis */}
        <g className="axis">
          {Array.from({ length: Math.floor(n / 20) }, (_, k) => (k + 1) * 20).map((p) => (
            <text key={p} x={x(p)} y={H - 2} textAnchor="middle">{p / 2}</text>
          ))}
          <text x={GUTTER - 10} y={H - 2} textAnchor="end" fill="var(--faint)">move</text>
        </g>

        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={tops.eval} y2={H - 14} stroke="var(--muted)" />}
        <rect className="hit" x={GUTTER} y={tops.eval} width={iw} height={H - tops.eval - 14} onMouseMove={onMove} onMouseLeave={() => setHover(null)} onClick={() => hover != null && onSelect(hover)} />

        {/* markers last so they stay clickable above the hit area */}
        {numbered.map((m) => (
          <g key={`b-${m.kind}-${m.ply}-${m.n}`} className="tl-mark" onClick={() => onSelect(m.jump)} style={{ cursor: 'pointer' }}>
            <title>{`${m.n}. ${m.title}`}</title>
            <circle cx={x(m.ply)} cy={tops.marks + m.row * MARK_ROW + 10} r={9} fill="var(--panel)" stroke={TONE_COLOR[m.tone]} strokeWidth={1.5} />
            <text x={x(m.ply)} y={tops.marks + m.row * MARK_ROW + 13.5} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--text)" style={{ fontFamily: 'var(--mono)' }}>{m.n}</text>
          </g>
        ))}
      </svg>

      {hp && (
        <div className="tooltip" style={{ left: Math.min(Math.max(x(hover!), 110), width - 110), top: tops.eval }}>
          <div className="tt-title">{hp.moveNumber}{hp.color === 'w' ? '.' : '…'}{hp.san} <span className="faint">· {names[hp.color]}</span></div>
          <div className="tt-row">Eval <b>{formatEval(evals[hover!])}</b></div>
          {ha && ha.loss >= 2 && <div className="tt-row">Win chance lost <b className={`j-${ha.judgement}`}>−{ha.loss.toFixed(1)}%</b></div>}
          {hd?.sharp && hd.sharp.level !== 'forced' && <div className="tt-row">Sharpness <b>{Math.round(hd.sharp.score)}{hd.sharp.onlyMove && !hd.sharp.obvious ? ' · only move' : ''}</b></div>}
          {hp.spent != null && <div className="tt-row">Time spent <b>{fmtDuration(hp.spent)}</b></div>}
          <div className="tt-row"><span className="sw" style={{ background: colorOf('w') }} />{names.w} <b>{fmtClock(clockAt('w', hover!))}</b></div>
          <div className="tt-row"><span className="sw" style={{ background: colorOf('b') }} />{names.b} <b>{fmtClock(clockAt('b', hover!))}</b></div>
        </div>
      )}
    </div>
  );
}
