import { useEffect, useMemo } from 'react';
import { requestIdleEvals, useBgProgress, useEvalVersion, useIdleProgress } from '../lib/evalStore';
import { gameExcitement, type GameExcitement } from '../lib/excitement';
import type { MatchGame } from '../lib/match';

export interface ExcitementRow {
  game: MatchGame;
  exc: GameExcitement;
  /** compared over the whole game (it is shorter than the cut, or no cut) */
  whole: boolean;
}

export interface MatchExcitement {
  rows: ExcitementRow[];
  current?: ExcitementRow;
  /** 1-based rank of the current game among the analysed games */
  rank?: number;
  ranked: number;
  /** decisions compared (undefined = whole games) */
  cut?: number;
  /** positions of other games still waiting for analysis */
  pending: number;
}

/** Number of decisions before a comparison means anything (the first moves are book in every game). */
export const MIN_DECISIONS = 16;

/**
 * Compares the viewed game's excitement with the other games of the match, at the same point of the game
 * (or over whole games when a finished game is shown at its final position). Positions of the other games
 * are analysed in the background once the viewed game is done.
 */
export function useMatchExcitement(games: MatchGame[], currentId: string | undefined, ply: number, atEnd: boolean, enabled: boolean): MatchExcitement {
  const v = useEvalVersion();
  const bgPending = useBgProgress();
  const pending = useIdleProgress();
  const mainDone = bgPending === 0;

  useEffect(() => {
    if (!enabled || !mainDone) return;
    // most recent games first: they are the ones people compare with
    const others = games.filter((g) => g.game && g.round.id !== currentId).sort((a, b) => b.index - a.index);
    requestIdleEvals(others.flatMap((g) => g.game!.plies.map((p) => p.fenBefore)));
  }, [enabled, mainDone, games, currentId]);

  return useMemo(() => {
    const cur = games.find((g) => g.round.id === currentId);
    const finished = !!cur && !cur.live && cur.result !== '*';
    const cut = finished && atEnd ? undefined : ply;
    const rows: ExcitementRow[] = games
      .filter((g) => g.game && g.game.plies.length > 0)
      // a game still in progress is only comparable once it has reached the compared point
      .filter((g) => g.round.id === currentId || (!g.live && g.result !== '*') || (cut != null && g.game!.plies.length >= cut))
      .map((g) => {
        const len = g.game!.plies.length;
        const upto = g.round.id === currentId ? ply : cut == null ? len : Math.min(cut, len);
        return { game: g, exc: gameExcitement(g.game!, upto), whole: cut == null || len <= cut };
      });
    const current = rows.find((r) => r.game.round.id === currentId);
    const ranked = rows.filter((r) => r.exc.ready && r.exc.index != null);
    const order = [...ranked].sort((a, b) => b.exc.index! - a.exc.index!);
    const i = current ? order.indexOf(current) : -1;
    return { rows, current, rank: i >= 0 ? i + 1 : undefined, ranked: ranked.length, cut, pending };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games, currentId, ply, atEnd, v, pending]);
}
