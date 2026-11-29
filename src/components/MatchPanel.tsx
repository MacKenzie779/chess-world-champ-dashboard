import { useMemo } from 'react';
import { MATCH } from '../config';
import { analyseGame, fmtDuration, type GameAnalysis } from '../lib/analysis';
import { getEval, useEvalVersion } from '../lib/evalStore';
import { forecastMatch, type GameProbs, type MatchGame, type MatchPlayer, type MatchScore } from '../lib/match';
import { MatchChart } from './charts';
import { gameExcitement, SHARP_MOMENT } from '../lib/excitement';

interface Props {
  players: MatchPlayer[];
  games: MatchGame[];
  score: MatchScore;
  selected?: string;
  onSelect: (roundId: string) => void;
  liveProbs?: { gameIndex: number; probs: GameProbs; weight: number };
}

const pcolor = (p?: MatchPlayer) => (p ? `var(--p${p.slot + 1})` : 'var(--text-muted)');

export function MatchPanel({ players, games, score, selected, onSelect, liveProbs }: Props) {
  const v = useEvalVersion();
  const [A, B] = players;

  const perGame = useMemo(() => {
    return games.map((g) => {
      if (!g.game || !g.game.plies.length) return undefined;
      const evals = [{ cp: 20 }, ...g.game.plies.map((p) => p.eval ?? getEval(p.fenAfter))];
      return analyseGame(g.game.plies, evals);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games, v]);

  const excite = useMemo(() => games.map((g) => (g.game?.plies.length ? gameExcitement(g.game) : undefined)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [games, v]);

  // forecast is randomised – recompute only when its inputs change meaningfully
  const liveKey = liveProbs ? `${liveProbs.gameIndex}:${liveProbs.probs.w.toFixed(2)}:${liveProbs.probs.d.toFixed(2)}` : '';
  const forecast = useMemo(
    () => forecastMatch(players, games, score, liveProbs),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [players, score.played, score.score[A?.key ?? ''], liveKey],
  );

  if (!A || !B) return null;

  const finished = games.filter((g) => g.result !== '*' && g.game);
  const avgLen = finished.length ? finished.reduce((s, g) => s + Math.ceil(g.game!.plies.length / 2), 0) / finished.length : undefined;
  const whitePts = finished.reduce((s, g) => s + (g.result === '1-0' ? 1 : g.result === '1/2-1/2' ? 0.5 : 0), 0);
  const accOf = (p: MatchPlayer) => {
    const xs: number[] = [];
    games.forEach((g, i) => {
      const a = perGame[i];
      if (!a || g.result === '*' || a.coverage < 0.9) return;
      const acc = g.whiteKey === p.key ? a.accuracy.w : a.accuracy.b;
      if (acc != null) xs.push(acc);
    });
    return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined;
  };
  const thinkOf = (p: MatchPlayer) => {
    let best: { s: number; g: number; m: string } | undefined;
    games.forEach((g) => {
      const c = g.whiteKey === p.key ? 'w' : 'b';
      for (const pl of g.game?.plies ?? []) {
        if (pl.color === c && (pl.spent ?? 0) > (best?.s ?? 0)) best = { s: pl.spent!, g: g.index, m: `${pl.moveNumber}${c === 'w' ? '.' : '…'}${pl.san}` };
      }
    });
    return best;
  };

  const need = (p: MatchPlayer) => Math.max(0, MATCH.winTarget - (score.score[p.key] ?? 0));
  const rem = score.remaining;

  return (
    <>
      <div className="ch-grid">
        <div className="card">
          <h2>Where it stands <span className="right">first to {String(MATCH.winTarget).replace('.5', '½')} wins</span></h2>
          <MatchChart
            progression={score.progression}
            players={players.map((p) => ({ key: p.key, short: p.short, color: pcolor(p) }))}
            totalGames={MATCH.games}
            target={MATCH.winTarget}
          />
          <div className="legend" style={{ marginTop: 6 }}>
            {players.map((p) => <span className="key" key={p.key}><span className="sw" style={{ background: pcolor(p) }} />{p.short}</span>)}
            <span className="key"><span className="sw" style={{ background: 'var(--good)' }} />winning line ({MATCH.winTarget})</span>
          </div>

          <div className="sub-head">If the match continues like this <span className="faint">· statistical model, {forecast ? `${(forecast.sims / 1000).toFixed(0)}k simulations` : ''}</span></div>
          {forecast && (
            <>
              <div className="split-bar" style={{ height: 26, marginBottom: 6 }}>
                {players.map((p) => (
                  <div key={p.key} style={{ flexGrow: forecast.win[p.key], background: pcolor(p), display: 'flex', alignItems: 'center', justifyContent: p.slot ? 'flex-end' : 'flex-start', padding: '0 8px', color: '#fff', fontWeight: 700, fontSize: 12 }}>
                    {forecast.win[p.key] > 0.12 ? `${(forecast.win[p.key] * 100).toFixed(0)}%` : ''}
                  </div>
                ))}
              </div>
              <div className="legend">
                {players.map((p) => (
                  <span className="key" key={p.key}><span className="sw box" style={{ background: pcolor(p) }} />{p.short} <b className="num">{(forecast.win[p.key] * 100).toFixed(1)}%</b></span>
                ))}
                <span className="key faint">goes to tiebreaks {(forecast.tiebreak * 100).toFixed(0)}%</span>
              </div>
              <div className="small muted" style={{ marginTop: 10 }}>
                Rating gap {Math.abs((A.rating ?? 0) - (B.rating ?? 0))} Elo · white-pieces bonus · draw rate {(forecast.drawRate * 100).toFixed(0)}% (prior blended with this match)
                {liveProbs ? ' · includes the live game’s engine outlook' : ''}.
              </div>
            </>
          )}
          <div className="tiles" style={{ marginTop: 12 }}>
            {players.map((p) => (
              <div className="tile" key={p.key} style={{ borderLeft: `3px solid ${pcolor(p)}` }}>
                <div className="t-label">{p.short} needs</div>
                <div className="t-value">{need(p) <= 0 ? '✓' : need(p)}</div>
                <div className="t-sub">{need(p) <= 0 ? 'match won' : `from ${rem} game${rem === 1 ? '' : 's'} (${rem ? ((need(p) / rem) * 100).toFixed(0) : '–'}% score)`}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h2>The match in numbers</h2>
          <div className="tiles">
            <div className="tile"><div className="t-label">Draws</div><div className="t-value">{score.draws}</div><div className="t-sub">of {score.played} games</div></div>
            <div className="tile"><div className="t-label">Decisive</div><div className="t-value">{score.decisive}</div><div className="t-sub">{score.played ? ((score.decisive / score.played) * 100).toFixed(0) : 0}% of games</div></div>
            <div className="tile"><div className="t-label">Avg length</div><div className="t-value">{avgLen ? avgLen.toFixed(0) : '–'}</div><div className="t-sub">moves per game</div></div>
            <div className="tile"><div className="t-label">White scores</div><div className="t-value">{finished.length ? `${((whitePts / finished.length) * 100).toFixed(0)}%` : '–'}</div><div className="t-sub">{whitePts}/{finished.length} pts</div></div>
          </div>
          <div className="h2h" style={{ marginTop: 16 }}>
            {[A, B].map((p, i) => [
              <div key={p.key + 'h'} className={`h2h-head ${i ? 'right' : ''}`} style={{ ['--pc' as string]: pcolor(p) }}>
                {p.photo ? <img src={p.photo.small} alt="" /> : <span className="ph" />}
                <div className="serif" style={{ fontSize: 20, lineHeight: 1 }}>{p.short}</div>
              </div>,
              i === 0 ? <span key="gap" /> : null,
            ])}
            {(() => {
              const accA = accOf(A), accB = accOf(B);
              const tA = thinkOf(A), tB = thinkOf(B);
              const rows: [string, string, string, 0 | 1 | null][] = [
                ['Score', String(score.score[A.key] ?? 0), String(score.score[B.key] ?? 0), null],
                ['Avg. accuracy', accA ? `${accA.toFixed(1)}%` : '–', accB ? `${accB.toFixed(1)}%` : '–', accA && accB && accA !== accB ? (accA > accB ? 0 : 1) : null],
                ['Longest think', tA ? `${fmtDuration(tA.s)} (G${tA.g})` : '–', tB ? `${fmtDuration(tB.s)} (G${tB.g})` : '–', null],
              ];
              return rows.map(([label, a, b, better]) => [
                <div key={label + 'a'} className={`h2h-v ${better === 0 ? 'better' : ''}`}>{a}</div>,
                <div key={label} className="h2h-l">{label}</div>,
                <div key={label + 'b'} className={`h2h-v right ${better === 1 ? 'better' : ''}`}>{b}</div>,
              ]);
            })()}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 'var(--gap)' }}>
        <h2>All games <span className="right">click a game to open it</span></h2>
        <div className="tbl-wrap">
          <table className="games">
            <thead>
              <tr>
                <th>#</th><th>Date</th><th>White</th><th>Black</th><th>Result</th><th>Opening</th><th>Moves</th><th>Accuracy W / B</th><th>Errors W / B</th><th title={`Average sharpness of the decisions over the whole game · sharp moments (${SHARP_MOMENT}+)`}>Excitement</th><th>Score after</th>
              </tr>
            </thead>
            <tbody>
              {games.map((g, i) => {
                const w = players.find((p) => p.key === g.whiteKey);
                const b = players.find((p) => p.key === g.blackKey);
                const a: GameAnalysis | undefined = perGame[i];
                const prog = score.progression.find((p) => p.game === g.index);
                const errs = (c: 'w' | 'b') => (a ? a.counts[c].mistake + a.counts[c].blunder : undefined);
                return (
                  <tr key={g.round.id} className={`clickable ${selected === g.round.id ? 'active' : ''}`} onClick={() => onSelect(g.round.id)}>
                    <td>{g.index}</td>
                    <td className="muted">{g.round.startsAt ? new Date(g.round.startsAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : ''}</td>
                    <td>{w && <><span className="pdot" style={{ background: pcolor(w) }} />{w.short}</>}</td>
                    <td>{b && <><span className="pdot" style={{ background: pcolor(b) }} />{b.short}</>}</td>
                    <td>{g.live ? <span className="badge live"><span className="live-dot" />live</span> : g.result === '*' ? <span className="faint">–</span> : <b>{g.result.replace('1/2-1/2', '½–½')}</b>}</td>
                    <td className="open">{g.game?.headers.Opening && g.game.headers.Opening !== '?' ? g.game.headers.Opening : ''}</td>
                    <td>{g.game?.plies.length ? Math.ceil(g.game.plies.length / 2) : ''}</td>
                    <td>{a && a.coverage > 0.9 ? `${a.accuracy.w?.toFixed(0) ?? '–'} / ${a.accuracy.b?.toFixed(0) ?? '–'}` : a ? <span className="faint">analysing…</span> : ''}</td>
                    <td>{a && a.coverage > 0.9 ? `${errs('w')} / ${errs('b')}` : ''}</td>
                    <td>{excite[i]?.ready ? <>{Math.round(excite[i]!.index ?? 0)} <span className="faint">· {excite[i]!.sharpMoments} sharp</span></> : excite[i] ? <span className="faint">analysing…</span> : ''}</td>
                    <td className="muted">{prog ? players.map((p) => prog.scores[p.key]).join(' – ') : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="tiny faint" style={{ marginTop: 6 }}>Errors = mistakes + blunders (win-probability drop ≥ 10%). Click a row to open the game.</div>
      </div>
    </>
  );
}
