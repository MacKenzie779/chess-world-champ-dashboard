import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { Chess } from 'chess.js';
import { useBroadcast, useNow } from './hooks/useBroadcast';
import { useGameEvals, useLiveAnalysis } from './hooks/useEngine';
import { useGameSharpness, useLiveSharpness } from './hooks/useSharpness';
import { useLookahead } from './hooks/useLookahead';
import { isRealDecision, tension as tensionOf, type Sharpness } from './lib/sharpness';
import { computePressure, type PressureSample } from './lib/pressure';
import { PressureMeter } from './components/PressureMeter';
import { SharpnessPanel } from './components/SharpnessPanel';
import { analyseGame, formatEval } from './lib/analysis';
import { getEval, useBgProgress } from './lib/evalStore';
import { isSoundEnabled, play, setSoundEnabled, soundsForSan } from './lib/sound';
import { fetchTablebase, type TablebaseResponse } from './lib/lichess';
import { matchScore, type MatchPlayer } from './lib/match';
import { positionKey, sideToMove, type Eval } from './lib/pgn';
import { analysePosition, capturedPieces } from './lib/position';
import { MATCH, SOURCE_URL } from './config';
import { Board, playMove } from './components/Board';
import { ExploreBar, type Exploration, type LineMove } from './components/ExploreBar';
import { EvalBar } from './components/EvalBar';
import { PlayerBar } from './components/PlayerBar';
import { EnginePanel } from './components/EnginePanel';
import { MoveList } from './components/MoveList';
import { DrawWatch } from './components/DrawWatch';
import { PositionPanel } from './components/PositionPanel';
import { OpeningPanel } from './components/OpeningPanel';
import { GameStory } from './components/GameStory';
import { Masthead } from './components/Masthead';
import { GameOverCard } from './components/GameOverCard';
import { gameEnd, RESULT_TEXT } from './lib/termination';
import { drawSignals } from './lib/draw';
import { GlancePanel } from './components/GlancePanel';
import { IconFirst, IconFlip, IconLast, IconNext, IconPrev } from './components/icons';
import { MatchPanel } from './components/MatchPanel';
import { MiniEval } from './components/charts';
import { ExcitementMeter } from './components/ExcitementMeter';
import { useMatchExcitement } from './hooks/useExcitement';

