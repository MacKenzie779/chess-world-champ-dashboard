import type { PositionInsights, SideStats } from '../lib/position';

interface Row {
  label: string;
  title: string;
  w: number | undefined;
  b: number | undefined;
  higherIsBetter: boolean;
  fmt?: (v: number) => string;
}

export function PositionPanel({ insights: pi, whiteName, blackName }: { insights: PositionInsights; whiteName: string; blackName: string }) {
  const r = (label: string, title: string, f: (s: SideStats) => number | undefined, higherIsBetter = true): Row => ({
    label, title, w: f(pi.w), b: f(pi.b), higherIsBetter,
  });
  const rows: Row[] = [
    r('Material', 'Sum of piece values (P=1, N/B=3, R=5, Q=9)', (s) => s.material),
    r('Mobility', 'Number of legal moves available', (s) => s.mobility),
    r('Centre control', 'Attacks on d4, e4, d5, e5', (s) => s.center),
    r('Territory', 'Squares controlled by more of your pieces than the opponent\'s', (s) => s.territory),
    r('King-zone attacks', 'Enemy attacks on the squares around the king (lower = safer)', (s) => s.king.zoneAttacks, false),
    r('Pawn shield', 'Own pawns directly in front of the king', (s) => s.king.shield),
    r('Pawn islands', 'Groups of pawns separated by empty files (fewer = healthier)', (s) => s.pawns.islands, false),
    r('Passed pawns', 'Pawns with no enemy pawns in front on the same or adjacent files', (s) => s.pawns.passed.length),
    r('Isolated pawns', 'Pawns without friendly pawns on adjacent files', (s) => s.pawns.isolated.length, false),
    r('Doubled pawns', 'Files containing two or more of your pawns', (s) => s.pawns.doubled.length, false),
    r('Loose pieces', 'Pieces attacked and undefended, or attacked by a cheaper piece', (s) => s.hanging.length, false),
  ];

  const notes: string[] = [...pi.imbalances];
  for (const [c, s] of [['White', pi.w], ['Black', pi.b]] as const) {
    if (s.pawns.passed.length) notes.push(`${c} passed pawn${s.pawns.passed.length > 1 ? 's' : ''}: ${s.pawns.passed.join(', ')}`);
    if (s.hanging.length) notes.push(`${c} loose: ${s.hanging.join(', ')}`);
    if (s.king.square && !s.king.castled && pi.phase !== 'Endgame') notes.push(`${c} king still in the centre (${s.king.square})`);
  }

  return (
    <div className="card">
      <h2>
        Structure
        <span className="right">
          <span className="badge">{pi.phase}</span>
        </span>
      </h2>
      <div className="cmp" style={{ marginBottom: 6 }}>
        <div className="cmp-head" style={{ textAlign: 'right' }}>♔ {whiteName}</div>
        <div />
        <div className="cmp-head">♚ {blackName}</div>
      </div>
      <div className="cmp">
        {rows.map((row) => {
          const max = Math.max(1, row.w ?? 0, row.b ?? 0);
          const wBetter = row.w != null && row.b != null && row.w !== row.b && (row.w > row.b) === row.higherIsBetter;
          const bBetter = row.w != null && row.b != null && row.w !== row.b && !wBetter;
          return [
            <div className="lv" key={row.label + 'w'}>
              <span className={wBetter ? 'better' : 'muted'}>{row.w ?? '–'}</span>
              <span className="bar" style={{ width: `${((row.w ?? 0) / max) * 70}px` }} />
            </div>,
            <div className="lbl" key={row.label} title={row.title}>{row.label}</div>,
            <div className="rv" key={row.label + 'b'}>
              <span className="bar" style={{ width: `${((row.b ?? 0) / max) * 70}px` }} />
              <span className={bBetter ? 'better' : 'muted'}>{row.b ?? '–'}</span>
            </div>,
          ];
        })}
      </div>
      {notes.length > 0 && (
        <ul className="small muted" style={{ margin: '10px 0 0', paddingLeft: 18 }}>
          {notes.slice(0, 7).map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
      <div className="tiny faint" style={{ marginTop: 8 }}>Bold = better side for that metric. Hover a label for its definition.</div>
    </div>
  );
}
