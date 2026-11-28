import { useSyncExternalStore } from 'react';
import { Engine } from './engine';
import { getTopMoves, putTopMoves } from './evalStore';
import { positionKey } from './pgn';

/**
 * Look-ahead analysis: positions *after* the current candidate moves and further down the main line.
 * Runs on its own low-depth engine so the live analysis isn't slowed down.
 *  - 'top'     → multi-PV of a position (stored in the shared top-moves cache, used for sharpness)
 *  - 'natural' → evaluation of one specific reply (UCI searchmoves), used for trap detection
 */
const DEPTH = 14;

export interface NaturalEval {
  cp?: number;
  mate?: number;
  /** the reply followed by the engine's refutation */
  pv: string[];
  depth: number;
}

export type LookTask = { kind: 'top'; fen: string } | { kind: 'natural'; fen: string; uci: string };

const naturalCache = new Map<string, NaturalEval | null>();
const triedTop = new Set<string>();
const nKey = (fen: string, uci: string) => `${positionKey(fen)}|${uci}`;

export function getNatural(fen: string, uci: string): NaturalEval | null | undefined {
  return naturalCache.get(nKey(fen, uci));
}

let version = 0;
const listeners = new Set<() => void>();
function bump() {
  version++;
  listeners.forEach((l) => l());
}
export function useLookaheadVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
}

let pendingCount = 0;
export function lookaheadPending() {
  return pendingCount;
}

function isDone(t: LookTask) {
  if (t.kind === 'natural') return naturalCache.has(nKey(t.fen, t.uci));
  const top = getTopMoves(t.fen);
  return triedTop.has(positionKey(t.fen)) || (!!top && top.lines.length >= 3);
}

let eng: Engine | null = null;
let queue: LookTask[] = [];
let running = false;

/** Replace the look-ahead queue (newest position wins); already-known positions are skipped. */
export function requestLookahead(tasks: LookTask[]) {
  queue = tasks.filter((t) => !isDone(t));
  pendingCount = queue.length;
  bump();
  void pump();
}

export function stopLookahead() {
  queue = [];
  pendingCount = 0;
  eng?.stop();
}

async function pump() {
  if (running) return;
  running = true;
  try {
    eng ??= new Engine(16);
    await eng.ready;
    while (queue.length) {
      const t = queue.shift()!;
      if (isDone(t)) continue;
      if (t.kind === 'top') {
        const r = await eng.analyse(t.fen, { depth: DEPTH, multiPv: 3 });
        if (r.done) {
          triedTop.add(positionKey(t.fen));
          if (r.lines.length) putTopMoves(t.fen, { depth: r.lines[0].depth, lines: r.lines.map((l) => ({ uci: l.pv[0], cp: l.cp, mate: l.mate })) });
        }
      } else {
        const r = await eng.analyse(t.fen, { depth: DEPTH, multiPv: 1, searchMoves: [t.uci] });
        const l = r.lines[0];
        if (r.done) naturalCache.set(nKey(t.fen, t.uci), l ? { cp: l.cp, mate: l.mate, pv: l.pv, depth: l.depth } : null);
      }
      pendingCount = queue.length;
      bump();
    }
  } catch (e) {
    console.error('[lookahead] engine failed', e);
  } finally {
    running = false;
    pendingCount = queue.length;
    bump();
  }
}
