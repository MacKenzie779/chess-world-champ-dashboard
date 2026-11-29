import { Chess } from 'chess.js';
import { getTopMoves, type TopMoves } from './evalStore';
import type { ParsedGame } from './pgn';
import { evalWinPct } from './analysis';
import { PRESSURE_WINDOW } from './pressure';
import { sharpScore } from './sharpness';

/**
 * Excitement: how sharp a game has been, comparable across the games of the match.
 *
 * Every decision is scored like the sharpness metric, but from the engine's top *two* moves only (the background
 * analysis has two lines for every game, the live search five; using the same two everywhere keeps the games
 * comparable). Forced moves and obvious recaptures score 0. The excitement index is the average over the decisions;
 * sharp moments are decisions scoring ≥ 40; peak pressure is the highest pressure-meter reading during the game.
 */
export const SHARP_MOMENT = 40;
/** share of decisions that must be analysed before a game is compared */
const MIN_COVERAGE = 0.9;
const DECAY = 0.7;

export interface GameExcitement {
  /** decisions in the compared stretch */
  decisions: number;
  analysed: number;
  ready: boolean;
  /** average decision sharpness, 0..100 */
  index?: number;
  sharpMoments: number;
  peakPressure?: { value: number; mover: 'w' | 'b'; ply: number };
}

// decision scores are needed for every position of every game on each eval update: cache them per stored analysis
const memo = new Map<string, { top: TopMoves; score: number }>();

function decisionScore(fen: string, prev: { to: string; capture: boolean } | undefined): number | undefined {
  const top = getTopMoves(fen);
  if (!top) return undefined;
  const key = `${fen}|${prev?.capture ? prev.to : ''}`;
  const hit = memo.get(key);
  if (hit && hit.top === top) return hit.score;
  const chess = new Chess(fen);
  const moves = chess.moves({ verbose: true });
  let score: number;
  if (moves.length <= 1) score = 0;
  else if (top.lines.length < 2) return undefined;
  else {
    const [a, b] = top.lines;
    const best = a.uci;
    const recapture = !!prev?.capture && best.slice(2, 4) === prev.to && !!moves.find((m) => m.from + m.to === best.slice(0, 4))?.captured;
    const pov = (w: number | undefined) => (chess.turn() === 'w' ? (w ?? 50) : 100 - (w ?? 50));
    const gap2 = Math.max(0, pov(evalWinPct({ cp: a.cp, mate: a.mate })) - pov(evalWinPct({ cp: b.cp, mate: b.mate })));
    score = recapture ? 0 : sharpScore(gap2, gap2);
  }
  memo.set(key, { top, score });
  return score;
}

/** Excitement of the first `upto` decisions of a game (all of them when omitted). */
export function gameExcitement(game: ParsedGame, upto = game.plies.length): GameExcitement {
  const plies = game.plies.slice(0, upto);
  let sum = 0, analysed = 0, sharpMoments = 0;
  const recent: Record<'w' | 'b', number[]> = { w: [], b: [] };
  let peak: GameExcitement['peakPressure'];
  plies.forEach((p, i) => {
    const prev = game.plies[i - 1];
    const s = decisionScore(p.fenBefore, prev && { to: prev.to, capture: !!prev.captured });
    if (s == null) return;
    analysed++;
    sum += s;
    if (s >= SHARP_MOMENT) sharpMoments++;
    // the pressure meter's weighted average of this player's last decisions, at this moment
    const r = recent[p.color];
    r.unshift(s);
    r.length = Math.min(r.length, PRESSURE_WINDOW);
    if (r.length >= 2) {
      let num = 0, den = 0;
      r.forEach((x, k) => { num += DECAY ** k * x; den += DECAY ** k; });
      const v = num / den;
      if (!peak || v > peak.value) peak = { value: v, mover: p.color, ply: p.ply };
    }
  });
  const ready = plies.length > 0 && analysed >= plies.length * MIN_COVERAGE;
  return { decisions: plies.length, analysed, ready, index: analysed ? sum / analysed : undefined, sharpMoments, peakPressure: peak };
}
