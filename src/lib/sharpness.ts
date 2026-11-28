import { Chess } from 'chess.js';
import { evalWinPct } from './analysis';

/** A candidate move with its evaluation (White POV), e.g. from a multi-PV engine search. */
export interface CandidateLine {
  uci: string;
  cp?: number;
  mate?: number;
}

export interface Candidate {
  uci: string;
  san: string;
  /** winning chances of the side to move after this move (0..100) */
  win: number;
  /** win% given up compared with the best move (≥ 0) */
  loss: number;
}

export type SharpLevel = 'forced' | 'calm' | 'moderate' | 'sharp' | 'critical';

export interface Sharpness {
  /** 0..100 – expected cost of missing the best move */
  score: number;
  level: SharpLevel;
  /** win% lost by the 2nd / 3rd best move */
  gap2?: number;
  gap3?: number;
  /** 2nd best move is already a mistake (≥ 10% win chance lost) */
  onlyMove: boolean;
  /** candidates within 3% of the best */
  playable: number;
  /** how many candidates were checked (and whether that's all legal moves) */
  checked: number;
  legalMoves: number;
  candidates: Candidate[];
  mover: 'w' | 'b';
  /** the best move is an obvious recapture: critical on paper, but no real decision for a GM */
  obvious?: 'recapture';
}

export const PLAYABLE_MARGIN = 3; // win%
export const ONLY_MOVE_GAP = 10; // win% – same as the "mistake" threshold

export const LEVEL_LABEL: Record<SharpLevel, string> = {
  forced: 'Forced',
  calm: 'Calm',
  moderate: 'Moderate',
  sharp: 'Sharp',
  critical: 'Razor-sharp',
};

/** Map the expected win% cost to a 0–100 score (saturating: 5% → 34, 10% → 57, 20% → 81). */
export function sharpScore(gap2: number, gap3 = gap2): number {
  const cost = 0.6 * gap2 + 0.4 * gap3;
  return 100 * (1 - Math.exp(-cost / 12));
}

export function levelOf(score: number): SharpLevel {
  if (score >= 65) return 'critical';
  if (score >= 40) return 'sharp';
  if (score >= 20) return 'moderate';
  return 'calm';
}

/** The previous move, used to recognise obvious recaptures. */
export interface PrevMove {
  to: string;
  capture: boolean;
}

export function computeSharpness(fen: string, lines: CandidateLine[], prev?: PrevMove): Sharpness | undefined {
  if (!lines.length) return undefined;
  const chess = new Chess(fen);
  const legalMoves = chess.moves().length;
  const mover = chess.turn();
  const pov = (l: CandidateLine) => {
    const w = evalWinPct({ cp: l.cp, mate: l.mate }) ?? 50;
    return mover === 'w' ? w : 100 - w;
  };
  const toSan = (uci: string) => {
    try {
      return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
    } catch {
      return uci;
    }
  };
  const wins = lines.map(pov);
  const best = wins[0];
  const candidates: Candidate[] = lines.map((l, i) => ({ uci: l.uci, san: toSan(l.uci), win: wins[i], loss: Math.max(0, best - wins[i]) }));

  if (legalMoves <= 1) {
    return { score: 0, level: 'forced', onlyMove: false, playable: 1, checked: 1, legalMoves, candidates, mover };
  }
  if (lines.length < 2) return undefined;
  const bestUci = candidates[0].uci;
  const bestIsCapture = !!new Chess(fen).moves({ verbose: true }).find((m) => m.from + m.to === bestUci.slice(0, 4))?.captured;
  const obvious = prev?.capture && bestIsCapture && bestUci.slice(2, 4) === prev.to ? ('recapture' as const) : undefined;
  const gap2 = candidates[1].loss;
  const gap3 = candidates[2]?.loss ?? gap2;
  const score = sharpScore(gap2, gap3);
  return {
    score,
    level: levelOf(score),
    gap2,
    gap3: candidates[2]?.loss,
    onlyMove: gap2 >= ONLY_MOVE_GAP,
    playable: candidates.filter((c) => c.loss <= PLAYABLE_MARGIN).length,
    checked: candidates.length,
    legalMoves,
    candidates,
    mover,
    obvious,
  };
}

/** Sharp *and* a genuine decision (not an obvious recapture or a forced move). */
export const isRealDecision = (s?: Sharpness) => !!s && s.level !== 'forced' && !s.obvious;

/** Tactical tension of the side to move: forcing options available right now. */
export function tension(fen: string): { captures: number; checks: number } {
  const moves = new Chess(fen).moves({ verbose: true });
  return {
    captures: moves.filter((m) => m.captured).length,
    checks: moves.filter((m) => m.san.includes('+') || m.san.includes('#')).length,
  };
}
