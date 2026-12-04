# WCC Live Dashboard

A live dashboard for following the **FIDE World Chess Championship 2026** (Gukesh vs Sindarov, Geneva).
Everything runs in the browser: live data comes from the public Lichess broadcast API, and analysis comes
from Stockfish 19 (WASM) running locally.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/ (any static host works)
```

## What you get

**Live game**
- Board (Lichess chessground) with eval bar, last move, check highlight, flip (`F`)
- Ticking clocks with the live think time, "moves to move 40" and time-per-move needed (⚠ = time trouble)
- Captured pieces and material balance
- Board overlays: engine top-3 arrows, threats (loose / under-attacked pieces), square-control heat map

**Your own analysis**
- Move pieces on the board (drag or click) from any game position to branch into your own line. Engine, sharpness,
  at-a-glance, draw outlook and the opening explorer all follow it; the live game keeps updating in the background
- Click an engine line to play it out on the board; ←/→ step through your line, Esc returns to the game
- Right-click and drag to draw your own arrows and circles (right-click a square to mark it)
- Board sounds in the dry style of Lichess' "Standard" set (synthesised, no audio files): a "tuk" for moves, a sharper,
  louder snap for captures, "tuk-tuk" for castling, a firm mid-register "knock-knock" on check, a low final-sounding close on checkmate, a rising blip on promotion
  (check/promotion are layered on the move or capture sound), and a soft two-note bloop for game end or a live move
  arriving while you look elsewhere.
  Toggle with the speaker icon in the header

**Game result**
- Finished games show the result and how they ended: a result card in the moves column (click it to jump to the
  final position), 1 / 0 / ½ next to each player's clock, the result in the header, and a short announcement on the
  board when the final position is reached
- The reason comes from the PGN's Termination tag when present; otherwise it is worked out from the final position:
  checkmate, stalemate, insufficient material, 50-move rule, threefold repetition, draw agreed (after a repetition),
  loss on time (loser's clock at zero) or resignation; guesses are marked as inferred

**Engine**
- Stockfish 19 multi-PV (3 lines, depth 24), win/draw/loss probabilities, plus the Lichess "human" winning-chances model
- The broadcast's own `[%eval]` shown alongside
- A background engine fills in evals for every move, so the graph and accuracy work during the live game (cached in localStorage)

**Sharpness: how much it matters to find the right move**
- Live score 0–100 = expected winning chances lost by playing the 2nd/3rd-best move instead of the best
  (Stockfish searches 5 candidates; 60/40 weighting; 5% → 34, 10% → 57, 20% → 81)
- Levels: calm < 20 ≤ moderate < 40 ≤ sharp < 65 ≤ razor-sharp. **Only move** = the next-best move already loses ≥ 10%
- Candidate list with each move's cost, number of playable moves (within 3%), forcing options, loose pieces, king pressure
- Look-ahead (separate background engine, depth 14): candidates that set the opponent a sharp problem get a "↯ score"
  marker; "trap" flags a candidate whose natural reply (recapturing on the square the piece moved to) loses ≥ 15%
  winning chances, with the refutation; "Next decision" walks 4 moves down the main line and names the first sharp
  decision, who faces it and what holds (e.g. "Sindarov after 24.Bxd5+: only Kf8 holds. Trap: 24…Qxd5?? 25.Qe8#")
- Pressure meter (moves column): per player, an exponentially weighted average (weights 1, 0.7, 0.49, …) of the
  sharpness of their last 6 decisions, including the one on the board now; obvious recaptures and forced moves count
  as 0. Shows who has had the harder problems to solve lately, with a rising/easing arrow
- Excitement (moves column): the game's average decision sharpness (forced moves and obvious recaptures count as 0)
  next to every other game of the match, one bar per game, measured at the same point (first N moves) or over whole
  games once a finished game is at its final position; rank ("2nd sharpest of 5"), sharp moments (40+) and peak
  pressure per game on hover. Every game is scored from its top two engine moves so the games are comparable; the
  other games are analysed in the background (lowest priority, only while the tab is visible) and cached. The match
  table has the whole-game figure too
- Timeline of every decision in the game, with only-move moments marked found ✓ / missed ✗, per-player
  "only moves found" and the sharpest moments. Obvious recaptures and forced moves are shown faded and not counted.

**Draw watch**
- Engine draw probability, repetition counter (x/3), 50-move-rule counter, insufficient material
- Drawish signals: opposite-coloured bishops, symmetrical pawns, pawns on one wing, queens off, few pieces, balanced eval
- Syzygy tablebase verdict when ≤ 7 pieces remain (incl. cursed wins / blessed losses)

**Understanding the game**
- Position profile: mobility, centre control, territory, king-zone attacks, pawn shield, pawn islands / passed / isolated / doubled, loose pieces, imbalances, game phase
- Opening & preparation: where the game left master theory (novelty vs the Lichess masters DB), master stats for the current position, each player's first long think and fast prep streak
- Move list with time spent per move and ?! / ? / ?? markers
- Game summary: accuracy, ACPL, error counts, turning points, longest thinks
- Charts: winning chances over the game, clock times, time spent per move, material balance

**Match**
- Scoreboard with tug-of-war bar, live indicator / countdown to the next game, game tabs
- Match progression chart, Monte-Carlo match forecast (Elo + white bonus + draw rate, steered by the live game's engine outlook), points needed
- Match stats (draws, decisive games, average length, white's score, average accuracy, longest thinks) and a full games table

## Configuration

`src/config.ts` holds the broadcast id, time control and model parameters. Any other Lichess match broadcast can be
opened with `?tour=<broadcastId>`.

## Notes
- Accuracy and the ?!/?/?? thresholds follow Lichess' win-probability approach (5 / 10 / 15 % win-chance loss).
- The match forecast is a simple statistical model, not a prediction market.
- Live moves arrive over Lichess' streaming endpoint (one connection per browser, shared between tabs); clocks are
  re-synced once a minute. On HTTP 429 the app backs off for a minute.

## Deploying (Docker)

The image builds the site and serves it with an unprivileged nginx (non-root, port 8080, read-only filesystem),
with gzip, long caching for hashed assets, and security headers including a Content-Security-Policy that only
allows Lichess (data, photos) and Google Fonts.

```bash
docker compose up -d --build      # serves on 127.0.0.1:8080
```

The compose file also starts `presence`, a dependency-free Node service (`server/presence.mjs`) behind the same
nginx at `/api/presence`, for the live viewer count in the header (eye icon). One tab per browser sends a random id,
made in memory for that page load, every 25 s; an id counts until it is 75 s old or the page closes. No cookies,
nothing written to disk; the address is held in memory only to cap ids per address (20), and nginx rate-limits the
endpoint. Without the service (plain static hosting) the count is simply not shown. Locally: `npm run presence`
next to `npm run dev`.

`compose.yaml` binds to localhost so a TLS reverse proxy can sit in front of it. With Caddy, for example:

```
chess.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

To expose the container directly instead, change the port mapping to `"80:8080"`. To update after a `git pull`,
run `docker compose up -d --build` again.

On an Ubuntu host that already runs nginx and certbot, `deploy/install.sh` does everything: builds and starts the
container, obtains a Let's Encrypt certificate and installs an nginx site with HTTPS (re-run it to update):

```bash
sudo deploy/install.sh chess.example.com
```

## License and credits

This project is licensed under the **GNU General Public License v3.0 or later** (see `LICENSE`). If you serve it
publicly, the source must stay available to its users; the footer links to this repository.

- Stockfish 19 (stockfish.js build), GPL-3.0: https://stockfishchess.org, https://github.com/nmrugg/stockfish.js
- chessground (board), GPL-3.0-or-later, by Lichess: https://github.com/lichess-org/chessground
- cburnett piece set by Colin M.L. Burnett (via chessground)
- chess.js, BSD-2-Clause; React, MIT
- Fonts: Geist, Geist Mono, Instrument Serif (SIL Open Font License), served by Google Fonts
- Live data: the public Lichess broadcast, masters database and tablebase APIs; player photos by Dominik Töpfer / Lichess

Unofficial fan project, not affiliated with or endorsed by FIDE or Lichess.
