import { useEffect, useState } from 'react';
import { fmtDuration } from '../lib/analysis';
import { fetchMasters, type ExplorerResponse } from '../lib/lichess';
import type { ParsedGame } from '../lib/pgn';

interface Props {
  game: ParsedGame;
  ply: number;
  names: { w: string; b: string };
  colorOf: (c: 'w' | 'b') => string;
  onJump: (ply: number) => void;
  /** UCI moves from the start to the position shown, when it's your own line rather than the game */
  line?: string[];
}

const total = (r?: ExplorerResponse) => (r ? r.white + r.draws + r.black : 0);

/** Largest ply k such that the position after k plies still appears in the masters database. */
export function useBookDepth(game: ParsedGame) {
  const [state, setState] = useState<{ depth?: number; capped: boolean; error?: boolean }>({ capped: false });
  const ucis = game.plies.map((p) => p.uci);
  const key = ucis.slice(0, 50).join(',');
  useEffect(() => {
    let stop = false;
    (async () => {
      try {
        const hi0 = Math.min(ucis.length, 50);
        if (hi0 === 0) return setState({ depth: 0, capped: false });
        if (total(await fetchMasters(ucis.slice(0, hi0))) > 0) {
          if (!stop) setState({ depth: hi0, capped: true });
          return;
        }
        let lo = 0, hi = hi0; // games(lo) > 0, games(hi) == 0
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (total(await fetchMasters(ucis.slice(0, mid))) > 0) lo = mid;
          else hi = mid;
          if (stop) return;
        }
        if (!stop) setState({ depth: lo, capped: false });
      } catch {
        if (!stop) setState({ capped: false, error: true });
      }
    })();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

export function OpeningPanel({ game, ply, names, colorOf, onJump, line }: Props) {
  const h = game.headers;
  const book = useBookDepth(game);
  const [here, setHere] = useState<ExplorerResponse | null>(null);
  // your own line: ask the database directly (positions off the game's path may still be theory)
  const inBook = line ? line.length <= 40 : book.depth != null && ply <= book.depth;
  const ucis = (line ?? game.plies.slice(0, ply).map((p) => p.uci)).join(',');
  useEffect(() => {
    let stop = false;
    setHere(null);
    if (!inBook) return;
    fetchMasters(ucis ? ucis.split(',') : []).then((r) => !stop && setHere(r)).catch(() => {});
    return () => { stop = true; };
  }, [ucis, inBook]);

  const nextPlayed = line ? undefined : game.plies[ply]?.uci;
  const novelty = book.depth != null && !book.capped && book.depth < game.plies.length ? game.plies[book.depth] : undefined;

  // preparation indicators from the clock
  const prep = (['w', 'b'] as const).map((c) => {
    const mine = game.plies.filter((p) => p.color === c && p.spent != null);
    const firstLong = mine.find((p) => (p.spent ?? 0) >= 600);
    const fast = mine.findIndex((p) => (p.spent ?? 0) > 120);
    const first15 = mine.filter((p) => p.moveNumber <= 15).reduce((s, p) => s + (p.spent ?? 0), 0);
    return { c, firstLong, fastUntil: fast < 0 ? mine.length : fast, first15 };
  });

  const t = total(here ?? undefined);
  return (
    <div className="card">
      <h2>Theory &amp; preparation <span className="right">Lichess masters database</span></h2>
      <div style={{ fontWeight: 600 }}>{h.Opening && h.Opening !== '?' ? h.Opening : 'Opening not classified yet'}</div>
      <div className="small muted" style={{ marginBottom: 8 }}>{h.ECO && h.ECO !== '?' ? `ECO ${h.ECO}` : ''}</div>

      <div className="facts">
        <div className="fact">
          <span className="ic">◆</span>
          <span>
            {book.error
              ? 'Masters database unavailable'
              : book.depth == null
                ? 'Checking the masters database…'
                : book.capped
                  ? `Still in master practice after ${Math.ceil(book.depth / 2)} moves`
                  : novelty
                    ? <>Left master theory with <a href="#" onClick={(e) => { e.preventDefault(); onJump(novelty.ply); }}><b>{novelty.moveNumber}{novelty.color === 'w' ? '.' : '…'}{novelty.san}</b></a> by {names[novelty.color]} <span className="faint">(novelty vs. masters DB)</span></>
                    : 'Game follows known master games throughout'}
          </span>
        </div>
        {prep.map((p) => (
          <div className="fact" key={p.c} style={{ ['--pc' as string]: colorOf(p.c) }}>
            <span className="ic"><span className="pdot" style={{ background: colorOf(p.c), margin: 0 }} /></span>
            <span>
              <b>{names[p.c]}</b>:{' '}
              {p.firstLong
                ? <>first long think at <a href="#" onClick={(e) => { e.preventDefault(); onJump(p.firstLong!.ply); }}>move {p.firstLong.moveNumber}</a> ({fmtDuration(p.firstLong.spent)})</>
                : 'no 10-minute think yet'}
              {p.fastUntil > 0 && <span className="faint"> · first {p.fastUntil} moves under 2 min each</span>}
            </span>
            <span className="val" title="Clock time used on moves 1–15">{fmtDuration(p.first15)} on 1–15</span>
          </div>
        ))}
      </div>

      {inBook && here && t > 0 && (
        <div style={{ marginTop: 10 }}>
          <div className="small muted" style={{ marginBottom: 4 }}>
            This position in master games: <b className="num" style={{ color: 'var(--text-primary)' }}>{t.toLocaleString()}</b> games
          </div>
          <div className="split-bar" title={`White ${here.white} · Draw ${here.draws} · Black ${here.black}`}>
            <div style={{ flexGrow: here.white, background: 'var(--eval-white)' }} />
            <div style={{ flexGrow: here.draws, background: 'var(--surface-3)' }} />
            <div style={{ flexGrow: here.black, background: 'var(--eval-black)', border: '1px solid var(--border)' }} />
          </div>
          <div className="legend tiny" style={{ marginTop: 4 }}>
            <span>White {((here.white / t) * 100).toFixed(0)}%</span>
            <span>Draw {((here.draws / t) * 100).toFixed(0)}%</span>
            <span>Black {((here.black / t) * 100).toFixed(0)}%</span>
          </div>
          <div className="explorer-moves">
            {here.moves.slice(0, 6).map((m) => {
              const n = m.white + m.draws + m.black;
              return (
                <div className={`ex-row ${m.uci === nextPlayed ? 'played' : ''}`} key={m.uci} title={m.uci === nextPlayed ? 'Move played in this game' : ''}>
                  <span className="ex-san">{m.san}{m.uci === nextPlayed ? ' ✓' : ''}</span>
                  <span className="num muted small">{n.toLocaleString()}</span>
                  <div className="split-bar" style={{ height: 8 }}>
                    <div style={{ flexGrow: m.white, background: 'var(--eval-white)' }} />
                    <div style={{ flexGrow: m.draws, background: 'var(--surface-3)' }} />
                    <div style={{ flexGrow: m.black, background: 'var(--eval-black)' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {line && here && total(here) === 0 && <div className="small muted" style={{ marginTop: 10 }}>Your line has left master theory: no master game reached this position.</div>}
      {!line && !inBook && book.depth != null && <div className="small muted" style={{ marginTop: 10 }}>Current position is beyond master theory — the players are on their own.</div>}
    </div>
  );
}
