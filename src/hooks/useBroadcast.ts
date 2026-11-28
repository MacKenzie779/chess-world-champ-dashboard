import { useEffect, useMemo, useRef, useState } from 'react';
import { POLL_MS, TOUR_ID } from '../config';
import { fetchRound, fetchTour, fetchTourPgn, HttpError, streamRoundPgn, type LiveGame, type TourResponse } from '../lib/lichess';
import { buildPlayers, playerKey, type MatchGame, type MatchPlayer } from '../lib/match';
import { parsePgnCollection, type ParsedGame } from '../lib/pgn';

export interface LiveSnapshot {
  roundId: string;
  game: LiveGame;
  fetchedAt: number;
}

export interface BroadcastState {
  tour?: TourResponse;
  games: MatchGame[];
  players: MatchPlayer[];
  live?: LiveSnapshot;
  error?: string;
  lastUpdate?: number;
  /** live round stream is open */
  streaming: boolean;
  loading: boolean;
}

export function useBroadcast(): BroadcastState {
  const [tour, setTour] = useState<TourResponse>();
  const [pgns, setPgns] = useState<Record<string, ParsedGame | null>>({});
  const [live, setLive] = useState<LiveSnapshot>();
  const [error, setError] = useState<string>();
  const [lastUpdate, setLastUpdate] = useState<number>();
  const [streaming, setStreaming] = useState(false);

  const reloadTour = useRef<() => void>(() => {});

  // ---- tour metadata (rounds, photos) – slow poll, plus an immediate reload when a game ends ----
  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const t = await fetchTour(TOUR_ID);
        if (!stop) setTour(t);
      } catch (e) {
        if (!stop) setError(`Could not load broadcast: ${(e as Error).message}`);
      }
    };
    reloadTour.current = () => void load();
    // deferred one tick: React's dev double-mount cancels it instead of sending it twice
    const first = setTimeout(load, 0);
    const id = setInterval(load, POLL_MS.tour);
    return () => { stop = true; clearTimeout(first); clearInterval(id); };
  }, []);

  // ---- PGNs of every round in one request: on start, and again only when a round finishes ----
  const finishedKey = tour ? `${tour.tour.id}:${tour.rounds.filter((r) => r.finished).map((r) => r.id).join(',')}` : '';
  useEffect(() => {
    if (!tour) return;
    let stop = false;
    const t = setTimeout(async () => {
      try {
        const all = parsePgnCollection(await fetchTourPgn(tour.tour.id));
        if (stop) return;
        const ids = new Set(tour.rounds.map((r) => r.id));
        setPgns((prev) => {
          const next = { ...prev };
          for (const g of all) {
            const rid = (g.headers.BroadcastURL ?? '').split('/').pop() ?? '';
            if (!ids.has(rid)) continue;
            const old = prev[rid];
            // never replace a fresher live copy with an older snapshot
            if (old && old.plies.length > g.plies.length && g.result === '*') continue;
            next[rid] = g;
          }
          return next;
        });
      } catch (e) {
        if (!stop) setError(`Could not load games: ${(e as Error).message}`);
      }
    }, 0);
    return () => { stop = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishedKey]);

  // ---- live game ------------------------------------------------------------------------------
  // One tab per browser holds the Lichess stream (Web Lock) and relays everything to the other
  // tabs over a BroadcastChannel, so any number of open tabs costs Lichess a single connection.
  const ongoing = tour?.rounds.find((r) => r.ongoing);
  useEffect(() => {
    if (!tour || !ongoing) { setLive(undefined); return; }
    let stop = false;
    const ctrl = new AbortController();
    const roundId = ongoing.id;
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(`wcc-live:${roundId}`) : null;
    const publish = (msg: LiveMessage) => { try { channel?.postMessage(msg); } catch { /* closed */ } };

    let knownPlies = -1;
    const applyPgn = (text: string) => {
      const g = parsePgnCollection(text)[0];
      if (!g || stop) return;
      setPgns((p) => ({ ...p, [roundId]: g }));
      setLastUpdate(Date.now());
      // a new move just arrived: the other player's clock starts now
      if (knownPlies >= 0 && g.plies.length > knownPlies) {
        setLive((prev) => ({ roundId, game: snapshotFromPgn(g, prev?.roundId === roundId ? prev.game : undefined), fetchedAt: Date.now() }));
      }
      knownPlies = g.plies.length;
      if (g.result !== '*') reloadTour.current();
    };
    const applyClock = (game: LiveGame, fetchedAt: number) => { if (!stop) setLive({ roundId, game, fetchedAt }); };
    const applyStatus = (s: boolean, err?: string) => { if (!stop) { setStreaming(s); setError(err); } };

    // state the leader replays to tabs that open later
    let leader = false;
    let lastPgn: string | undefined;
    let lastClock: { game: LiveGame; fetchedAt: number } | undefined;
    let lastStatus: { streaming: boolean; error?: string } = { streaming: false };

    if (channel) {
      channel.onmessage = (ev: MessageEvent<LiveMessage>) => {
        const m = ev.data;
        if (m.type === 'pgn') applyPgn(m.text);
        else if (m.type === 'clock') applyClock(m.game, m.fetchedAt);
        else if (m.type === 'status') applyStatus(m.streaming, m.error);
        else if (m.type === 'hello' && leader) {
          if (lastPgn) publish({ type: 'pgn', text: lastPgn });
          if (lastClock) publish({ type: 'clock', ...lastClock });
          publish({ type: 'status', ...lastStatus });
        }
      };
    }

    const setStatus = (s: boolean, err?: string) => {
      lastStatus = { streaming: s, error: err };
      applyStatus(s, err);
      publish({ type: 'status', ...lastStatus });
    };

    const lead = async () => {
      leader = true;
      // the round JSON carries the exact think time of the player to move; the stream doesn't
      const syncClock = async () => {
        try {
          const g = (await fetchRound(tour.tour, ongoing)).games[0];
          if (!g || stop) return;
          lastClock = { game: g, fetchedAt: Date.now() };
          applyClock(g, lastClock.fetchedAt);
          publish({ type: 'clock', ...lastClock });
        } catch {
          /* non-essential: clocks fall back to the PGN */
        }
      };
      void syncClock();
      const syncTimer = setInterval(syncClock, POLL_MS.clockSync);
      let backoff = 5_000;
      try {
        while (!stop) {
          try {
            await streamRoundPgn(roundId, (text) => {
              lastPgn = text;
              applyPgn(text);
              publish({ type: 'pgn', text });
              if (!lastStatus.streaming || lastStatus.error) setStatus(true);
            }, ctrl.signal);
            backoff = 5_000;
            await sleep(3_000, ctrl.signal); // server closed the stream (e.g. idle) – reconnect
          } catch (e) {
            if (stop) break;
            const limited = e instanceof HttpError && e.status === 429;
            setStatus(false, limited ? 'Lichess is rate-limiting this connection – live updates resume in a minute' : 'Live connection lost – reconnecting…');
            await sleep(limited ? 60_000 : backoff, ctrl.signal);
            backoff = Math.min(backoff * 2, 60_000);
          }
        }
      } finally {
        clearInterval(syncTimer);
        leader = false;
      }
    };

    // deferred one tick so React's dev double-mount doesn't open two connections
    const start = setTimeout(() => {
      if (navigator.locks) {
        navigator.locks.request(`wcc-stream:${roundId}`, { signal: ctrl.signal }, lead).catch(() => { /* aborted while waiting */ });
        publish({ type: 'hello' }); // if another tab already streams, it replies with the current state
      } else {
        void lead();
      }
    }, 0);

    return () => {
      stop = true;
      clearTimeout(start);
      ctrl.abort();
      channel?.close();
      setStreaming(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour?.tour.id, ongoing?.id]);

  const games: MatchGame[] = useMemo(() => {
    if (!tour) return [];
    return tour.rounds.map((round, i) => {
      const game = pgns[round.id] ?? undefined;
      const h = game?.headers;
      const isLive = !!round.ongoing && (!game || game.result === '*');
      return {
        index: i + 1,
        round,
        game,
        whiteKey: h ? playerKey(h.White, h.WhiteFideId) : undefined,
        blackKey: h ? playerKey(h.Black, h.BlackFideId) : undefined,
        result: game?.result ?? '*',
        live: isLive,
        started: !!game && (game.plies.length > 0 || !!round.finished || !!round.ongoing),
      };
    });
  }, [tour, pgns]);

  const players = useMemo(() => (tour ? buildPlayers(tour, games) : []), [tour, games]);

  return { tour, games, players, live, error, lastUpdate, streaming, loading: !tour };
}

/** Resolves after `ms`, or immediately when the signal aborts. */
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });

