import { useMemo, useRef } from 'react';
import type { GameAnalysis } from '../lib/analysis';
import type { EngineResult } from '../lib/engine';
import { getTopMoves, useEvalVersion } from '../lib/evalStore';
import type { ParsedGame } from '../lib/pgn';
import { computeSharpness, type PrevMove, type Sharpness } from '../lib/sharpness';

export interface Decision {
  ply: number;
  mover: 'w' | 'b';
  sharp?: Sharpness;
  best?: string; // SAN
  played: string; // SAN
  /** played the best move, or something practically as good (< 2% win chance lost) */
  found: boolean;
  /** an only-move situation in which the player went wrong */
  missed: boolean;
  loss?: number;
}

/** Sharpness of every decision in the game (the position *before* each move), from the eval cache. */
export function useGameSharpness(game: ParsedGame | undefined, analysis: GameAnalysis): Decision[] {
  const v = useEvalVersion();
  return useMemo(() => {
    if (!game) return [];
    return game.plies.map((p, i) => {
      const top = getTopMoves(p.fenBefore);
      const prev = game.plies[i - 1];
      const sharp = top ? computeSharpness(p.fenBefore, top.lines, prev && { to: prev.to, capture: !!prev.captured }) : undefined;
      const loss = analysis.moves[i]?.loss;
      const bestUci = top?.lines[0]?.uci;
      const found = p.uci === bestUci || (loss != null && loss < 2);
      return {
        ply: p.ply,
        mover: p.color,
        sharp,
        best: sharp?.candidates[0]?.san,
        played: p.san,
        found,
        missed: !!sharp?.onlyMove && !sharp.obvious && !found && (loss ?? sharp.gap2 ?? 0) >= 5,
        loss,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, analysis, v]);
}

/**
 * Sharpness of the position on the board, from the live multi-PV search.
 * Lines are only compared once they all reached the same depth (mid-iteration they disagree),
 * so the last stable reading is kept while the engine deepens.
 */
export function useLiveSharpness(fen: string, engine: EngineResult | undefined, prev?: PrevMove): { sharp?: Sharpness; depth?: number; source: 'live' | 'cache' | 'none' } {
  const stable = useRef<{ fen: string; sharp: Sharpness; depth: number }>();
  const v = useEvalVersion();
  return useMemo(() => {
    const lines = engine?.fen === fen ? engine.lines : [];
    const d = lines[0]?.depth ?? 0;
    if (lines.length > 1 && d >= 10 && lines.every((l) => l.depth === d)) {
      const sharp = computeSharpness(fen, lines.map((l) => ({ uci: l.pv[0], cp: l.cp, mate: l.mate })), prev);
      if (sharp) stable.current = { fen, sharp, depth: d };
    } else if (lines.length === 1 && d >= 1) {
      const sharp = computeSharpness(fen, [{ uci: lines[0].pv[0], cp: lines[0].cp, mate: lines[0].mate }]);
      if (sharp) stable.current = { fen, sharp, depth: d }; // forced move
    }
    if (stable.current?.fen === fen) return { sharp: stable.current.sharp, depth: stable.current.depth, source: 'live' as const };
    const top = getTopMoves(fen);
    const cached = top ? computeSharpness(fen, top.lines, prev) : undefined;
    return cached ? { sharp: cached, depth: top!.depth, source: 'cache' as const } : { source: 'none' as const };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, engine, v]);
}
