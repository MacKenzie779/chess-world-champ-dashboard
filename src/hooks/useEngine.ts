import { useEffect, useMemo, useRef, useState } from 'react';
import { ENGINE } from '../config';
import { Engine, type EngineResult } from '../lib/engine';
import { getEval, getTopMoves, putEval, putTopMoves, requestBackgroundEvals, useEvalVersion } from '../lib/evalStore';
import { START_FEN, type Eval, type ParsedGame } from '../lib/pgn';
import { Chess } from 'chess.js';

let liveEngine: Engine | null = null;
function getLiveEngine() {
  liveEngine ??= new Engine(64);
  return liveEngine;
}

/** Continuous multi-PV analysis of the given position (deepening, throttled to animation frames). */
export function useLiveAnalysis(fen: string | undefined, enabled: boolean): EngineResult | undefined {
  const [res, setRes] = useState<EngineResult>();
  const frame = useRef<number>();
  useEffect(() => {
    if (!fen || !enabled) {
      liveEngine?.stop();
      return;
    }
    const chess = new Chess(fen);
    if (chess.isGameOver()) {
      setRes(undefined);
      return;
    }
    let alive = true;
    setRes((r) => (r?.fen === fen ? r : undefined));
    const eng = getLiveEngine();
    void eng.ready.then(() =>
      eng.analyse(fen, {
        depth: ENGINE.liveDepth,
        multiPv: ENGINE.multiPv,
        onUpdate: (r) => {
          if (!alive) return;
          const l = r.lines[0];
          if (l && l.depth >= ENGINE.backgroundDepth) {
            putEval(fen, { cp: l.cp, mate: l.mate, depth: l.depth, source: 'engine' });
            // candidate moves are only comparable once every line reached the same depth
            if (r.lines.length > 1 && r.lines.every((x) => x.depth === l.depth))
              putTopMoves(fen, { depth: l.depth, lines: r.lines.map((x) => ({ uci: x.pv[0], cp: x.cp, mate: x.mate })) });
          }
          if (frame.current) cancelAnimationFrame(frame.current);
          frame.current = requestAnimationFrame(() => alive && setRes(r));
        },
      }),
    );
    return () => {
      alive = false;
      if (frame.current) cancelAnimationFrame(frame.current);
    };
  }, [fen, enabled]);
  return res?.fen === fen ? res : undefined;
}

/** Terminal positions get an exact evaluation without asking the engine. */
function terminalEval(fen: string): Eval | undefined {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { cp: c.turn() === 'w' ? -10000 : 10000, source: 'terminal' };
  if (c.isDraw() || c.isStalemate()) return { cp: 0, source: 'terminal' };
  return undefined;
}

/**
 * Evaluations for every position of a game: evals[0] = start position, evals[i] = after ply i.
 * Uses the broadcast's PGN [%eval] when present, otherwise the local cache / background engine.
 */
export function useGameEvals(game: ParsedGame | undefined, backgroundEnabled: boolean): (Eval | undefined)[] {
  const v = useEvalVersion();
  const evals = useMemo(() => {
    if (!game) return [];
    const out: (Eval | undefined)[] = [game.startFen === START_FEN ? { cp: 20, source: 'terminal' } : getEval(game.startFen)];
    for (const p of game.plies) {
      const t = terminalEval(p.fenAfter);
      const e = t ?? p.eval ?? getEval(p.fenAfter);
      // PGN mate scores for a mated position come as #0 sometimes – normalise
      out.push(e && e.mate === 0 && !t ? { cp: 0, source: e.source } : e);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, v]);

  useEffect(() => {
    if (!game || !backgroundEnabled) return;
    // every position needs an eval (graph, accuracy) and its top-2 moves (sharpness timeline)
    const all = [game.startFen, ...game.plies.map((p) => p.fenAfter)];
    const missing = all.filter((f) => !getTopMoves(f) && !new Chess(f).isGameOver());
    if (missing.length) requestBackgroundEvals(missing);
    // re-queue only when the game (or its move count) changes, not on every eval update
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, backgroundEnabled]);

  return evals;
}
