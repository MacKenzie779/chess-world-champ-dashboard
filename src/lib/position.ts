import { Chess, type Square, type PieceSymbol, type Color } from 'chess.js';

const FILES = 'abcdefgh';
export const VALUES: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const ALL_SQUARES: Square[] = [];
for (let r = 8; r >= 1; r--) for (const f of FILES) ALL_SQUARES.push(`${f}${r}` as Square);

export interface PawnInfo {
  count: number;
  islands: number;
  doubled: string[]; // files
  isolated: Square[];
  passed: Square[];
}

export interface KingSafety {
  square?: Square;
  zoneAttacks: number; // enemy attacks on the king zone
  shield: number; // own pawns in front of the king
  openFiles: number; // half/fully open files adjacent to the king
  castled: boolean;
}

export interface SideStats {
  material: number;
  counts: Record<PieceSymbol, number>;
  mobility?: number;
  center: number;
  territory: number;
  pawns: PawnInfo;
  king: KingSafety;
  hanging: Square[];
  bishopSquareColors: ('light' | 'dark')[];
}

export interface Threat {
  attacker: Square;
  target: Square;
  by: Color;
}

export interface PositionInsights {
  w: SideStats;
  b: SideStats;
  phase: 'Opening' | 'Middlegame' | 'Endgame';
  nonPawnMaterial: number;
  pieceCount: number;
  materialDiff: number; // white minus black, pawn units
  imbalances: string[];
  /** white attackers minus black attackers per square */
  control: Record<string, number>;
  threats: Threat[];
  inCheck: boolean;
  checkmate: boolean;
  stalemate: boolean;
  insufficient: boolean;
  halfmoveClock: number;
  oppositeBishops: boolean;
  symmetricPawns: boolean;
  pawnsOnOneWing: boolean;
  turn: Color;
}

const sqColor = (sq: Square): 'light' | 'dark' =>
  (FILES.indexOf(sq[0]) + (+sq[1] - 1)) % 2 === 0 ? 'dark' : 'light';

function countMobility(fen: string, color: Color): number | undefined {
  const parts = fen.split(' ');
  if (parts[1] === color) return new Chess(fen).moves().length;
  parts[1] = color;
  parts[3] = '-';
  try {
    const c = new Chess(parts.join(' '), { skipValidation: true });
    return c.moves().length;
  } catch {
    return undefined;
  }
}

function pawnInfo(pawns: Square[], enemyPawns: Square[], color: Color): PawnInfo {
  const byFile = new Map<number, number[]>();
  for (const p of pawns) {
    const f = FILES.indexOf(p[0]);
    byFile.set(f, [...(byFile.get(f) ?? []), +p[1]]);
  }
  let islands = 0;
  let prev = false;
  for (let f = 0; f < 8; f++) {
    const has = byFile.has(f);
    if (has && !prev) islands++;
    prev = has;
  }
  const doubled = [...byFile.entries()].filter(([, rs]) => rs.length > 1).map(([f]) => FILES[f]);
  const isolated = pawns.filter((p) => {
    const f = FILES.indexOf(p[0]);
    return !byFile.has(f - 1) && !byFile.has(f + 1);
  });
  const passed = pawns.filter((p) => {
    const f = FILES.indexOf(p[0]);
    const r = +p[1];
    return !enemyPawns.some((e) => {
      const ef = FILES.indexOf(e[0]);
      const er = +e[1];
      return Math.abs(ef - f) <= 1 && (color === 'w' ? er > r : er < r);
    });
  });
  return { count: pawns.length, islands, doubled, isolated, passed };
}

