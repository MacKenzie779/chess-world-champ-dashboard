import { useEffect, useMemo, useRef } from 'react';
import { Chess, type PieceSymbol } from 'chess.js';
import { evalWinPct } from '../lib/analysis';
import type { EngineResult } from '../lib/engine';
import { getTopMoves, useEvalVersion } from '../lib/evalStore';
import { getNatural, requestLookahead, stopLookahead, useLookaheadVersion, type LookTask } from '../lib/lookahead';
import { computeSharpness, isRealDecision, PLAYABLE_MARGIN, type Sharpness } from '../lib/sharpness';
import { playMove } from '../components/Board';

/** A reply that looks natural (recapturing on the square the piece just moved to) but loses. */
export interface Trap {
  naturalSan: string;
  /** winning chances the replying side throws away with it */
  loss: number;
  /** SAN of the natural reply and the engine's refutation */
  line: string[];
  /** fen the natural reply is played from (for move numbering) */
  fen: string;
}

export interface CandidateOutlook {
  uci: string;
  /** sharpness of the opponent's decision after this candidate */
  reply?: Sharpness;
  trap?: Trap;
  pending: boolean;
}

export interface NextDecision {
  /** how many plies into the main line */
  k: number;
  mover: 'w' | 'b';
  /** the main-line moves leading to the decision, and the fen they start from */
  path: string[];
  startFen: string;
  sharp: Sharpness;
  trap?: Trap;
}

export interface Lookahead {
  candidates: Map<string, CandidateOutlook>;
  next?: NextDecision;
  /** looked ahead and found nothing sharp */
  calm: boolean;
  pending: boolean;
  plies: number;
}

const LOOK_PLIES = 4;
const VAL: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** The most natural reply: capture the piece that just moved, with the cheapest attacker. */
function naturalCapture(fen: string, square: string): { uci: string; san: string } | undefined {
  try {
    const caps = new Chess(fen).moves({ verbose: true }).filter((m) => m.to === square && m.captured);
    caps.sort((a, b) => VAL[a.piece] - VAL[b.piece]);
    const m = caps[0];
    return m ? { uci: m.from + m.to + (m.promotion ?? ''), san: m.san } : undefined;
  } catch {
    return undefined;
  }
}

function sanLine(fen: string, ucis: string[], max = 4): string[] {
  const out: string[] = [];
  let f = fen;
  for (const u of ucis.slice(0, max)) {
    const m = playMove(f, u.slice(0, 2), u.slice(2, 4), u[4]);
    if (!m) break;
    out.push(m.san);
    f = m.fen;
  }
  return out;
}

const povWin = (fen: string, e: { cp?: number; mate?: number }) => {
  const w = evalWinPct(e) ?? 50;
  return fen.split(' ')[1] === 'w' ? w : 100 - w;
};

