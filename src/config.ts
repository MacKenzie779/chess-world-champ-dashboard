/**
 * Match configuration. The Lichess broadcast tour id can be overridden with
 * `?tour=<id>` in the URL, so the dashboard works for any Lichess match broadcast.
 */
const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');

export const TOUR_ID = params.get('tour') ?? 'qfkdt8mn'; // FIDE World Chess Championship 2026

export const MATCH = {
  /** classical games scheduled */
  games: 14,
  /** points needed to win the match outright */
  winTarget: 7.5,
  /** 120 min / 40 moves + 30 min / rest + 30 s increment from move 41 */
  tc: {
    base: 120 * 60,
    controlMove: 40,
    controlBonus: 30 * 60,
    incrementFrom: 41,
    increment: 30,
  },
};

/** Elo bonus for having the white pieces at elite level (used by the match model). */
export const WHITE_ADVANTAGE_ELO = 35;
/** Prior draw rate of classical World Championship games (used by the match model). */
export const PRIOR_DRAW_RATE = 0.62;

export const POLL_MS = {
  /** tour metadata (round list, photos) – the live game itself arrives through a stream */
  tour: 120_000,
  /** re-sync the live clocks / think time from the round JSON */
  clockSync: 60_000,
};

export const ENGINE = {
  liveDepth: 24,
  /** candidate moves searched live (sharpness uses all, the engine panel shows the top 3) */
  multiPv: 5,
  backgroundDepth: 14,
};

/** Fixed identity colours per player slot (entity → colour, never by rank or piece colour). */
export const PLAYER_SLOT_VARS = ['--p1', '--p2'] as const;

/** Where the source code lives (GPL-3.0: the source must be available to everyone the app is served to). */
export const SOURCE_URL = 'https://github.com/MacKenzie779/chess-world-champ-dashboard';
