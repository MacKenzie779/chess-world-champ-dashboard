import { useEffect, useRef } from 'react';
import { fmtDuration, JUDGEMENT_GLYPH, type GameAnalysis } from '../lib/analysis';
import type { Ply } from '../lib/pgn';

interface Props {
  plies: Ply[];
  current: number; // ply shown (0 = start)
  onSelect: (ply: number) => void;
  analysis: GameAnalysis;
  colorOf: (c: 'w' | 'b') => string;
}

/** Move list with time spent per move (bar in the mover's colour) and ?! / ? / ?? markers. */
export function MoveList({ plies, current, onSelect, analysis, colorOf }: Props) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const b = box.current;
    const el = b?.querySelector('.move-cell.active') as HTMLElement | null;
    if (!b) return;
    if (!el) { if (current >= plies.length) b.scrollTop = b.scrollHeight; return; }
    const top = el.offsetTop - b.offsetTop;
    if (top < b.scrollTop + 20 || top > b.scrollTop + b.clientHeight - 40) b.scrollTop = top - b.clientHeight / 2;
  }, [current, plies.length]);

  const maxSpent = Math.max(600, ...plies.map((p) => p.spent ?? 0));
  const rows: { n: number; w?: Ply; b?: Ply }[] = [];
  for (const p of plies) {
    if (p.color === 'w' || !rows.length || rows[rows.length - 1].n !== p.moveNumber) rows.push({ n: p.moveNumber });
    rows[rows.length - 1][p.color] = p;
  }

  const cell = (p?: Ply) => {
    if (!p) return <div />;
    const a = analysis.moves[p.ply - 1];
    const j = a?.judgement;
    return (
      <div
        className={`move-cell ${current === p.ply ? 'active' : ''} ${(p.spent ?? 0) >= 600 ? 'long' : ''}`}
        onClick={() => onSelect(p.ply)}
        style={{ ['--pc' as string]: colorOf(p.color) }}
        title={`${p.moveNumber}${p.color === 'w' ? '.' : '…'}${p.san}${p.spent != null ? ` · ${fmtDuration(p.spent)}` : ''}${a ? ` · accuracy ${a.accuracy.toFixed(0)}%` : ''}${j && JUDGEMENT_GLYPH[j] ? ` · ${j}` : ''}`}
      >
        <span className="san">{p.san}</span>
        {j && JUDGEMENT_GLYPH[j] && <span className={`glyph ${j}`}>{JUDGEMENT_GLYPH[j]}</span>}
        {p.spent != null && (
          <span className="spent">
            <span className="spent-bar" style={{ width: Math.max(2, Math.sqrt(p.spent / maxSpent) * 28) }} />
            {fmtDuration(p.spent)}
          </span>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="sec" style={{ paddingBottom: 8 }}>
        <div className="sec-head" style={{ marginBottom: 0 }}>
          <span className="sec-title">Moves</span>
          <span className="sec-meta">time per move · <span className="kbd">←</span> <span className="kbd">→</span></span>
        </div>
      </div>
      <div className="moves" ref={box}>
        {plies.length === 0 ? <div className="empty" style={{ padding: '0 10px' }}>No moves yet.</div> : rows.map((r) => (
          <div className="move-row" key={r.n}>
            <div className="move-no">{r.n}</div>
            {cell(r.w)}
            {cell(r.b)}
          </div>
        ))}
      </div>
    </>
  );
}
