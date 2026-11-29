import { useSyncExternalStore } from 'react';
import { ENGINE } from '../config';
import { Engine } from './engine';
import { positionKey, type Eval } from './pgn';
import type { CandidateLine } from './sharpness';

/**
 * Shared caches, keyed by position and persisted to localStorage:
 *  - evaluations (White POV) for the eval graph / accuracy,
 *  - the engine's top candidate moves, which the sharpness metric needs.
 * A low-priority background Stockfish (MultiPV 2) fills both in for every position of the viewed game.
 */
const LS_KEY = 'wcc-dashboard:evals:v1';
const LS_TOP_KEY = 'wcc-dashboard:top:v1';
const MAX_ENTRIES = 4000;

export interface TopMoves {
  depth: number;
  lines: CandidateLine[];
}

const cache = new Map<string, Eval>();
const topCache = new Map<string, TopMoves>();
function load<T>(key: string, into: Map<string, T>) {
  try {
    const raw = localStorage.getItem(key);
    if (raw) for (const [k, v] of JSON.parse(raw) as [string, T][]) into.set(k, v);
  } catch {
    /* storage unavailable – fine, cache stays in memory */
  }
}
load(LS_KEY, cache);
load(LS_TOP_KEY, topCache);

let version = 0;
const listeners = new Set<() => void>();
let notifyScheduled = false;
let persistTimer: number | undefined;

function notify() {
  if (notifyScheduled) return;
  notifyScheduled = true;
  requestAnimationFrame(() => {
    notifyScheduled = false;
    version++;
    listeners.forEach((l) => l());
  });
  clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify([...cache.entries()].slice(-MAX_ENTRIES)));
      localStorage.setItem(LS_TOP_KEY, JSON.stringify([...topCache.entries()].slice(-MAX_ENTRIES)));
    } catch {
      /* quota or private mode */
    }
  }, 2000);
}

export function getEval(fen: string): Eval | undefined {
  return cache.get(positionKey(fen));
}

export function putEval(fen: string, e: Eval) {
  const k = positionKey(fen);
  const prev = cache.get(k);
  if (prev && (prev.depth ?? 0) >= (e.depth ?? 0)) return;
  cache.delete(k);
  cache.set(k, e);
  notify();
}

export function getTopMoves(fen: string): TopMoves | undefined {
  return topCache.get(positionKey(fen));
}

/** Store candidate moves; keeps the entry with more lines, then the deeper one. */
export function putTopMoves(fen: string, t: TopMoves) {
  if (!t.lines.length) return;
  const k = positionKey(fen);
  const prev = topCache.get(k);
  if (prev) {
    const better = t.lines.length > prev.lines.length || (t.lines.length === prev.lines.length && t.depth > prev.depth);
    if (!better) return;
  }
  topCache.delete(k);
  topCache.set(k, t);
  notify();
}

export function useEvalVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
}

// ---- background analysis queue -------------------------------------------------

let bg: Engine | null = null;
let queue: string[] = [];
/** lowest priority: positions of the other games (for the match-wide excitement comparison), only while the tab is visible */
let idleQueue: string[] = [];
const idleListeners = new Set<() => void>();
let idlePending = 0;
let running = false;
const progressListeners = new Set<() => void>();
let pendingCount = 0;

export function bgProgress() {
  return pendingCount;
}
export function useBgProgress(): number {
  return useSyncExternalStore(
    (l) => {
      progressListeners.add(l);
      return () => progressListeners.delete(l);
    },
    () => pendingCount,
  );
}
function setPending(n: number) {
  if (n === pendingCount) return;
  pendingCount = n;
  progressListeners.forEach((l) => l());
}

const isDone = (fen: string) => topCache.has(positionKey(fen));

export function useIdleProgress(): number {
  return useSyncExternalStore(
    (l) => {
      idleListeners.add(l);
      return () => idleListeners.delete(l);
    },
    () => idlePending,
  );
}
function setIdlePending(n: number) {
  if (n === idlePending) return;
  idlePending = n;
  idleListeners.forEach((l) => l());
}

/** Replace the idle queue: analysed only when the viewed game is done and the tab is visible. */
export function requestIdleEvals(fens: string[]) {
  const seen = new Set<string>();
  idleQueue = fens.filter((f) => {
    const k = positionKey(f);
    if (seen.has(k) || isDone(f)) return false;
    seen.add(k);
    return true;
  });
  setIdlePending(idleQueue.length);
  void pump();
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) void pump(); });

/** Replace the background queue with these positions (only the missing ones are analysed). */
export function requestBackgroundEvals(fens: string[]) {
  queue = fens.filter((f) => !isDone(f));
  setPending(queue.length);
  void pump();
}

async function pump() {
  if (running) return;
  running = true;
  try {
    bg ??= new Engine(16);
    await bg.ready;
    while (queue.length || (idleQueue.length && !document.hidden)) {
      const fromIdle = !queue.length;
      const fen = fromIdle ? idleQueue.shift()! : queue.shift()!;
      if (fromIdle) setIdlePending(idleQueue.length + 1);
      else setPending(queue.length + 1);
      if (isDone(fen)) continue;
      const r = await bg.analyse(fen, { depth: ENGINE.backgroundDepth, multiPv: 2 });
      const l = r.lines[0];
      if (r.done && l) {
        putEval(fen, { cp: l.cp, mate: l.mate, depth: l.depth, source: 'engine' });
        putTopMoves(fen, { depth: l.depth, lines: r.lines.map((x) => ({ uci: x.pv[0], cp: x.cp, mate: x.mate })) });
      }
    }
  } catch (e) {
    console.error('[evals] background engine failed', e);
  } finally {
    running = false;
    setPending(queue.length);
    setIdlePending(idleQueue.length);
  }
}
