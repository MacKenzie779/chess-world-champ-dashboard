import { Chess } from 'chess.js';
import { MATCH } from '../config';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Evaluation from White's point of view. cp in centipawns, or mate in N (positive = White mates). */
export interface Eval {
  cp?: number;
  mate?: number;
  depth?: number;
  source?: 'pgn' | 'engine' | 'cloud' | 'terminal';
}

export interface Ply {
  /** 1-based ply index (1 = White's first move) */
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  captured?: string;
  /** clock of the mover after the move, seconds */
  clock?: number;
  /** seconds spent on this move (derived from clocks + time control) */
  spent?: number;
  /** eval of the position after the move (from the PGN, White POV) */
  eval?: Eval;
}

export interface ParsedGame {
  headers: Record<string, string>;
  plies: Ply[];
  startFen: string;
  result: string;
}

const COMMENT_CLK = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/;
const COMMENT_EVAL = /\[%eval\s+(#?-?[\d.]+)(?:,(\d+))?\]/;

export function parsePgnCollection(text: string): ParsedGame[] {
  const chunks = text
    .replace(/\r/g, '')
    .split(/\n\s*\n(?=\[Event )/)
    .map((c) => c.trim())
    .filter(Boolean);
  const out: ParsedGame[] = [];
  for (const c of chunks) {
    try {
      out.push(parsePgn(c));
    } catch (e) {
      console.warn('[pgn] failed to parse game', e);
    }
  }
  return out;
}

export function parsePgn(text: string): ParsedGame {
  const headers: Record<string, string> = {};
  const headerRe = /^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm;
  let m: RegExpExecArray | null;
  let lastHeaderEnd = 0;
  while ((m = headerRe.exec(text))) {
    headers[m[1]] = m[2];
    lastHeaderEnd = m.index + m[0].length;
  }
  const movetext = text.slice(lastHeaderEnd);
  const startFen = headers.FEN ?? START_FEN;
  const chess = new Chess(startFen);

  const tokenRe = /\{[^}]*\}|\(|\)|\$\d+|\d+\.(?:\.\.)?|1-0|0-1|1\/2-1\/2|\*|[^\s{}()]+/g;
  const plies: Ply[] = [];
  let depth = 0;
  let tok: RegExpExecArray | null;
  while ((tok = tokenRe.exec(movetext))) {
    const t = tok[0];
    if (t === '(') { depth++; continue; }
    if (t === ')') { depth = Math.max(0, depth - 1); continue; }
    if (depth > 0) continue;
    if (t.startsWith('{')) {
      const last = plies[plies.length - 1];
      if (!last) continue;
      const clk = COMMENT_CLK.exec(t);
      if (clk) last.clock = +clk[1] * 3600 + +clk[2] * 60 + parseFloat(clk[3]);
      const ev = COMMENT_EVAL.exec(t);
      if (ev) {
        const v = ev[1];
        last.eval = v.startsWith('#')
          ? { mate: parseInt(v.slice(1), 10), source: 'pgn', depth: ev[2] ? +ev[2] : undefined }
          : { cp: Math.round(parseFloat(v) * 100), source: 'pgn', depth: ev[2] ? +ev[2] : undefined };
      }
      continue;
    }
    if (t.startsWith('$') || /^\d+\.(\.\.)?$/.test(t)) continue;
    if (t === '1-0' || t === '0-1' || t === '1/2-1/2' || t === '*') continue;
    const san = t.replace(/[!?]+$/, '');
    const fenBefore = chess.fen();
    const moveNumber = chess.moveNumber();
    let mv;
    try {
      mv = chess.move(san);
    } catch {
      console.warn('[pgn] illegal move', san, 'in', fenBefore);
      break;
    }
    plies.push({
      ply: plies.length + 1,
      moveNumber,
      color: mv.color,
      san: mv.san,
      uci: mv.from + mv.to + (mv.promotion ?? ''),
      from: mv.from,
      to: mv.to,
      fenBefore,
      fenAfter: chess.fen(),
      captured: mv.captured,
    });
  }
  computeTimeSpent(plies);
  return { headers, plies, startFen, result: headers.Result ?? '*' };
}

/** Seconds spent on each move, accounting for the 40-move control bonus and the increment. */
export function computeTimeSpent(plies: Ply[]) {
  const { base, controlMove, controlBonus, incrementFrom, increment } = MATCH.tc;
  const prev: Record<'w' | 'b', number> = { w: base, b: base };
  for (const p of plies) {
    if (p.clock == null) continue;
    let bonus = 0;
    if (p.moveNumber === controlMove) bonus += controlBonus;
    if (p.moveNumber >= incrementFrom) bonus += increment;
    p.spent = Math.max(0, Math.round(prev[p.color] + bonus - p.clock));
    prev[p.color] = p.clock;
  }
}

/** FEN without the halfmove/fullmove counters – identifies a position for repetition purposes. */
export function positionKey(fen: string): string {
  const [board, turn, castling, ep] = fen.split(' ');
  return `${board} ${turn} ${castling} ${ep}`;
}

export function sideToMove(fen: string): 'w' | 'b' {
  return fen.split(' ')[1] === 'b' ? 'b' : 'w';
}
