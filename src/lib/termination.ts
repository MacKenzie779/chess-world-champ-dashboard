import { Chess } from 'chess.js';
import { positionKey, type ParsedGame } from './pgn';

/**
 * How a finished game ended. Broadcast PGNs carry the result but rarely the reason, so it is
 * worked out from the final position, the clocks and repetitions; a guess is marked `inferred`.
 */
export interface GameEnd {
  result: '1-0' | '0-1' | '1/2-1/2';
  winner?: 'w' | 'b';
  /** e.g. "Checkmate", "Threefold repetition", "Draw agreed" */
  reason: string;
  /** short form for tight spots, e.g. "checkmate", "repetition" */
  short: string;
  inferred: boolean;
  moves: number;
}

export function gameEnd(game: ParsedGame | undefined): GameEnd | undefined {
  if (!game) return undefined;
  const result = game.result;
  if (result !== '1-0' && result !== '0-1' && result !== '1/2-1/2') return undefined;
  const winner = result === '1-0' ? 'w' : result === '0-1' ? 'b' : undefined;
  const plies = game.plies;
  const moves = Math.ceil(plies.length / 2);
  const finalFen = plies.length ? plies[plies.length - 1].fenAfter : game.startFen;
  const end = (reason: string, short: string, inferred = false): GameEnd => ({ result, winner, reason, short, inferred, moves });

  // an explicit termination from the PGN wins
  const term = (game.headers.Termination ?? '').toLowerCase();
  if (term.includes('time')) return end(winner ? 'Lost on time' : 'Draw (time forfeit, insufficient material)', 'time');
  if (term.includes('abandon')) return end('Abandoned', 'abandoned');

  let c: Chess;
  try { c = new Chess(finalFen); } catch { return end(winner ? 'Resignation' : 'Draw agreed', winner ? 'resignation' : 'agreement', true); }

  if (c.isCheckmate()) return end('Checkmate', 'checkmate');
  if (!winner) {
    if (c.isStalemate()) return end('Stalemate', 'stalemate');
    if (c.isInsufficientMaterial()) return end('Insufficient material', 'insufficient material');
    const keys = [game.startFen, ...plies.map((p) => p.fenAfter)].map(positionKey);
    const reps = keys.filter((k) => k === positionKey(finalFen)).length;
    if (reps >= 3) return end('Threefold repetition', 'repetition');
    if ((+finalFen.split(' ')[4] || 0) >= 100) return end('50-move rule', '50-move rule');
    if (reps === 2) return end('Draw agreed after a repetition', 'agreement', true);
    return end('Draw agreed', 'agreement', true);
  }

  // decisive without mate: the loser either resigned or ran out of time
  const loser = winner === 'w' ? 'b' : 'w';
  const lastLoser = [...plies].reverse().find((p) => p.color === loser && p.clock != null);
  if (lastLoser && lastLoser.clock! <= 1) return end('Lost on time', 'time', true);
  return end('Resignation', 'resignation', true);
}

export const RESULT_TEXT: Record<GameEnd['result'], string> = { '1-0': '1–0', '0-1': '0–1', '1/2-1/2': '½–½' };
