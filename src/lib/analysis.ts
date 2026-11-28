import type { Eval, Ply } from './pgn';

/** Centipawns from White's POV, with mates mapped to large values. */
export function evalToCp(e: Eval | undefined): number | undefined {
  if (!e) return undefined;
  if (e.mate != null) {
    if (e.mate === 0) return 0;
    return e.mate > 0 ? 10000 - e.mate * 10 : -10000 - e.mate * 10;
  }
  return e.cp;
}

/** Lichess win-probability model: White's winning chances in percent (0..100). */
export function winPctFromCp(cp: number): number {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

export function evalWinPct(e: Eval | undefined): number | undefined {
  if (!e) return undefined;
  if (e.mate != null) return e.mate > 0 ? 100 : e.mate < 0 ? 0 : 50;
  return winPctFromCp(e.cp ?? 0);
}

export function formatEval(e: Eval | undefined): string {
  if (!e) return '…';
  if (e.source === 'terminal' && Math.abs(e.cp ?? 0) >= 10000) return e.cp! > 0 ? '1-0 #' : '0-1 #';
  if (e.mate != null) return e.mate === 0 ? '#' : `${e.mate > 0 ? '+' : '-'}M${Math.abs(e.mate)}`;
  const v = (e.cp ?? 0) / 100;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`;
}

export type Judgement = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export interface MoveAnalysis {
  ply: number;
  color: 'w' | 'b';
  /** mover's win% before and after */
  winBefore: number;
  winAfter: number;
  /** win% lost by the mover (≥0) */
  loss: number;
  accuracy: number;
  /** centipawn loss (capped at 1000) */
  cpl: number;
  judgement: Judgement;
}

export interface GameAnalysis {
  moves: (MoveAnalysis | undefined)[]; // index = ply-1
  accuracy: { w?: number; b?: number };
  acpl: { w?: number; b?: number };
  counts: Record<'w' | 'b', Record<Judgement, number>>;
  /** biggest swings (by absolute win% change), ply numbers */
  critical: number[];
  coverage: number;
}

export function judge(loss: number): Judgement {
  if (loss >= 15) return 'blunder';
  if (loss >= 10) return 'mistake';
  if (loss >= 5) return 'inaccuracy';
  if (loss >= 2) return 'good';
  return 'best';
}

export const JUDGEMENT_GLYPH: Record<Judgement, string> = {
  best: '',
  good: '',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
};

/**
 * Per-move and per-game statistics from a sequence of evaluations.
 * `evals[i]` = evaluation of the position after ply i (evals[0] = start position).
 */
export function analyseGame(plies: Ply[], evals: (Eval | undefined)[]): GameAnalysis {
  const moves: (MoveAnalysis | undefined)[] = [];
  const counts = {
    w: { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
    b: { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
  };
  const cpls: Record<'w' | 'b', number[]> = { w: [], b: [] };
  let covered = 0;
  for (let i = 0; i < plies.length; i++) {
    const p = plies[i];
    const before = evals[i];
    const after = evals[i + 1];
    if (!before || !after) { moves.push(undefined); continue; }
    covered++;
    const wb = evalWinPct(before)!;
    const wa = evalWinPct(after)!;
    const winBefore = p.color === 'w' ? wb : 100 - wb;
    const winAfter = p.color === 'w' ? wa : 100 - wa;
    const loss = Math.max(0, winBefore - winAfter);
    const accuracy = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
    const cb = Math.max(-1000, Math.min(1000, evalToCp(before)!));
    const ca = Math.max(-1000, Math.min(1000, evalToCp(after)!));
    const cpl = Math.max(0, p.color === 'w' ? cb - ca : ca - cb);
    const judgement = judge(loss);
    counts[p.color][judgement]++;
    cpls[p.color].push(cpl);
    moves.push({ ply: p.ply, color: p.color, winBefore, winAfter, loss, accuracy, cpl, judgement });
  }

  const accuracy = { w: gameAccuracy(moves, evals, 'w'), b: gameAccuracy(moves, evals, 'b') };
  const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : undefined);
  const acpl = { w: avg(cpls.w), b: avg(cpls.b) };

  const swings = moves
    .filter((m): m is MoveAnalysis => !!m)
    .map((m) => ({ ply: m.ply, d: Math.abs(m.winBefore - m.winAfter) }))
    .filter((s) => s.d >= 8)
    .sort((a, b) => b.d - a.d)
    .slice(0, 5)
    .map((s) => s.ply)
    .sort((a, b) => a - b);

  return { moves, accuracy, acpl, counts, critical: swings, coverage: plies.length ? covered / plies.length : 0 };
}

/** Lichess-style game accuracy: mean of volatility-weighted mean and harmonic mean of move accuracies. */
function gameAccuracy(moves: (MoveAnalysis | undefined)[], evals: (Eval | undefined)[], color: 'w' | 'b'): number | undefined {
  const wins = evals.map((e) => evalWinPct(e));
  if (wins.some((w) => w == null) || moves.length < 2) {
    // fall back to simple mean over the analysed moves
    const xs = moves.filter((m) => m && m.color === color).map((m) => m!.accuracy);
    return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined;
  }
  const n = wins.length;
  const windowSize = Math.max(2, Math.min(8, Math.floor(n / 10)));
  const weights: number[] = [];
  for (let i = 0; i < moves.length; i++) {
    const start = Math.max(0, Math.min(i, n - windowSize));
    const slice = wins.slice(start, start + windowSize) as number[];
    const mean = slice.reduce((s, x) => s + x, 0) / slice.length;
    const sd = Math.sqrt(slice.reduce((s, x) => s + (x - mean) ** 2, 0) / slice.length);
    weights.push(Math.max(0.5, Math.min(12, sd)));
  }
  let wsum = 0, wtot = 0, hsum = 0, hn = 0;
  moves.forEach((m, i) => {
    if (!m || m.color !== color) return;
    wsum += m.accuracy * weights[i];
    wtot += weights[i];
    hsum += 1 / Math.max(m.accuracy, 1);
    hn++;
  });
  if (!hn) return undefined;
  return (wsum / wtot + hn / hsum) / 2;
}

export function fmtClock(sec: number | undefined, showHours = true): string {
  if (sec == null || !isFinite(sec)) return '–:––';
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (h > 0 || showHours) return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  return `${m}:${String(ss).padStart(2, '0')}`;
}

export function fmtDuration(sec: number | undefined): string {
  if (sec == null) return '–';
  const s = Math.round(sec);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m${s % 60 ? ` ${String(s % 60).padStart(2, '0')}s` : ''}`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}
