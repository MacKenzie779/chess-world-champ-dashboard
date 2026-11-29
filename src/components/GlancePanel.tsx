import { fmtDuration } from '../lib/analysis';
import type { ParsedGame } from '../lib/pgn';
import type { PositionInsights } from '../lib/position';
import { useBookDepth } from './OpeningPanel';

interface Props {
  game: ParsedGame;
  ply: number;
  insights: PositionInsights;
  names: { w: string; b: string };
  clocks: { w?: number; b?: number };
  drawPct?: number;
  /** active drawish signals (lib/draw) */
  drawSignals: string[];
}

const vs = (w?: number, b?: number) => (
  <span className="mono">{w ?? '–'}<span className="faint"> / </span>{b ?? '–'}</span>
);

/** Compact facts about the position on the board – the things you'd otherwise scroll down for. */
export function GlancePanel({ game, ply, insights: pi, names, clocks, drawPct, drawSignals }: Props) {
  const book = useBookDepth(game);
  const novelty = book.depth != null && !book.capped && book.depth < game.plies.length ? game.plies[book.depth] : undefined;
  const clockDiff = clocks.w != null && clocks.b != null ? clocks.w - clocks.b : undefined;
  const drawish = drawSignals.length;
  const passed = (s: PositionInsights['w']) => s.pawns.passed.length;

  const rows: [string, React.ReactNode, string?][] = [
    ['Clock edge', clockDiff == null || Math.abs(clockDiff) < 60 ? 'even' : <>{clockDiff > 0 ? names.w : names.b} <span className="mono">+{fmtDuration(Math.abs(clockDiff))}</span></>, 'Difference between the two clocks'],
    ['Theory', book.depth == null ? '…' : book.capped ? 'still in book' : novelty
      ? (ply >= novelty.ply ? <>left at <span className="mono">{novelty.moveNumber}{novelty.color === 'w' ? '.' : '…'}{novelty.san}</span></> : 'in book here')
      : 'known game', 'First move not found in the Lichess masters database'],
    ['Material', pi.materialDiff === 0 ? 'level' : <>{pi.materialDiff > 0 ? names.w : names.b} <span className="mono">+{Math.abs(pi.materialDiff)}</span></>],
    ['Phase', pi.phase.toLowerCase()],
    ['Mobility', vs(pi.w.mobility, pi.b.mobility), 'Legal moves for White / Black'],
    ['King pressure', vs(pi.w.king.zoneAttacks, pi.b.king.zoneAttacks), 'Enemy attacks on the squares around each king (White / Black)'],
    ['Pawn islands', vs(pi.w.pawns.islands, pi.b.pawns.islands), 'Fewer is healthier (White / Black)'],
    ['Passed pawns', vs(passed(pi.w), passed(pi.b)), 'White / Black'],
    ['Draw signals', <><span className={drawish >= 3 ? 'hot mono' : 'mono'}>{drawish}</span>{drawPct != null ? <span className="muted"> · engine {drawPct}%</span> : null}</>, drawish ? `Active: ${drawSignals.join(', ')} (details in Draw outlook below)` : 'None of: opposite bishops, symmetry, one-wing pawns, queens off, few pieces, balanced eval, repetition, 50-move counter'],
    ['Imbalance', pi.imbalances[0] ?? 'none'],
  ];

  return (
    <section className="sec">
      <div className="sec-head">
        <span className="sec-title">At a glance</span>
        <span className="sec-meta">{names.w} / {names.b}</span>
      </div>
      <div className="glance">
        {rows.map(([k, v, title]) => (
          <div className="gl-row" key={k} title={title}>
            <span className="k">{k}</span>
            <span className="v">{v}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
