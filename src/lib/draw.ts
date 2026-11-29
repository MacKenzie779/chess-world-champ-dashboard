import { evalToCp } from './analysis';
import type { Eval } from './pgn';
import type { PositionInsights } from './position';

/**
 * The heuristic "drawish" signals of a position, as short labels. One list for every panel that counts them,
 * so the at-a-glance count and the draw outlook always agree.
 */
export function drawSignals(pi: PositionInsights, repetition: number, ev?: Eval): string[] {
  const cp = evalToCp(ev);
  const signals: [boolean, string][] = [
    [pi.oppositeBishops, 'opposite bishops'],
    [pi.symmetricPawns, 'symmetrical pawns'],
    [pi.pawnsOnOneWing, 'pawns on one wing'],
    [pi.w.counts.q + pi.b.counts.q === 0, 'queens off'],
    [pi.pieceCount <= 12, 'few pieces'],
    [cp != null && Math.abs(cp) < 50, 'balanced eval'],
    [repetition >= 2, 'repetition'],
    [pi.halfmoveClock >= 40, '50-move counter'],
  ];
  return signals.filter(([on]) => on).map(([, label]) => label);
}
