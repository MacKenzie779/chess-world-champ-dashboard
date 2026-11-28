import { MATCH } from '../config';
import { evalWinPct, fmtDuration, type GameAnalysis } from './analysis';
import type { Decision } from '../hooks/useSharpness';
import { positionKey, type Eval, type ParsedGame, type Ply } from './pgn';

export type MomentKind = 'theory' | 'think' | 'only' | 'error' | 'clock' | 'control' | 'queens' | 'endgame' | 'repetition' | 'result';
export type Tone = 'good' | 'bad' | 'warn' | 'neutral';

export interface Moment {
  /** ply of the move the moment is about */
  ply: number;
  /** position to show on the board when the moment is clicked */
  jump: number;
  kind: MomentKind;
  who?: 'w' | 'b';
  title: string;
  detail: string;
  tone: Tone;
}

const mv = (p: Ply) => `${p.moveNumber}${p.color === 'w' ? '.' : '…'}${p.san}`;
const LONG_THINK = 15 * 60;
const LOW_CLOCK = 10 * 60;

function nonPawnMaterial(fen: string) {
  const v: Record<string, number> = { n: 3, b: 3, r: 5, q: 9 };
  let s = 0, queens = 0;
  for (const ch of fen.split(' ')[0]) {
    const t = ch.toLowerCase();
    if (v[t]) s += v[t];
    if (t === 'q') queens++;
  }
  return { npm: s, queens };
}

export interface StoryInput {
  game: ParsedGame;
  analysis: GameAnalysis;
  evals: (Eval | undefined)[];
  decisions: Decision[];
  bookDepth?: number;
  bookCapped?: boolean;
  names: { w: string; b: string };
}

/** The game's key moments, in move order. */
export function keyMoments({ game, analysis, decisions, bookDepth, bookCapped, names }: StoryInput): Moment[] {
  const plies = game.plies;
  const out: Moment[] = [];

  // leaving theory
  if (bookDepth != null && !bookCapped && bookDepth < plies.length) {
    const p = plies[bookDepth];
    out.push({
      ply: p.ply, jump: p.ply, kind: 'theory', who: p.color, tone: 'neutral',
      title: `${mv(p)} leaves theory`,
      detail: `${names[p.color]} plays the first move not found in master games${p.spent != null ? `, after ${fmtDuration(p.spent)} of thought` : ''}.`,
    });
  }

  // long thinks (the four longest over 15 minutes)
  plies
    .filter((p) => (p.spent ?? 0) >= LONG_THINK)
    .sort((a, b) => b.spent! - a.spent!)
    .slice(0, 4)
    .forEach((p) => out.push({
      ply: p.ply, jump: p.ply - 1, kind: 'think', who: p.color, tone: 'neutral',
      title: `${fmtDuration(p.spent)} on ${mv(p)}`,
      detail: `${names[p.color]}'s ${p.spent! >= 1800 ? 'huge' : 'long'} think before ${mv(p)}.`,
    }));

  // only-move situations (real decisions, the sharpest four)
  decisions
    .filter((d) => d.sharp?.onlyMove && !d.sharp.obvious)
    .sort((a, b) => b.sharp!.score - a.sharp!.score)
    .slice(0, 4)
    .forEach((d) => {
      const p = plies[d.ply - 1];
      out.push({
        ply: d.ply, jump: d.ply - 1, kind: 'only', who: d.mover, tone: d.missed ? 'bad' : d.found ? 'good' : 'warn',
        title: d.found ? `${mv(p)}! only move found` : `${mv(p)} misses the only move`,
        detail: d.found
          ? `Every alternative gave away at least ${d.sharp!.gap2!.toFixed(0)}% winning chances. ${names[d.mover]} found it.`
          : `Only ${d.best} held; ${names[d.mover]} played ${d.played} and lost ${(d.loss ?? d.sharp!.gap2!).toFixed(0)}% winning chances.`,
      });
    });

  // mistakes and blunders (not already covered by a missed only-move)
  analysis.moves.forEach((m) => {
    if (!m || (m.judgement !== 'mistake' && m.judgement !== 'blunder')) return;
    if (out.some((o) => o.kind === 'only' && o.ply === m.ply)) return;
    const p = plies[m.ply - 1];
    out.push({
      ply: m.ply, jump: m.ply, kind: 'error', who: m.color, tone: 'bad',
      title: `${mv(p)}${m.judgement === 'blunder' ? '??' : '?'} ${m.judgement}`,
      detail: `${names[m.color]}'s winning chances drop from ${m.winBefore.toFixed(0)}% to ${m.winAfter.toFixed(0)}%.`,
    });
  });

  // time trouble before the move-40 control
  for (const c of ['w', 'b'] as const) {
    const p = plies.find((x) => x.color === c && x.moveNumber < MATCH.tc.controlMove && x.clock != null && x.clock < LOW_CLOCK);
    if (p) {
      const left = MATCH.tc.controlMove - p.moveNumber;
      out.push({
        ply: p.ply, jump: p.ply, kind: 'clock', who: c, tone: 'warn',
        title: `${names[c]} in time trouble`,
        detail: `Down to ${fmtDuration(p.clock)} with ${left} move${left === 1 ? '' : 's'} still to make before move 40.`,
      });
    }
  }

  // reaching the time control
  const tc = plies.find((p) => p.moveNumber === MATCH.tc.controlMove && p.color === 'b');
  if (tc) out.push({ ply: tc.ply, jump: tc.ply, kind: 'control', tone: 'neutral', title: 'Move 40 reached', detail: 'Both players get 30 extra minutes plus 30 seconds per move.' });

  // queens off, endgame, repetitions
  let queensOff = false, endgame = false;
  const seen = new Map<string, number>();
  seen.set(positionKey(game.startFen), 1);
  for (const p of plies) {
    const { npm, queens } = nonPawnMaterial(p.fenAfter);
    if (!queensOff && queens === 0) {
      queensOff = true;
      out.push({ ply: p.ply, jump: p.ply, kind: 'queens', tone: 'neutral', title: 'Queens come off', detail: `${mv(p)} completes the queen trade.` });
    }
    if (!endgame && (npm <= 26 || (queens === 0 && npm <= 32))) {
      endgame = true;
      out.push({ ply: p.ply, jump: p.ply, kind: 'endgame', tone: 'neutral', title: 'Endgame', detail: `After ${mv(p)} the game enters the endgame.` });
    }
    const k = positionKey(p.fenAfter);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n === 2 && !out.some((o) => o.kind === 'repetition')) {
      out.push({ ply: p.ply, jump: p.ply, kind: 'repetition', tone: 'warn', title: 'Position repeats', detail: `${mv(p)} repeats an earlier position — a third time would allow a draw claim.` });
    }
  }

  if (game.result !== '*' && plies.length) {
    const last = plies[plies.length - 1];
    const res = game.result === '1/2-1/2' ? 'drawn' : game.result === '1-0' ? `won by ${names.w}` : `won by ${names.b}`;
    out.push({ ply: last.ply, jump: last.ply, kind: 'result', tone: 'neutral', title: `Game ${res}`, detail: `${game.result.replace('1/2-1/2', '½–½')} after ${Math.ceil(plies.length / 2)} moves.` });
  }

  return out.sort((a, b) => a.ply - b.ply || order(a.kind) - order(b.kind));
}

