export interface LineMove {
  uci: string;
  san: string;
  fen: string;
  from: string;
  to: string;
  captured: boolean;
  color: 'w' | 'b';
}

export interface Exploration {
  /** game ply the line branches from */
  basePly: number;
  baseFen: string;
  line: LineMove[];
  /** number of line moves currently shown (0 = branch point) */
  cursor: number;
  /** the board was following the live game when the line started – return to live on exit */
  followLive?: boolean;
}

interface Props {
  explore: Exploration;
  baseLabel: string;
  onCursor: (i: number) => void;
  onExit: () => void;
}

/** "Your line": the moves you've tried from a game position, with stepping and a way back to the game. */
export function ExploreBar({ explore, baseLabel, onCursor, onExit }: Props) {
  const [, turn, , , , full] = explore.baseFen.split(' ');
  let n = +full || 1;
  let white = turn === 'w';
  const items = explore.line.map((m, i) => {
    const label = white ? `${n}.${m.san}` : i === 0 ? `${n}…${m.san}` : m.san;
    if (!white) n++;
    white = !white;
    return { label, i: i + 1 };
  });
  return (
    <div className="explore">
      <div className="sec-head" style={{ marginBottom: 8 }}>
        <span className="sec-title">Your line</span>
        <span className="sec-meta">from {baseLabel}</span>
        <button className="ex-exit" onClick={onExit} title="Back to the game (Esc)">Back to game</button>
      </div>
      <div className="ex-line">
        <button className={`ex-move ${explore.cursor === 0 ? 'on' : ''}`} onClick={() => onCursor(0)} title="Branch point">◇</button>
        {items.map((it) => (
          <button key={it.i} className={`ex-move ${explore.cursor === it.i ? 'on' : ''}`} onClick={() => onCursor(it.i)}>{it.label}</button>
        ))}
      </div>
      <div className="tiny faint" style={{ marginTop: 8 }}>
        Move pieces to continue · <span className="kbd">←</span> <span className="kbd">→</span> step · <span className="kbd">Esc</span> back to the game
      </div>
    </div>
  );
}
