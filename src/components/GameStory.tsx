import { useMemo } from 'react';
import { fmtDuration, type GameAnalysis } from '../lib/analysis';
import type { MatchPlayer } from '../lib/match';
import type { Eval, ParsedGame } from '../lib/pgn';
import { isRealDecision } from '../lib/sharpness';
import { keyMoments, storyLead, type Moment } from '../lib/story';
import type { Decision } from '../hooks/useSharpness';
import { GameTimeline, TONE_COLOR } from './GameTimeline';
import { useBookDepth } from './OpeningPanel';

interface Props {
  game: ParsedGame;
  analysis: GameAnalysis;
  evals: (Eval | undefined)[];
  decisions: Decision[];
  names: { w: string; b: string };
  players: { w?: MatchPlayer; b?: MatchPlayer };
  colorOf: (c: 'w' | 'b') => string;
  current: number;
  /** show a position on the board (and bring the board into view) */
  onShow: (ply: number) => void;
  pending: number;
}

const KIND_LABEL: Record<Moment['kind'], string> = {
  theory: 'Theory', think: 'Think', only: 'Only move', error: 'Error', clock: 'Clock',
  control: 'Time control', queens: 'Trade', endgame: 'Phase', repetition: 'Repetition', result: 'Result',
};

/** Chapter 1: how the game unfolded – summary, synchronized timeline, key moments, head-to-head. */
export function GameStory({ game, analysis, evals, decisions, names, players, colorOf, current, onShow, pending }: Props) {
  const book = useBookDepth(game);
  const input = { game, analysis, evals, decisions, bookDepth: book.depth, bookCapped: book.capped, names };
  const moments = useMemo(() => keyMoments(input), [game, analysis, decisions, book.depth, book.capped]); // eslint-disable-line react-hooks/exhaustive-deps
  const lead = useMemo(() => storyLead(input, moments), [moments, evals]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <p className="story-lead">{lead.join(' ')}</p>
      {pending > 0 && <div className="tiny faint" style={{ margin: '-6px 4px 12px' }}>Analysing {pending} positions in the background, so the story fills in as the engine works.</div>}

      <div className="card">
        <h2>Move by move <span className="right">hover to compare · click to show the position · numbers match the key moments</span></h2>
        <GameTimeline plies={game.plies} evals={evals} analysis={analysis} decisions={decisions} moments={moments} current={current} names={names} colorOf={colorOf} onSelect={onShow} />
        <div className="legend" style={{ marginTop: 10, paddingLeft: 104 }}>
          <span className="key"><span className="sw" style={{ background: colorOf('w') }} />{names.w} (White)</span>
          <span className="key"><span className="sw" style={{ background: colorOf('b') }} />{names.b} (Black)</span>
          <span className="key"><span className="sw dot" style={{ background: 'var(--serious)' }} />mistake</span>
          <span className="key"><span className="sw dot" style={{ background: 'var(--critical)' }} />blunder</span>
          <span className="key"><span className="sw" style={{ background: 'none', borderTop: '2px dashed var(--muted)', height: 0 }} />move 40 (time control)</span>
        </div>
      </div>

      <div className="ch-grid">
        <div className="card">
          <h2>Key moments <span className="right">{moments.length}{game.result === '*' ? ' so far' : ''}</span></h2>
          {moments.length === 0 ? <div className="empty">Nothing notable yet.</div> : (
            <ol className="moments">
              {moments.map((m, i) => (
                <li key={`${m.kind}-${m.ply}-${i}`} onClick={() => onShow(m.jump)} className={current === m.jump ? 'active' : ''}>
                  <span className="m-num" style={{ borderColor: TONE_COLOR[m.tone] }}>{i + 1}</span>
                  <div className="m-body">
                    <div className="m-title">
                      {m.who && <span className="pdot" style={{ background: colorOf(m.who) }} />}
                      {m.title}
                    </div>
                    <div className="m-detail">{m.detail}</div>
                  </div>
                  <span className="m-kind">{KIND_LABEL[m.kind]}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <HeadToHead game={game} analysis={analysis} decisions={decisions} names={names} players={players} colorOf={colorOf} />
      </div>
    </>
  );
}

/* ------------------------------------------------------------------------------------------- */

function HeadToHead({ game, analysis, decisions, names, players, colorOf }: Pick<Props, 'game' | 'analysis' | 'decisions' | 'names' | 'players' | 'colorOf'>) {
  const plies = game.plies;
  const side = (c: 'w' | 'b') => {
    const mine = plies.filter((p) => p.color === c);
    const timed = mine.filter((p) => p.spent != null);
    const used = timed.reduce((s, p) => s + p.spent!, 0);
    const real = decisions.filter((d) => d.mover === c && isRealDecision(d.sharp));
    const only = real.filter((d) => d.sharp!.onlyMove);
    const longest = [...timed].sort((a, b) => b.spent! - a.spent!)[0];
    return {
      acc: analysis.accuracy[c],
      acpl: analysis.acpl[c],
      errors: analysis.counts[c],
      onlyFound: only.filter((d) => d.found).length,
      only: only.length,
      sharp: real.length ? real.reduce((s, d) => s + d.sharp!.score, 0) / real.length : undefined,
      used,
      perMove: timed.length ? used / timed.length : undefined,
      longest,
    };
  };
  const W = side('w'), B = side('b');
  type Row = { label: string; w: string; b: string; better?: 'w' | 'b'; title?: string };
  const cmp = (a: number | undefined, b: number | undefined, higher: boolean): 'w' | 'b' | undefined =>
    a == null || b == null || Math.abs(a - b) < 1e-9 ? undefined : (a > b) === higher ? 'w' : 'b';
  const rows: Row[] = [
    { label: 'Accuracy', w: W.acc != null ? `${W.acc.toFixed(1)}%` : '–', b: B.acc != null ? `${B.acc.toFixed(1)}%` : '–', better: cmp(W.acc, B.acc, true), title: 'Lichess-style accuracy from winning chances lost per move' },
    { label: 'Avg. centipawn loss', w: W.acpl != null ? W.acpl.toFixed(0) : '–', b: B.acpl != null ? B.acpl.toFixed(0) : '–', better: cmp(W.acpl, B.acpl, false) },
    { label: '?! / ? / ??', w: `${W.errors.inaccuracy} / ${W.errors.mistake} / ${W.errors.blunder}`, b: `${B.errors.inaccuracy} / ${B.errors.mistake} / ${B.errors.blunder}`, title: 'Inaccuracies / mistakes / blunders' },
    { label: 'Only moves found', w: W.only ? `${W.onlyFound} / ${W.only}` : '–', b: B.only ? `${B.onlyFound} / ${B.only}` : '–', title: 'Positions where only one move held' },
    { label: 'Avg. sharpness faced', w: W.sharp != null ? W.sharp.toFixed(0) : '–', b: B.sharp != null ? B.sharp.toFixed(0) : '–', title: 'How critical their decisions were on average' },
    { label: 'Time used', w: fmtDuration(W.used), b: fmtDuration(B.used) },
    { label: 'Avg. per move', w: fmtDuration(W.perMove), b: fmtDuration(B.perMove) },
    { label: 'Longest think', w: W.longest ? `${fmtDuration(W.longest.spent)}` : '–', b: B.longest ? `${fmtDuration(B.longest.spent)}` : '–' },
  ];

  const head = (c: 'w' | 'b') => {
    const p = players[c];
    return (
      <div className={`h2h-head ${c === 'b' ? 'right' : ''}`} style={{ ['--pc' as string]: colorOf(c) }}>
        {p?.photo ? <img src={p.photo.small} alt="" /> : <span className="ph" />}
        <div>
          <div className="serif" style={{ fontSize: 20, lineHeight: 1 }}>{names[c]}</div>
          <div className="tiny muted">{c === 'w' ? 'White' : 'Black'}</div>
        </div>
      </div>
    );
  };

  return (
    <div className="card sticky">
      <h2>Head to head <span className="right">this game</span></h2>
      <div className="h2h">
        {head('w')}
        <span />
        {head('b')}
        {rows.map((r) => [
          <div key={r.label + 'w'} className={`h2h-v ${r.better === 'w' ? 'better' : ''}`}>{r.w}</div>,
          <div key={r.label} className="h2h-l" title={r.title}>{r.label}</div>,
          <div key={r.label + 'b'} className={`h2h-v right ${r.better === 'b' ? 'better' : ''}`}>{r.b}</div>,
        ])}
      </div>
    </div>
  );
}