const order = (k: MomentKind) => ['theory', 'think', 'only', 'error', 'clock', 'repetition', 'queens', 'endgame', 'control', 'result'].indexOf(k);

/** A few plain-language sentences summarising the game so far. */
export function storyLead(input: StoryInput, moments: Moment[]): string[] {
  const { game, analysis, evals, decisions, names } = input;
  const plies = game.plies;
  if (!plies.length) return ['The game has not started yet.'];
  const s: string[] = [];
  const opening = game.headers.Opening && game.headers.Opening !== '?' ? game.headers.Opening : 'The opening';
  const theory = moments.find((m) => m.kind === 'theory');
  if (theory) {
    const p = plies[theory.ply - 1];
    s.push(`${opening}. ${names[p.color]} left known theory with ${mv(p)}${(p.spent ?? 0) >= 300 ? ` after ${fmtDuration(p.spent)} of thought` : ''}.`);
  } else s.push(`${opening}.`);

  const wins = evals.map((e) => evalWinPct(e)).filter((w): w is number => w != null);
  if (wins.length > 4) {
    const lo = Math.min(...wins), hi = Math.max(...wins);
    const errors = moments.filter((m) => m.kind === 'error' || (m.kind === 'only' && m.tone === 'bad'));
    if (hi - lo < 16) s.push(`The balance ${game.result !== '*' ? 'hardly moved' : 'has hardly moved'}: White's winning chances stayed between ${lo.toFixed(0)}% and ${hi.toFixed(0)}%.`);
    else if (errors.length) {
      const big = errors.map((m) => ({ m, loss: analysis.moves[m.ply - 1]?.loss ?? 0 })).sort((a, b) => b.loss - a.loss)[0].m;
      s.push(`The biggest swing came with ${mv(plies[big.ply - 1])}: ${big.detail}`);
    } else s.push(`Winning chances have ranged from ${lo.toFixed(0)}% to ${hi.toFixed(0)}% for White.`);
  }

  const only = decisions.filter((d) => d.sharp?.onlyMove && !d.sharp.obvious);
  if (only.length) {
    const found = only.filter((d) => d.found).length;
    const over = game.result !== '*';
    s.push(`${only.length === 1 ? 'One' : only.length} only-move situation${only.length > 1 ? 's' : ''} ${over ? 'in the game' : 'so far'}, ${found === only.length ? (only.length === 1 ? 'and it was found' : 'all of them found') : `${found} found`}.`);
  }

  const lastClock = (c: 'w' | 'b') => [...plies].reverse().find((p) => p.color === c && p.clock != null)?.clock;
  const cw = lastClock('w'), cb = lastClock('b');
  if (game.result === '*' && cw != null && cb != null && Math.abs(cw - cb) >= 300) {
    const ahead = cw > cb ? 'w' : 'b';
    s.push(`On the clock, ${names[ahead]} is ${fmtDuration(Math.abs(cw - cb))} ahead.`);
  }

  const aw = analysis.accuracy.w, ab = analysis.accuracy.b;
  if (aw != null && ab != null && analysis.coverage > 0.9) {
    const over = game.result !== '*';
    if (Math.abs(aw - ab) < 2) s.push(`Both ${over ? 'played' : 'are playing'} at a similar level of accuracy (${aw.toFixed(0)}% and ${ab.toFixed(0)}%).`);
    else s.push(`${aw > ab ? names.w : names.b} ${over ? 'was' : 'has been'} the more accurate player (${Math.max(aw, ab).toFixed(0)}% vs ${Math.min(aw, ab).toFixed(0)}%).`);
  }
  return s;
}
