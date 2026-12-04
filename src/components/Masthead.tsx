import { MATCH } from '../config';
import { fmtDuration } from '../lib/analysis';
import type { MatchGame, MatchPlayer, MatchScore } from '../lib/match';
import { pointsFor } from '../lib/match';
import { IconExternal, IconEye, IconMoon, IconMute, IconSound, IconSun } from './icons';
import { gameEnd, RESULT_TEXT } from '../lib/termination';
import { useViewers } from '../lib/presence';

const fmtScore = (n: number) => (n % 1 ? `${Math.floor(n) || ''}½` : String(n));

function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
}

interface Props {
  eventName: string;
  location?: string;
  players: MatchPlayer[];
  score: MatchScore;
  games: MatchGame[];
  current?: MatchGame;
  selected?: string;
  onSelect: (roundId: string) => void;
  now: number;
  streaming: boolean;
  lastUpdate?: number;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  sound: boolean;
  onToggleSound: () => void;
  lichessUrl?: string;
}

export function Masthead(p: Props) {
  const [A, B] = p.players;
  const sa = A ? p.score.score[A.key] ?? 0 : 0;
  const sb = B ? p.score.score[B.key] ?? 0 : 0;
  const liveGame = p.games.find((x) => x.live && x.started);
  const next = p.games.find((g) => !g.round.finished && !g.live && (g.round.startsAt ?? 0) > p.now);
  const g = p.current;
  const opening = g?.game?.headers.Opening && g.game.headers.Opening !== '?' ? g.game.headers.Opening.split(':')[0] : undefined;
  const winner = p.players.find((x) => x.key === p.score.winner);
  const ended = gameEnd(g?.game);
  const viewers = useViewers();

  const side = (pl: MatchPlayer | undefined, right: boolean) =>
    pl && (
      <div className={`sl-player ${right ? 'right' : ''}`} style={{ ['--pc' as string]: `var(--p${pl.slot + 1})` }}>
        {pl.photo ? <img className="sl-photo" src={pl.photo.small} alt="" /> : <div className="sl-photo" />}
        <div className="sl-meta">
          <div className="sl-name">{pl.short}</div>
          <div className="sl-role">{pl.slot === 0 ? 'Champion' : 'Challenger'} · <span className="mono">{pl.rating}</span></div>
        </div>
      </div>
    );

  return (
    <header className="mast">
      <div className="mast-left">
        <div className="mast-event">{p.eventName}{p.location ? ` · ${p.location}` : ''} <span className="unofficial" title="Fan project, not affiliated with FIDE or Lichess">unofficial</span></div>
        <div className="mast-game">
          {g ? <>Game {g.index}{ended ? <span className="mast-result"><span className="mono">{RESULT_TEXT[ended.result]}</span> {ended.short}</span> : null}{opening ? <span className="muted" style={{ fontWeight: 400 }}>{opening}</span> : null}</> : null}
          {winner ? <span className="badge">{winner.short} wins the match</span>
            : liveGame && liveGame !== g ? <button className="badge live" style={{ border: 0, cursor: 'pointer' }} onClick={() => p.onSelect(liveGame.round.id)}><span className="dot-live" />Game {liveGame.index} is live</button>
            : !g?.live && next ? <span className="muted" style={{ fontWeight: 400 }}>· next game in <span className="mono">{countdown((next.round.startsAt ?? 0) - p.now)}</span></span>
            : null}
        </div>
      </div>

      <div className="scoreline">
        {side(A, false)}
        <div className="sl-score" title={`First to ${MATCH.winTarget} points wins · ${p.score.played} of ${MATCH.games} games played`}>
          <div className="sl-digits">
            <span>{fmtScore(sa)}</span><span className="sep">–</span><span>{fmtScore(sb)}</span>
          </div>
          <div className="tug">
            <span style={{ width: `${(sa / MATCH.games) * 100}%`, background: 'var(--p1)' }} />
            <span style={{ width: `${(sb / MATCH.games) * 100}%`, background: 'var(--p2)' }} />
          </div>
        </div>
        {side(B, true)}
      </div>

      <div className="mast-right">
        <div className="games-strip" role="tablist" aria-label="Games">
          {p.games.map((gm) => {
            const white = p.players.find((x) => x.key === gm.whiteKey);
            const winnerKey = gm.result === '1-0' ? gm.whiteKey : gm.result === '0-1' ? gm.blackKey : undefined;
            const wp = p.players.find((x) => x.key === winnerKey);
            const pts = A ? pointsFor(gm, A.key) : undefined;
            const title = [
              `Game ${gm.index}`,
              white ? `${white.short} has White` : '',
              gm.live ? 'live now' : gm.result !== '*' ? `result ${gm.result.replace('1/2-1/2', '½–½')}` : gm.round.startsAt ? new Date(gm.round.startsAt).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '',
            ].filter(Boolean).join(' · ');
            return (
              <button
                key={gm.round.id}
                role="tab"
                aria-selected={p.selected === gm.round.id}
                className={`gcell ${p.selected === gm.round.id ? 'active' : ''} ${!gm.started && !gm.live ? 'future' : ''}`}
                onClick={() => p.onSelect(gm.round.id)}
                title={title}
              >
                <span className="gn">{gm.index}</span>
                {gm.live ? <span className="dot-live" />
                  : gm.result === '1/2-1/2' ? <span className="gr">½</span>
                  : wp ? <span className="gdot" style={{ background: `var(--p${wp.slot + 1})` }} title={pts === 1 ? A.short : B?.short} />
                  : <span className="gr">·</span>}
              </button>
            );
          })}
        </div>
        <span className="mast-sep" />
        {viewers != null && (
          <span className="viewers" title={`${viewers} ${viewers === 1 ? 'browser has' : 'browsers have'} this dashboard open right now`} aria-label={`${viewers} watching`}>
            <IconEye /><span className="mono">{viewers.toLocaleString()}</span>
          </span>
        )}
        {p.streaming && (
          <span className="stream" title="Moves are pushed by Lichess the moment they are played">
            <span className="dot-live" />
            {p.lastUpdate ? <span className="mono">{fmtDuration((p.now - p.lastUpdate) / 1000)}</span> : 'live'}
          </span>
        )}
        <button className="icon-btn" onClick={p.onToggleSound} title={p.sound ? 'Mute board sounds' : 'Turn board sounds on'} aria-label="Toggle sound" aria-pressed={p.sound}>
          {p.sound ? <IconSound /> : <IconMute />}
        </button>
        <button className="icon-btn" onClick={p.onToggleTheme} title={p.theme === 'dark' ? 'Light theme' : 'Dark theme'} aria-label="Toggle theme">
          {p.theme === 'dark' ? <IconSun /> : <IconMoon />}
        </button>
        {p.lichessUrl && (
          <a className="icon-btn" href={p.lichessUrl} target="_blank" rel="noreferrer" title="Open on Lichess" aria-label="Open on Lichess"><IconExternal /></a>
        )}
      </div>
    </header>
  );
}