export function analysePosition(fen: string): PositionInsights {
  const chess = new Chess(fen);
  const board = chess.board();
  const pieces: { sq: Square; type: PieceSymbol; color: Color }[] = [];
  for (const row of board) for (const p of row) if (p) pieces.push({ sq: p.square, type: p.type, color: p.color });

  const empty = (): Record<PieceSymbol, number> => ({ p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 });
  const counts = { w: empty(), b: empty() };
  for (const p of pieces) counts[p.color][p.type]++;
  const material = (c: Color) => Object.entries(counts[c]).reduce((s, [t, n]) => s + VALUES[t as PieceSymbol] * n, 0);
  const npm = (c: Color) => material(c) - counts[c].p;

  // attack maps
  const control: Record<string, number> = {};
  const att: Record<Color, Record<string, Square[]>> = { w: {}, b: {} };
  for (const sq of ALL_SQUARES) {
    att.w[sq] = chess.attackers(sq, 'w');
    att.b[sq] = chess.attackers(sq, 'b');
    control[sq] = att.w[sq].length - att.b[sq].length;
  }
  const pieceAt = new Map(pieces.map((p) => [p.sq, p]));

  const CENTER: Square[] = ['d4', 'e4', 'd5', 'e5'];
  const threats: Threat[] = [];
  const hanging: Record<Color, Square[]> = { w: [], b: [] };
  for (const p of pieces) {
    if (p.type === 'k') continue;
    const enemy: Color = p.color === 'w' ? 'b' : 'w';
    const attackers = att[enemy][p.sq];
    if (!attackers.length) continue;
    const defenders = att[p.color][p.sq];
    const cheapest = attackers
      .map((a) => ({ a, v: VALUES[pieceAt.get(a)!.type] || 100 }))
      .sort((x, y) => x.v - y.v)[0];
    const underDefended = defenders.length === 0;
    const attackedByLesser = cheapest.v < VALUES[p.type];
    if (underDefended || attackedByLesser) {
      hanging[p.color].push(p.sq);
      threats.push({ attacker: cheapest.a, target: p.sq, by: enemy });
    }
  }

  const side = (c: Color): SideStats => {
    const enemy: Color = c === 'w' ? 'b' : 'w';
    const own = pieces.filter((p) => p.color === c);
    const pawns = own.filter((p) => p.type === 'p').map((p) => p.sq);
    const enemyPawns = pieces.filter((p) => p.color === enemy && p.type === 'p').map((p) => p.sq);
    const k = own.find((p) => p.type === 'k')?.sq;
    let king: KingSafety = { zoneAttacks: 0, shield: 0, openFiles: 0, castled: false };
    if (k) {
      const kf = FILES.indexOf(k[0]);
      const kr = +k[1];
      let zoneAttacks = 0;
      for (let df = -1; df <= 1; df++)
        for (let dr = -1; dr <= 1; dr++) {
          const f = kf + df, r = kr + dr;
          if (f < 0 || f > 7 || r < 1 || r > 8) continue;
          zoneAttacks += att[enemy][`${FILES[f]}${r}`].length;
        }
      const dir = c === 'w' ? 1 : -1;
      let shield = 0;
      let openFiles = 0;
      for (let df = -1; df <= 1; df++) {
        const f = kf + df;
        if (f < 0 || f > 7) continue;
        if (!pawns.some((p) => FILES.indexOf(p[0]) === f)) openFiles++;
        for (let s = 1; s <= 2; s++) {
          const sq = `${FILES[f]}${kr + dir * s}` as Square;
          const pc = pieceAt.get(sq);
          if (pc && pc.type === 'p' && pc.color === c) shield++;
        }
      }
      const backRank = c === 'w' ? 1 : 8;
      king = { square: k, zoneAttacks, shield, openFiles, castled: kr === backRank && (kf >= 6 || kf <= 2) };
    }
    return {
      material: material(c),
      counts: counts[c],
      mobility: countMobility(fen, c),
      center: CENTER.reduce((s, sq) => s + att[c][sq].length, 0),
      territory: ALL_SQUARES.filter((sq) => (c === 'w' ? control[sq] > 0 : control[sq] < 0)).length,
      pawns: pawnInfo(pawns, enemyPawns, c),
      king,
      hanging: hanging[c],
      bishopSquareColors: own.filter((p) => p.type === 'b').map((p) => sqColor(p.sq)),
    };
  };

  const w = side('w');
  const b = side('b');
  const nonPawnMaterial = npm('w') + npm('b');
  const fullmove = +fen.split(' ')[5] || 1;
  const phase: PositionInsights['phase'] =
    nonPawnMaterial <= 26 || (counts.w.q + counts.b.q === 0 && nonPawnMaterial <= 32)
      ? 'Endgame'
      : fullmove <= 14 && nonPawnMaterial >= 54
        ? 'Opening'
        : 'Middlegame';

  const imbalances: string[] = [];
  const diff = w.material - b.material;
  const name = (c: Color) => (c === 'w' ? 'White' : 'Black');
  for (const c of ['w', 'b'] as Color[]) {
    const o: Color = c === 'w' ? 'b' : 'w';
    if (counts[c].b >= 2 && counts[o].b < 2) imbalances.push(`${name(c)} has the bishop pair`);
    const minors = (x: Color) => counts[x].n + counts[x].b;
    if (counts[c].r > counts[o].r && minors(o) > minors(c)) imbalances.push(`${name(c)} up the exchange (rook vs minor)`);
    if (counts[c].q > counts[o].q && counts[o].r + minors(o) > counts[c].r + minors(c)) imbalances.push(`${name(c)} has queen vs pieces`);
    if (counts[c].p > counts[o].p) imbalances.push(`${name(c)} +${counts[c].p - counts[o].p} pawn${counts[c].p - counts[o].p > 1 ? 's' : ''}`);
  }
  const oppositeBishops =
    w.bishopSquareColors.length === 1 && b.bishopSquareColors.length === 1 && w.bishopSquareColors[0] !== b.bishopSquareColors[0];
  if (oppositeBishops) imbalances.push('Opposite-coloured bishops');

  const files = (c: Color) =>
    pieces.filter((p) => p.color === c && p.type === 'p').map((p) => p.sq[0]).sort().join('');
  const symmetricPawns = files('w') === files('b') && files('w').length > 0;
  const allPawnFiles = pieces.filter((p) => p.type === 'p').map((p) => FILES.indexOf(p.sq[0]));
  const pawnsOnOneWing = allPawnFiles.length > 0 && (allPawnFiles.every((f) => f >= 4) || allPawnFiles.every((f) => f <= 3));

  return {
    w,
    b,
    phase,
    nonPawnMaterial,
    pieceCount: pieces.length,
    materialDiff: diff,
    imbalances,
    control,
    threats,
    inCheck: chess.inCheck(),
    checkmate: chess.isCheckmate(),
    stalemate: chess.isStalemate(),
    insufficient: chess.isInsufficientMaterial(),
    halfmoveClock: +fen.split(' ')[4] || 0,
    oppositeBishops,
    symmetricPawns,
    pawnsOnOneWing,
    turn: chess.turn(),
  };
}

/** Captured-material summary relative to the starting set. */
export function capturedPieces(fen: string): Record<Color, PieceSymbol[]> {
  const start: Record<PieceSymbol, number> = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 };
  const board = fen.split(' ')[0];
  const have = { w: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 } } as Record<Color, Record<PieceSymbol, number>>;
  for (const ch of board) {
    if (!/[pnbrqk]/i.test(ch)) continue;
    const color: Color = ch === ch.toUpperCase() ? 'w' : 'b';
    have[color][ch.toLowerCase() as PieceSymbol]++;
  }
  // pieces *lost* by each colour (promotions can make this negative → clamp)
  const lost = (c: Color) =>
    (['q', 'r', 'b', 'n', 'p'] as PieceSymbol[]).flatMap((t) => Array(Math.max(0, start[t] - have[c][t])).fill(t));
  return { w: lost('w'), b: lost('b') };
}

export function materialBalance(fen: string): number {
  const board = fen.split(' ')[0];
  let s = 0;
  for (const ch of board) {
    const t = ch.toLowerCase() as PieceSymbol;
    if (!(t in VALUES)) continue;
    s += (ch === ch.toUpperCase() ? 1 : -1) * VALUES[t];
  }
  return s;
}