export function useLookahead(fen: string, engine: EngineResult | undefined, enabled: boolean): Lookahead {
  const v1 = useLookaheadVersion();
  const v2 = useEvalVersion();

  // freeze the candidate set once the live search is deep and its lines agree in depth
  const stable = useRef<{ fen: string; lines: { uci: string; pv: string[] }[] }>();
  const lines = engine?.fen === fen ? engine.lines : [];
  const d = lines[0]?.depth ?? 0;
  if (lines.length && d >= 14 && lines.every((l) => l.depth === d)) {
    const next = lines.map((l) => ({ uci: l.pv[0], pv: l.pv }));
    const prev = stable.current;
    const changed = !prev || prev.fen !== fen || prev.lines.map((l) => l.uci).join() !== next.map((l) => l.uci).join()
      || prev.lines[0].pv.slice(0, LOOK_PLIES).join() !== next[0].pv.slice(0, LOOK_PLIES).join();
    if (changed) stable.current = { fen, lines: next };
  }
  const cands = stable.current?.fen === fen ? stable.current.lines : undefined;
  const key = cands ? `${fen}|${cands.map((c) => c.uci).join(',')}|${cands[0].pv.slice(0, LOOK_PLIES).join(',')}` : '';

  const plan = useMemo(() => {
    if (!cands) return undefined;
    const candidates = cands.map((c) => {
      const m = playMove(fen, c.uci.slice(0, 2), c.uci.slice(2, 4), c.uci[4]);
      return m ? { uci: c.uci, to: m.to, captured: m.captured, replyFen: m.fen, natural: naturalCapture(m.fen, m.to) } : undefined;
    }).filter((x): x is NonNullable<typeof x> => !!x);
    const path: { san: string; to: string; captured: boolean; fenAfter: string }[] = [];
    let f = fen;
    for (const u of cands[0].pv.slice(0, LOOK_PLIES)) {
      const m = playMove(f, u.slice(0, 2), u.slice(2, 4), u[4]);
      if (!m) break;
      path.push({ san: m.san, to: m.to, captured: m.captured, fenAfter: m.fen });
      f = m.fen;
    }
    return { candidates, path };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!enabled) { stopLookahead(); return; }
    if (!plan) return;
    const tasks: LookTask[] = [];
    for (const c of plan.candidates) tasks.push({ kind: 'top', fen: c.replyFen });
    for (const c of plan.candidates) if (c.natural) tasks.push({ kind: 'natural', fen: c.replyFen, uci: c.natural.uci });
    for (const p of plan.path.slice(1)) tasks.push({ kind: 'top', fen: p.fenAfter });
    requestLookahead(tasks);
  }, [plan, enabled]);

  return useMemo(() => {
    const out: Lookahead = { candidates: new Map(), calm: false, pending: !plan && enabled, plies: plan?.path.length ?? 0 };
    if (!plan) return out;

    const trapAt = (replyFen: string, natural?: { uci: string; san: string }): Trap | undefined => {
      if (!natural) return undefined;
      const top = getTopMoves(replyFen);
      const nat = getNatural(replyFen, natural.uci);
      if (!top?.lines.length || !nat) return undefined;
      const best = top.lines[0];
      if (best.uci === natural.uci) return undefined;
      const loss = povWin(replyFen, best) - povWin(replyFen, nat);
      if (loss < 15) return undefined;
      return { naturalSan: natural.san, loss, line: sanLine(replyFen, nat.pv, 4), fen: replyFen };
    };

    let pending = false;
    for (const c of plan.candidates) {
      const top = getTopMoves(c.replyFen);
      const reply = top ? computeSharpness(c.replyFen, top.lines, { to: c.to, capture: c.captured }) : undefined;
      const natDone = !c.natural || getNatural(c.replyFen, c.natural.uci) !== undefined;
      if (!top || !natDone) pending = true;
      out.candidates.set(c.uci, { uci: c.uci, reply, trap: trapAt(c.replyFen, c.natural), pending: !top || !natDone });
    }

    // walk the main line: the first sharp decision (either side), else the sharpest one
    const decisions: NextDecision[] = [];
    plan.path.forEach((p, i) => {
      const top = getTopMoves(p.fenAfter);
      if (!top) { pending = true; return; }
      const sharp = computeSharpness(p.fenAfter, top.lines, { to: p.to, capture: p.captured });
      if (!sharp || !isRealDecision(sharp)) return;
      decisions.push({
        k: i + 1,
        mover: p.fenAfter.split(' ')[1] === 'w' ? 'w' : 'b',
        path: plan.path.slice(0, i + 1).map((x) => x.san),
        startFen: fen,
        sharp,
        trap: i === 0 ? out.candidates.get(plan.candidates[0]?.uci)?.trap : undefined,
      });
    });
    const firstSharp = decisions.find((d) => d.sharp.score >= 40 || d.trap);
    out.next = firstSharp ?? [...decisions].sort((a, b) => b.sharp.score - a.sharp.score)[0];
    out.calm = !pending && !firstSharp;
    out.pending = pending;
    return out;
  }, [plan, v1, v2, fen, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** "Only Kf8 or Kh8 hold" / "3 playable moves" – what keeps the balance in a decision. */
export function holdsText(s: Sharpness): string {
  const ok = s.candidates.filter((c) => c.loss <= PLAYABLE_MARGIN).map((c) => c.san);
  if (ok.length === 1) return `only ${ok[0]} holds`;
  if (ok.length === 2) return `only ${ok[0]} or ${ok[1]} hold`;
  return `${ok.length} playable moves`;
}

/** Number a SAN sequence starting from a position: ["Bxd5+", "Kf8"] → "24.Bxd5+ Kf8". */
export function numbered(fen: string, sans: string[], markFirst = ''): string {
  const [, turn, , , , full] = fen.split(' ');
  let n = +full || 1;
  let white = turn === 'w';
  return sans.map((s, i) => {
    const t = (white ? `${n}.` : i === 0 ? `${n}…` : '') + s + (i === 0 ? markFirst : '');
    if (!white) n++;
    white = !white;
    return t;
  }).join(' ');
}