/** Messages between tabs sharing one live stream. */
type LiveMessage =
  | { type: 'hello' }
  | { type: 'pgn'; text: string }
  | { type: 'clock'; game: LiveGame; fetchedAt: number }
  | { type: 'status'; streaming: boolean; error?: string };

/** Live snapshot built from a streamed PGN: clocks from the last [%clk] of each side, think time from now. */
function snapshotFromPgn(g: ParsedGame, prev?: LiveGame): LiveGame {
  const last = g.plies[g.plies.length - 1];
  const clockOf = (c: 'w' | 'b') => {
    for (let i = g.plies.length - 1; i >= 0; i--) if (g.plies[i].color === c && g.plies[i].clock != null) return Math.round(g.plies[i].clock! * 100);
    return prev?.players[c === 'w' ? 0 : 1]?.clock;
  };
  return {
    id: prev?.id ?? '',
    name: prev?.name ?? `${g.headers.White} - ${g.headers.Black}`,
    fen: last ? last.fenAfter : g.startFen,
    players: (['w', 'b'] as const).map((c, i) => ({
      ...(prev?.players[i] ?? {}),
      name: g.headers[c === 'w' ? 'White' : 'Black'],
      clock: clockOf(c),
    })),
    lastMove: last?.uci,
    thinkTime: 0,
    status: g.result,
  };
}

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
