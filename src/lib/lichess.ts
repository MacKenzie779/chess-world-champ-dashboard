const LI = 'https://lichess.org';

export interface TourInfo {
  format?: string;
  tc?: string;
  location?: string;
  timeZone?: string;
  players?: string;
  website?: string;
  regulations?: string;
}

export interface Tour {
  id: string;
  name: string;
  slug: string;
  info?: TourInfo;
  url: string;
  dates?: number[];
  image?: string;
  description?: string;
}

export interface Round {
  id: string;
  name: string;
  slug: string;
  url: string;
  startsAt?: number;
  finishedAt?: number;
  finished?: boolean;
  ongoing?: boolean;
}

export interface Photo {
  small: string;
  medium: string;
  credit?: string;
}

export interface TourResponse {
  tour: Tour;
  rounds: Round[];
  defaultRoundId?: string;
  photos?: Record<string, Photo>;
}

export interface LivePlayer {
  name: string;
  title?: string;
  rating?: number;
  fideId?: number;
  fed?: string;
  /** centiseconds */
  clock?: number;
}

export interface LiveGame {
  id: string;
  name: string;
  fen: string;
  players: LivePlayer[];
  lastMove?: string;
  /** seconds the side to move has been thinking */
  thinkTime?: number;
  status: string;
}

export interface RoundResponse {
  round: Round;
  tour: Tour;
  games: LiveGame[];
}

export class HttpError extends Error {
  constructor(public status: number, url: string) {
    super(`HTTP ${status} for ${url}`);
  }
}

async function get(url: string, accept = 'application/json', signal?: AbortSignal): Promise<Response> {
  const res = await fetch(url, { headers: { Accept: accept }, signal });
  if (!res.ok) throw new HttpError(res.status, url);
  return res;
}

export async function fetchTour(id: string): Promise<TourResponse> {
  return (await get(`${LI}/api/broadcast/${id}`)).json();
}

export async function fetchRound(tour: Tour, round: Round): Promise<RoundResponse> {
  return (await get(`${LI}/api/broadcast/${tour.slug}/${round.slug}/${round.id}`)).json();
}

export async function fetchRoundPgn(roundId: string): Promise<string> {
  return (await get(`${LI}/api/broadcast/round/${roundId}.pgn`, 'application/x-chess-pgn')).text();
}

/**
 * Live stream of a broadcast round (Lichess' recommended way to follow a round): one long-lived
 * connection that pushes the full PGN of a game every time it changes. Resolves when the server
 * closes the stream; rejects with HttpError on a bad status (e.g. 429) or when aborted.
 */
export async function streamRoundPgn(roundId: string, onGame: (pgn: string) => void, signal: AbortSignal): Promise<void> {
  const url = `${LI}/api/stream/broadcast/round/${roundId}.pgn`;
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new HttpError(res.status, url);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  // a complete game = header block, blank line, movetext ending in a result token
  const gameRe = /\[Event [\s\S]*?\n\n(?:[\s\S]*?\s)?(?:\*|1-0|0-1|1\/2-1\/2)[ \t]*\r?\n/g;
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buf += decoder.decode(value, { stream: true });
    gameRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    let consumed = 0;
    while ((m = gameRe.exec(buf))) {
      onGame(m[0]);
      consumed = gameRe.lastIndex;
    }
    if (consumed) buf = buf.slice(consumed);
  }
}

/** All games of all rounds of a broadcast in one request. */
export async function fetchTourPgn(tourId: string): Promise<string> {
  return (await get(`${LI}/api/broadcast/${tourId}.pgn`, 'application/x-chess-pgn')).text();
}

export interface CloudEval {
  fen: string;
  depth: number;
  knodes: number;
  pvs: { moves: string; cp?: number; mate?: number }[];
}

export async function fetchCloudEval(fen: string, multiPv = 3): Promise<CloudEval | null> {
  try {
    return await (await get(`${LI}/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=${multiPv}`)).json();
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  }
}

export interface ExplorerMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating?: number;
}

export interface ExplorerResponse {
  white: number;
  draws: number;
  black: number;
  moves: ExplorerMove[];
  topGames?: { id: string; winner?: string; white: { name: string; rating: number }; black: { name: string; rating: number }; year: number }[];
  opening?: { eco: string; name: string } | null;
}

const explorerCache = new Map<string, Promise<ExplorerResponse>>();

/** Masters database (OTB games of 2200+ players). `play` = comma separated UCI moves from the start. */
export function fetchMasters(play: string[]): Promise<ExplorerResponse> {
  const key = play.join(',');
  let p = explorerCache.get(key);
  if (!p) {
    p = get(`https://explorer.lichess.ovh/masters?play=${key}&moves=8&topGames=4`).then((r) => r.json());
    p.catch(() => explorerCache.delete(key));
    explorerCache.set(key, p);
  }
  return p;
}

export interface TablebaseResponse {
  category: string; // win | loss | draw | cursed-win | blessed-loss | maybe-win | maybe-loss | unknown
  dtz: number | null;
  dtm: number | null;
  checkmate: boolean;
  stalemate: boolean;
  insufficient_material: boolean;
  moves: { uci: string; san: string; category: string; dtz: number | null; dtm: number | null }[];
}

const tbCache = new Map<string, Promise<TablebaseResponse>>();
export function fetchTablebase(fen: string): Promise<TablebaseResponse> {
  let p = tbCache.get(fen);
  if (!p) {
    p = get(`https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`).then((r) => r.json());
    p.catch(() => tbCache.delete(fen));
    tbCache.set(fen, p);
  }
  return p;
}
