import { MATCH, PRIOR_DRAW_RATE, WHITE_ADVANTAGE_ELO } from '../config';
import type { Photo, Round, TourResponse } from './lichess';
import type { ParsedGame } from './pgn';

export interface MatchPlayer {
  key: string;
  name: string;
  short: string;
  title?: string;
  rating?: number;
  fed?: string;
  fideId?: string;
  photo?: Photo;
  slot: 0 | 1;
}

export interface MatchGame {
  index: number; // 1-based game number
  round: Round;
  game?: ParsedGame;
  whiteKey?: string;
  blackKey?: string;
  result: string; // 1-0 | 0-1 | 1/2-1/2 | *
  live: boolean;
  started: boolean;
}

export function shortName(name: string): string {
  if (name.includes(',')) return name.split(',')[0].trim();
  const parts = name.trim().split(/\s+/);
  if (parts.length > 1 && parts[parts.length - 1].replace('.', '').length === 1) return parts[0];
  return parts[parts.length - 1];
}

export function playerKey(name?: string, fideId?: string): string {
  return fideId && fideId !== '0' ? `fide:${fideId}` : `name:${(name ?? '?').toLowerCase()}`;
}

export function buildPlayers(tour: TourResponse, games: MatchGame[]): MatchPlayer[] {
  const seen = new Map<string, Omit<MatchPlayer, 'slot'>>();
  for (const g of games) {
    const h = g.game?.headers;
    if (!h) continue;
    for (const side of ['White', 'Black'] as const) {
      const fideId = h[`${side}FideId`];
      const key = playerKey(h[side], fideId);
      if (!seen.has(key))
        seen.set(key, {
          key,
          name: h[side],
          short: shortName(h[side]),
          title: h[`${side}Title`],
          rating: h[`${side}Elo`] ? +h[`${side}Elo`] : undefined,
          fideId,
          photo: fideId ? tour.photos?.[fideId] : undefined,
        });
    }
    if (seen.size >= 2) break;
  }
  const list = [...seen.values()].slice(0, 2);
  // order: as listed in the tour's "players" info (champion first), else as found
  const info = (tour.tour.info?.players ?? '').toLowerCase();
  list.sort((a, b) => {
    const ia = info.indexOf(a.short.toLowerCase());
    const ib = info.indexOf(b.short.toLowerCase());
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  return list.map((p, i) => ({ ...p, slot: i as 0 | 1 }));
}

export function pointsFor(g: MatchGame, key: string): number | undefined {
  if (g.result === '1/2-1/2') return 0.5;
  if (g.result === '1-0') return g.whiteKey === key ? 1 : 0;
  if (g.result === '0-1') return g.blackKey === key ? 1 : 0;
  return undefined;
}

export interface MatchScore {
  score: Record<string, number>;
  played: number;
  draws: number;
  decisive: number;
  /** cumulative score after each finished game */
  progression: { game: number; scores: Record<string, number> }[];
  remaining: number;
  winner?: string;
}

export function matchScore(players: MatchPlayer[], games: MatchGame[]): MatchScore {
  const score: Record<string, number> = Object.fromEntries(players.map((p) => [p.key, 0]));
  const progression: MatchScore['progression'] = [{ game: 0, scores: { ...score } }];
  let played = 0, draws = 0, decisive = 0;
  for (const g of games) {
    if (g.result === '*' || !g.result) continue;
    played++;
    if (g.result === '1/2-1/2') draws++;
    else decisive++;
    for (const p of players) score[p.key] += pointsFor(g, p.key) ?? 0;
    progression.push({ game: g.index, scores: { ...score } });
  }
  const winner = players.find((p) => score[p.key] >= MATCH.winTarget)?.key;
  return { score, played, draws, decisive, progression, remaining: MATCH.games - played, winner };
}

export interface GameProbs { w: number; d: number; b: number }

export function modelGameProbs(whiteElo: number, blackElo: number, drawRate: number): GameProbs {
  const d = whiteElo + WHITE_ADVANTAGE_ELO - blackElo;
  const e = 1 / (1 + 10 ** (-d / 400));
  const pd = drawRate;
  const pw = Math.min(1 - pd - 0.01, Math.max(0.01, e - pd / 2));
  return { w: pw, d: pd, b: Math.max(0.01, 1 - pd - pw) };
}

export interface MatchForecast {
  win: Record<string, number>;
  tiebreak: number;
  drawRate: number;
  /** probability the match is decided by game N (for an "it's over" curve), unused for now */
  sims: number;
}

/**
 * Monte-Carlo simulation of the rest of the match.
 * Each remaining game: Elo-based expectation with a white-pieces bonus and an empirical-Bayes draw rate.
 * A live game can be steered by the engine's WDL (tempered towards the model).
 */
export function forecastMatch(
  players: MatchPlayer[],
  games: MatchGame[],
  score: MatchScore,
  live?: { gameIndex: number; probs: GameProbs; weight: number },
  sims = 20000,
): MatchForecast | undefined {
  if (players.length < 2) return undefined;
  const [A, B] = players;
  const ra = A.rating ?? 2700;
  const rb = B.rating ?? 2700;
  const drawRate = (PRIOR_DRAW_RATE * 8 + score.draws) / (8 + score.played);
  const rest = games.filter((g) => g.result === '*' || !g.result);
  const perGame = rest.map((g) => {
    const aIsWhite = g.whiteKey ? g.whiteKey === A.key : g.index % 2 === 0;
    const m = modelGameProbs(aIsWhite ? ra : rb, aIsWhite ? rb : ra, drawRate);
    let p = m;
    if (live && live.gameIndex === g.index) {
      const k = live.weight;
      p = { w: (1 - k) * m.w + k * live.probs.w, d: (1 - k) * m.d + k * live.probs.d, b: (1 - k) * m.b + k * live.probs.b };
    }
    // convert to A's perspective
    return aIsWhite ? { a: p.w, d: p.d } : { a: p.b, d: p.d };
  });
  const tbA = 1 / (1 + 10 ** (-(ra - rb) / 2 / 400));
  let winA = 0, winB = 0, tb = 0;
  const target = MATCH.winTarget;
  for (let s = 0; s < sims; s++) {
    let sa = score.score[A.key] ?? 0;
    let sb = score.score[B.key] ?? 0;
    for (const g of perGame) {
      if (sa >= target || sb >= target) break;
      const r = Math.random();
      if (r < g.a) sa += 1;
      else if (r < g.a + g.d) { sa += 0.5; sb += 0.5; }
      else sb += 1;
    }
    if (sa > sb) winA++;
    else if (sb > sa) winB++;
    else {
      tb++;
      if (Math.random() < tbA) winA++;
      else winB++;
    }
  }
  return { win: { [A.key]: winA / sims, [B.key]: winB / sims }, tiebreak: tb / sims, drawRate, sims };
}