type Theme = 'dark' | 'light';
function initialTheme(): Theme {
  try {
    const t = localStorage.getItem('wcc-dashboard:theme');
    if (t === 'dark' || t === 'light') return t;
  } catch { /* ignore */ }
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export default function App() {
  const bc = useBroadcast();
  const now = useNow(1000);
  const [selRound, setSelRound] = useState<string>();
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [engineOn, setEngineOn] = useState(true);
  const [overlays, setOverlays] = useState({ best: true, threats: false, control: false });
  const [theme, setTheme] = useState<Theme>(initialTheme);
  /** your own analysis line branching off the game (null = following the game) */
  const [explore, setExplore] = useState<Exploration | null>(null);
  const [sound, setSound] = useState(isSoundEnabled);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('wcc-dashboard:theme', theme); } catch { /* ignore */ }
  }, [theme]);

  // ---------------------------------------------------------------- selection
  const defaultRound = useMemo(() => {
    const live = bc.games.find((g) => g.live && g.started);
    if (live) return live.round.id;
    const started = bc.games.filter((g) => g.started);
    return (started[started.length - 1] ?? bc.games[0])?.round.id;
  }, [bc.games]);
  const roundId = selRound ?? defaultRound;
  const mg = bc.games.find((g) => g.round.id === roundId);
  const game = mg?.game;
  const plies = game?.plies ?? [];
  const latest = plies.length;
  const ply = viewPly == null ? latest : Math.max(0, Math.min(viewPly, latest));
  const atLatest = ply === latest;
  const gameFen = game ? (ply === 0 ? game.startFen : plies[ply - 1].fenAfter) : new Chess().fen();
  const fen = explore ? (explore.cursor === 0 ? explore.baseFen : explore.line[explore.cursor - 1].fen) : gameFen;
  const turn = sideToMove(fen);

  const selectRound = useCallback((id: string) => {
    setSelRound(id);
    setViewPly(null);
    setExplore(null);
  }, []);
  const goto = useCallback((p: number) => {
    setExplore(null);
    setViewPly(p >= latest ? null : Math.max(0, p));
  }, [latest]);
  /** jump to a position from further down the page and scroll the board into view */
  const show = useCallback((p: number) => {
    goto(p);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [goto]);

  // ---------------------------------------------------------------- your own analysis on the board
  const extendLine = (moves: LineMove[]) => {
    if (!moves.length) return;
    if (explore) {
      setExplore({ ...explore, line: [...explore.line.slice(0, explore.cursor), ...moves], cursor: explore.cursor + 1 });
    } else {
      setViewPly(ply); // pin the game position the line branches from, even while the live game moves on
      setExplore({ basePly: ply, baseFen: fen, line: moves, cursor: 1, followLive: viewPly == null });
    }
  };
  const onBoardMove = (from: string, to: string) => {
    const m = playMove(fen, from, to) as LineMove | null;
    if (!m) return;
    if (!explore && plies[ply]?.uci === m.uci) return goto(ply + 1); // that's the game's own next move
    if (explore && explore.line[explore.cursor]?.uci === m.uci) return setExplore({ ...explore, cursor: explore.cursor + 1 });
    extendLine([m]);
  };
  const onPlayLine = (pv: string[]) => {
    const moves: LineMove[] = [];
    let f = fen;
    for (const u of pv) {
      const m = playMove(f, u.slice(0, 2), u.slice(2, 4), u[4]) as LineMove | null;
      if (!m) break;
      moves.push(m);
      f = m.fen;
    }
    extendLine(moves);
  };
  const exitExplore = useCallback(() => {
    setExplore((e) => {
      if (e?.followLive) setViewPly(null);
      return null;
    });
  }, []);

  // ---------------------------------------------------------------- players
  const players = useMemo(() => {
    const feds: Record<string, string> = {};
    for (const p of bc.live?.game.players ?? []) if (p.fideId && p.fed) feds[String(p.fideId)] = p.fed;
    return bc.players.map((p) => ({ ...p, fed: p.fed ?? (p.fideId ? feds[p.fideId] : undefined) ?? FALLBACK_FED[p.fideId ?? ''] }));
  }, [bc.players, bc.live]);
  const whiteP = players.find((p) => p.key === mg?.whiteKey);
  const blackP = players.find((p) => p.key === mg?.blackKey);
  const colorOf = useCallback(
    (c: 'w' | 'b') => {
      const p = c === 'w' ? whiteP : blackP;
      return p ? `var(--p${p.slot + 1})` : 'var(--text-muted)';
    },
    [whiteP, blackP],
  );
  const names = { w: whiteP?.short ?? game?.headers.White ?? 'White', b: blackP?.short ?? game?.headers.Black ?? 'Black' };
  const score = useMemo(() => matchScore(players, bc.games), [players, bc.games]);

  // ---------------------------------------------------------------- engine & evals
  const chess = useMemo(() => new Chess(fen), [fen]);
  const terminal = chess.isCheckmate() ? 'Checkmate' : chess.isStalemate() ? 'Stalemate' : chess.isInsufficientMaterial() ? 'Draw (material)' : undefined;
  const engine = useLiveAnalysis(fen, engineOn && !terminal);
  const evals = useGameEvals(game, engineOn);
  const analysis = useMemo(() => analyseGame(plies, evals), [plies, evals]);
  const bgPending = useBgProgress();
  const prevPly = ply > 0 ? plies[ply - 1] : undefined;
  const lastLine = explore && explore.cursor > 0 ? explore.line[explore.cursor - 1] : undefined;
  const prevMove = explore ? (lastLine && { to: lastLine.to, capture: lastLine.captured }) : prevPly && { to: prevPly.to, capture: !!prevPly.captured };
  const liveSharp = useLiveSharpness(fen, engine, prevMove);
  const look = useLookahead(fen, engine, engineOn && !terminal);

  const decisions = useGameSharpness(game, analysis);
  // pressure: weighted sharpness of each player's recent decisions, up to and including the one on the board
  const pressure = useMemo(() => {
    const score = (s?: Sharpness) => (s ? (isRealDecision(s) ? s.score : 0) : undefined);
    const samples: PressureSample[] = [];
    decisions.slice(0, ply).forEach((d) => {
      const v = score(d.sharp);
      if (v != null) samples.push({ mover: d.mover, score: v });
    });
    const now = score(liveSharp.sharp);
    if (now != null && !terminal) samples.push({ mover: turn, score: now });
    return computePressure(samples);
  }, [decisions, ply, liveSharp.sharp, turn, terminal]);
  const excitement = useMatchExcitement(bc.games, roundId, ply, atLatest, engineOn);
  const nameOfKey = useCallback((key?: string) => players.find((p) => p.key === key)?.short, [players]);
  const top = engine?.lines[0];
  const curEval: Eval | undefined = top && top.depth >= 10 ? { cp: top.cp, mate: top.mate } : explore ? getEval(fen) : evals[ply];

  // ---------------------------------------------------------------- position facts
  const insights = useMemo(() => analysePosition(fen), [fen]);
  const captured = useMemo(() => capturedPieces(fen), [fen]);
  const tension = useMemo(() => tensionOf(fen), [fen]);
  const repetition = useMemo(() => {
    const keys = [
      game?.startFen ?? fen,
      ...plies.slice(0, ply).map((p) => p.fenAfter),
      ...(explore ? explore.line.slice(0, explore.cursor).map((m) => m.fen) : []),
    ].map(positionKey);
    const counts = new Map<string, number>();
    const lastPly = new Map<string, number>();
    keys.forEach((k, i) => { counts.set(k, (counts.get(k) ?? 0) + 1); lastPly.set(k, i); });
    const repeated = [...counts.entries()].filter(([, n]) => n >= 2).map(([k, n]) => ({ ply: lastPly.get(k)!, count: n })).sort((a, b) => a.ply - b.ply);
    return { count: counts.get(positionKey(fen)) ?? 1, repeated };
  }, [game, plies, ply, fen, explore]);

  const [tb, setTb] = useState<{ fen: string; r: TablebaseResponse | null }>();
  useEffect(() => {
    if (insights.pieceCount > 7) return;
    let stop = false;
    fetchTablebase(fen).then((r) => !stop && setTb({ fen, r })).catch(() => !stop && setTb({ fen, r: null }));
    return () => { stop = true; };
  }, [fen, insights.pieceCount]);

  const matchDraws = useMemo(() => {
    const drawn = bc.games.filter((g) => g.result === '1/2-1/2' && g.game);
    return {
      draws: score.draws,
      played: score.played,
      avgDrawMoves: drawn.length ? drawn.reduce((s, g) => s + Math.ceil(g.game!.plies.length / 2), 0) / drawn.length : undefined,
    };
  }, [bc.games, score]);

  // ---------------------------------------------------------------- clocks
  const live = bc.live && bc.live.roundId === mg?.round.id ? bc.live : undefined;
  const liveMatches = !!live && mg?.live && atLatest && positionKey(live.game.fen) === positionKey(fen) && live.game.status === '*';
  const clockFor = (c: 'w' | 'b'): { clock?: number; thinking?: number } => {
    if (liveMatches && live) {
      const lp = live.game.players[c === 'w' ? 0 : 1];
      const base = lp?.clock != null ? lp.clock / 100 : undefined;
      if (c === turn && base != null) {
        const thinking = (live.game.thinkTime ?? 0) + (now - live.fetchedAt) / 1000;
        return { clock: base - thinking, thinking };
      }
      return { clock: base };
    }
    let v: number | undefined = MATCH.tc.base;
    for (const p of plies.slice(0, ply)) if (p.color === c && p.clock != null) v = p.clock;
    return { clock: v };
  };
  const movesMade = (c: 'w' | 'b') => plies.slice(0, ply).filter((p) => p.color === c).length;

  // ---------------------------------------------------------------- board drawings
  const shapes = useMemo(() => {
    const s: DrawShape[] = [];
    if (overlays.best && engine && engine.depth >= 8 && !terminal) {
      engine.lines.slice(0, 3).forEach((l, i) => {
        const u = l.pv[0];
        if (!u) return;
        s.push({ orig: u.slice(0, 2) as Key, dest: u.slice(2, 4) as Key, brush: i === 0 ? 'green' : i === 1 ? 'paleGreen' : 'paleGrey', modifiers: { lineWidth: i === 0 ? 10 : 6 } });
      });
    }
    if (overlays.threats) {
      for (const t of insights.threats) s.push({ orig: t.attacker as Key, dest: t.target as Key, brush: 'red', modifiers: { lineWidth: 5 } });
    }
    return s;
  }, [overlays, engine, insights, terminal]);
  const squareClasses = useMemo(() => {
    const m = new Map<string, string>();
    if (overlays.control) {
      for (const [sq, v] of Object.entries(insights.control)) {
        if (v >= 2) m.set(sq, 'ctl-w2');
        else if (v === 1) m.set(sq, 'ctl-w1');
        else if (v === -1) m.set(sq, 'ctl-b1');
        else if (v <= -2) m.set(sq, 'ctl-b2');
      }
    }
    if (overlays.threats) for (const t of insights.threats) m.set(t.target, `${m.get(t.target) ?? ''} hang`.trim());
    return m;
  }, [overlays, insights]);

  // ---------------------------------------------------------------- sounds
  // a move sound whenever the board advances by exactly one move (your move, stepping forward, a live move)
  const prevFen = useRef<string>();
  useEffect(() => {
    const prev = prevFen.current;
    prevFen.current = fen;
    if (!prev || prev === fen) return;
    let mv: { san: string; before: string } | undefined;
    if (explore && explore.cursor > 0) {
      const m = explore.line[explore.cursor - 1];
      mv = { san: m.san, before: explore.cursor === 1 ? explore.baseFen : explore.line[explore.cursor - 2].fen };
    } else if (!explore && ply > 0) {
      mv = { san: plies[ply - 1].san, before: plies[ply - 1].fenBefore };
    }
    if (!mv || positionKey(mv.before) !== positionKey(prev)) return; // a jump, not a single move
    soundsForSan(mv.san).forEach(play);
  }, [fen]); // eslint-disable-line react-hooks/exhaustive-deps

  // a soft chime when a live move arrives while the board shows something else
  const liveGame = bc.games.find((g) => g.live && g.started);
  const livePlies = liveGame?.game ? liveGame.game.plies.length : undefined;
  const prevLivePlies = useRef<number>();
  useEffect(() => {
    if (livePlies == null) return;
    const prev = prevLivePlies.current;
    prevLivePlies.current = livePlies;
    if (prev == null || livePlies <= prev) return;
    const following = !explore && liveGame?.round.id === roundId && viewPly == null;
    if (!following) play('notify');
  }, [livePlies]); // eslint-disable-line react-hooks/exhaustive-deps

  // the game you're watching just ended
  const prevResult = useRef<{ id?: string; result?: string }>({});
  useEffect(() => {
    const prev = prevResult.current;
    prevResult.current = { id: mg?.round.id, result: mg?.result };
    // (a checkmate already played its own sound with the final move)
    const mated = mg?.game?.plies[mg.game.plies.length - 1]?.san.includes('#');
    if (prev.id === mg?.round.id && prev.result === '*' && mg?.result && mg.result !== '*' && !mated) play('end');
  }, [mg?.round.id, mg?.result]);

  // ---------------------------------------------------------------- navigation (shared by buttons and keys)
  // inside your own line these step through the line; otherwise through the game
  const lineEnd = explore ? explore.line.length : 0;
  const nav = {
    canBack: explore ? explore.cursor > 0 : ply > 0,
    canForward: explore ? explore.cursor < lineEnd : !atLatest,
    start: () => (explore ? setExplore({ ...explore, cursor: 0 }) : goto(0)),
    back: () => (explore ? setExplore({ ...explore, cursor: Math.max(0, explore.cursor - 1) }) : goto(ply - 1)),
    forward: () => (explore ? setExplore({ ...explore, cursor: Math.min(lineEnd, explore.cursor + 1) }) : goto(ply + 1)),
    end: () => (explore ? setExplore({ ...explore, cursor: lineEnd }) : setViewPly(null)),
  };
  const navRef = useRef(nav);
  navRef.current = nav;

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const n = navRef.current;
      if (e.key === 'ArrowLeft') { n.back(); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { n.forward(); e.preventDefault(); }
      else if (e.key === 'Home') n.start();
      else if (e.key === 'End') n.end();
      else if (e.key === 'Escape') exitExplore();
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'));
      else if (e.key === 'l') setEngineOn((x) => !x);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exitExplore]);

  // ---------------------------------------------------------------- live probabilities for the match model
  const liveProbs = useMemo(() => {
    const lg = bc.games.find((g) => g.live && g.started);
    if (!lg || lg.round.id !== roundId || !atLatest || !top?.wdl) return undefined;
    const [w, d, b] = top.wdl.map((x) => x / 1000);
    return { gameIndex: lg.index, probs: { w, d, b }, weight: Math.min(0.7, 0.2 + latest / 120) };
  }, [bc.games, roundId, atLatest, top?.wdl?.[0], top?.wdl?.[1], latest]);

  if (bc.loading) {
    return <div className="loading">{bc.error ?? 'Connecting to the broadcast…'}</div>;
  }

  const top_ = orientation === 'white' ? 'b' : 'w';
  const bottom_ = orientation === 'white' ? 'w' : 'b';
  const ended = gameEnd(game);
  const bar = (c: 'w' | 'b') => {
    const p: MatchPlayer | undefined = c === 'w' ? whiteP : blackP;
    const { clock, thinking } = clockFor(c);
    const opp = c === 'w' ? 'b' : 'w';
    return (
      <PlayerBar
        player={p}
        name={p?.short ?? names[c]}
        rating={game?.headers[c === 'w' ? 'WhiteElo' : 'BlackElo']}
        side={c}
        clock={clock}
        running={!!liveMatches && turn === c}
        thinking={thinking}
        movesMade={movesMade(c)}
        captured={captured[opp]}
        materialAdv={c === 'w' ? insights.materialDiff : -insights.materialDiff}
        result={ended ? (ended.winner ? (ended.winner === c ? '1' : '0') : '½') : undefined}
      />
    );
  };
  const lastPly = ply > 0 ? plies[ply - 1] : undefined;
  const hasGame = !!game && (!!mg?.started || plies.length > 0);
  const drawPct = top?.wdl ? Math.round(top.wdl[1] / 10) : undefined;
  const toggle = (k: keyof typeof overlays) => setOverlays((o) => ({ ...o, [k]: !o[k] }));

  return (
    <>
      <Masthead
        eventName={bc.tour?.tour.name ?? 'World Championship'}
        location={bc.tour?.tour.info?.location}
        players={players}
        score={score}
        games={bc.games}
        current={mg}
        selected={roundId}
        onSelect={selectRound}
        now={now}
        streaming={bc.streaming}
        lastUpdate={bc.lastUpdate}
        theme={theme}
        onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        sound={sound}
        onToggleSound={() => { setSoundEnabled(!sound); setSound(!sound); }}
        lichessUrl={mg?.round.url ?? bc.tour?.tour.url}
      />
      {bc.error && <div className="err-bar">{bc.error}</div>}

      {!hasGame || !game ? (
        <div className="below">
          <div className="card empty" style={{ marginTop: 14 }}>
            <div className="serif" style={{ fontSize: 26, marginBottom: 6 }}>Game {mg?.index} hasn't started</div>
            {mg?.round.startsAt
              ? `${new Date(mg.round.startsAt).toLocaleString(undefined, { weekday: 'long', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} your time · ${names.w} has White`
              : 'No game data yet.'}
          </div>
        </div>
      ) : (
        <main className="stage">
          {/* ---------------- board */}
          <div className="board-col">
            {bar(top_)}
            <div className="board-row">
              <EvalBar ev={curEval} orientation={orientation} />
              <Board
                fen={fen}
                orientation={orientation}
                lastMove={explore ? (lastLine ? [lastLine.from, lastLine.to] : undefined) : lastPly ? [lastPly.from, lastPly.to] : undefined}
                check={insights.inCheck ? (turn === 'w' ? 'white' : 'black') : false}
                shapes={shapes}
                squareClasses={squareClasses}
                onMove={onBoardMove}
                exploring={!!explore}
                overlay={ended && !explore && atLatest ? (
                  <div key={mg?.round.id} className="board-end" style={{ ['--wc' as string]: ended.winner ? colorOf(ended.winner) : 'var(--muted)' }}>
                    <b className="mono">{RESULT_TEXT[ended.result]}</b> {ended.winner ? `${names[ended.winner]} wins` : 'Draw'} · {ended.short}
                  </div>
                ) : null}
              />
            </div>
            {bar(bottom_)}
            <div className="ctrl">
              <button className="icon-btn" onClick={nav.start} disabled={!nav.canBack} title={explore ? 'Start of your line (Home)' : 'Start (Home)'} aria-label="Start"><IconFirst /></button>
              <button className="icon-btn" onClick={nav.back} disabled={!nav.canBack} title="Back (←)" aria-label="Back"><IconPrev /></button>
              <button className="icon-btn" onClick={nav.forward} disabled={!nav.canForward} title="Forward (→)" aria-label="Forward"><IconNext /></button>
              <button className="icon-btn" onClick={nav.end} disabled={!nav.canForward} title={explore ? 'End of your line (End)' : 'Latest (End)'} aria-label="Latest"><IconLast /></button>
              {explore
                ? <button className="pill-explore" onClick={exitExplore} title="Back to the game (Esc)">Your line · back to game</button>
                : mg?.live && !atLatest && <button className="pill-live" onClick={() => setViewPly(null)}><span className="dot-live" />live</button>}
              <span className="grow" />
              <div className="seg" role="group" aria-label="Board overlays">
                <button className={overlays.best ? 'on' : ''} onClick={() => toggle('best')} title="Arrows for the engine's top 3 moves">Arrows</button>
                <button className={overlays.threats ? 'on' : ''} onClick={() => toggle('threats')} title="Loose pieces: attacked and undefended, or attacked by a cheaper piece">Threats</button>
                <button className={overlays.control ? 'on' : ''} onClick={() => toggle('control')} title={`Square control – light: White controls, dark: Black controls (White ${insights.w.territory} vs Black ${insights.b.territory} squares)`}>Control</button>
              </div>
              <button className="icon-btn" onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} title="Flip board (F)" aria-label="Flip board"><IconFlip /></button>
            </div>
          </div>

          {/* ---------------- engine + sharpness */}
          <div className="panel analysis-col">
            <EnginePanel
              fen={fen}
              result={engine}
              enabled={engineOn}
              onToggle={() => setEngineOn((x) => !x)}
              broadcastEval={!explore && ply > 0 ? plies[ply - 1].eval : undefined}
              gameOver={terminal}
              onPlayLine={onPlayLine}
            />
            <SharpnessPanel
              sharp={liveSharp.sharp}
              depth={liveSharp.depth}
              source={liveSharp.source}
              moverName={names[turn]}
              tension={tension}
              loose={insights.w.hanging.length + insights.b.hanging.length}
              kingZoneAttacks={insights[turn].king.zoneAttacks}
              engineOn={engineOn}
              gameOver={!!terminal}
              look={look}
              names={names}
              fen={fen}
              pressure={<PressureMeter pressure={pressure} names={names} colorOf={colorOf} />}
            />
            <GlancePanel
              game={game}
              ply={ply}
              insights={insights}
              names={names}
              clocks={{ w: clockFor('w').clock, b: clockFor('b').clock }}
              drawPct={drawPct}
              drawSignals={drawSignals(insights, repetition.count, curEval)}
            />
          </div>

          {/* ---------------- moves */}
          <div className="panel moves-col">
            {explore && (
              <ExploreBar
                explore={explore}
                baseLabel={explore.basePly === 0 ? 'the start' : `${plies[explore.basePly - 1].moveNumber}${plies[explore.basePly - 1].color === 'w' ? '.' : '…'}${plies[explore.basePly - 1].san}`}
                onCursor={(i) => setExplore({ ...explore, cursor: i })}
                onExit={exitExplore}
              />
            )}
            <MoveList plies={plies} current={ply} onSelect={goto} analysis={analysis} colorOf={colorOf} />
            {ended && (
              <GameOverCard
                end={ended!}
                names={names}
                colorOf={colorOf}
                thinking={plies.reduce((s, p) => s + (p.spent ?? 0), 0)}
                atEnd={!explore && atLatest}
                onShow={() => goto(latest)}
              />
            )}
            <div className="moves-foot">
              <ExcitementMeter data={excitement} nameOf={nameOfKey} onSelect={selectRound} />
              <div className="mini-label"><span>Winning chances</span><span className="mono">{formatEval(curEval)}</span></div>
              <MiniEval plies={plies} evals={evals} current={ply} onSelect={goto} />
              <div className="draw-line">
                <span>draw <b>{drawPct != null ? `${drawPct}%` : '–'}</b></span>
                <span className={repetition.count >= 2 ? 'hot' : ''}>repetition <b>{repetition.count}/3</b></span>
                <span className={insights.halfmoveClock >= 40 ? 'hot' : ''}>50-move <b>{Math.floor(insights.halfmoveClock / 2)}/50</b></span>
                {insights.oppositeBishops && <span className="hot"><b>opp. bishops</b></span>}
                <span>{insights.phase.toLowerCase()}</span>
              </div>
            </div>
          </div>
        </main>
      )}

      <div className="below">
        {hasGame && game && mg && (
          <>
            <div className="section-head">
              <span className="kicker">Chapter 1 · Game {mg.index}</span>
              <h3>How the game unfolded</h3>
            </div>
            <GameStory
              game={game}
              analysis={analysis}
              evals={evals}
              decisions={decisions}
              names={names}
              players={{ w: whiteP, b: blackP }}
              colorOf={colorOf}
              current={ply}
              onShow={show}
              pending={engineOn ? bgPending : 0}
            />

            <div className="section-head">
              <span className="kicker">Chapter 2 · {explore ? 'your own line' : lastPly ? `after ${lastPly.moveNumber}${lastPly.color === 'w' ? '.' : '…'}${lastPly.san}` : 'starting position'} · follows the board</span>
              <h3>The position on the board</h3>
            </div>
            <div className="three-grid">
              <OpeningPanel game={game} ply={ply} names={names} colorOf={colorOf} onJump={show}
                line={explore ? [...plies.slice(0, explore.basePly).map((p) => p.uci), ...explore.line.slice(0, explore.cursor).map((m) => m.uci)] : undefined} />
              <PositionPanel insights={insights} whiteName={names.w} blackName={names.b} />
              <DrawWatch
                insights={insights}
                repetition={repetition}
                engineTop={top}
                ev={curEval}
                tablebase={tb?.fen === fen ? tb.r : undefined}
                tbLoading={insights.pieceCount <= 7 && tb?.fen !== fen}
                matchDraws={matchDraws}
              />
            </div>
          </>
        )}

        <div className="section-head">
          <span className="kicker">Chapter {hasGame ? 3 : 1} · {score.played} of {MATCH.games} games played</span>
          <h3>The match</h3>
        </div>
        <MatchPanel players={players} games={bc.games} score={score} selected={roundId} onSelect={selectRound} liveProbs={liveProbs} />

        <footer className="footer">
          <p className="disclaimer">
            Unofficial fan project, not affiliated with or endorsed by FIDE or Lichess. Live games come from the public{' '}
            <a href={bc.tour?.tour.url ?? 'https://lichess.org/broadcast'} target="_blank" rel="noreferrer">Lichess broadcast</a> of the event;
            openings from the Lichess masters database, endgames from the Lichess tablebase.
            {bc.tour?.photos && Object.keys(bc.tour.photos).length > 0 ? ' Player photos: Dominik Töpfer / Lichess.' : ''}
          </p>
          <div className="footer-links">
            <span>Engine: <a href="https://stockfishchess.org" target="_blank" rel="noreferrer">Stockfish 19</a> (GPL-3.0), running in your browser</span>
            <a href={SOURCE_URL} target="_blank" rel="noreferrer">Source code (GPL-3.0)</a>
            {bc.tour?.tour.info?.regulations && <a href={bc.tour.tour.info.regulations} target="_blank" rel="noreferrer">Regulations</a>}
            <span><span className="kbd">←</span> <span className="kbd">→</span> moves · <span className="kbd">F</span> flip · <span className="kbd">L</span> engine</span>
          </div>
        </footer>
      </div>
    </>
  );
}

/** Federation fallback when no live round JSON is available. */
const FALLBACK_FED: Record<string, string> = { '46616543': 'IND', '14205483': 'UZB' };
