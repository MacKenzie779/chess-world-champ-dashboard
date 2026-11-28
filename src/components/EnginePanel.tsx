import { evalWinPct, formatEval } from '../lib/analysis';
import { pvToSan, type EngineResult } from '../lib/engine';
import type { Eval } from '../lib/pgn';

interface Props {
  fen: string;
  result?: EngineResult;
  enabled: boolean;
  onToggle: () => void;
  broadcastEval?: Eval;
  gameOver?: string;
  /** play an engine line on the board */
  onPlayLine?: (pv: string[]) => void;
}

function fmtNodes(n?: number) {
  if (!n) return '';
  if (n > 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n > 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
}

function pvText(fen: string, pv: string[]) {
  const { san, startMove, whiteFirst } = pvToSan(fen, pv, 12);
  let mv = startMove;
  let white = whiteFirst;
  return san.map((s, i) => {
    const t = white ? `${mv}.${s}` : i === 0 ? `${mv}…${s}` : s;
    if (!white) mv++;
    white = !white;
    return t;
  });
}

export function EnginePanel({ fen, result, enabled, onToggle, broadcastEval, gameOver, onPlayLine }: Props) {
  const top = result?.lines[0];
  const ev: Eval | undefined = top ? { cp: top.cp, mate: top.mate } : broadcastEval;
  const wdl = top?.wdl;
  const win = evalWinPct(ev);
  return (
    <section className="sec">
      <div className="sec-head">
        <span className="sec-title">Engine</span>
        <span className="sec-meta">
          {!enabled ? 'off' : top ? <>Stockfish 19 · depth <span className="mono">{result?.depth}</span>{result?.nps ? <> · <span className="mono">{fmtNodes(result.nps)}</span> n/s</> : null}</> : 'starting…'}
        </span>
        <button className={`switch ${enabled ? 'on' : ''}`} onClick={onToggle} title="Local engine on/off (L)" aria-label="Toggle engine" />
      </div>

      {gameOver ? (
        <div className="eng-top"><div className="big-num" style={{ fontSize: 30 }}>{gameOver}</div></div>
      ) : (
        <>
          <div className="eng-top">
            <div className="big-num">{formatEval(ev)}</div>
            <div className="eng-chances">
              {wdl ? (
                <>
                  <div className="wdl" title="Stockfish's win / draw / loss expectation">
                    <span style={{ flexGrow: wdl[0], background: 'var(--eval-white)' }} />
                    <span style={{ flexGrow: wdl[1], background: 'var(--panel-3)' }} />
                    <span style={{ flexGrow: wdl[2], background: 'var(--eval-black)', boxShadow: 'inset 0 0 0 1px var(--line-strong)' }} />
                  </div>
                  <div className="wdl-legend">
                    <span>White <b>{(wdl[0] / 10).toFixed(0)}%</b></span>
                    <span>draw <b>{(wdl[1] / 10).toFixed(0)}%</b></span>
                    <span>Black <b>{(wdl[2] / 10).toFixed(0)}%</b></span>
                  </div>
                </>
              ) : (
                <div className="wdl-legend" style={{ marginTop: 0 }}>{enabled ? 'calculating…' : 'turn the engine on for live analysis'}</div>
              )}
            </div>
          </div>
          {win != null && (
            <div className="small muted practical" style={{ marginBottom: 8 }} title="Lichess win-probability model fitted on human games – more realistic for practical chances than engine WDL">
              Practical chances <span className="mono" style={{ color: 'var(--text)' }}>{win.toFixed(0)}–{(100 - win).toFixed(0)}</span>
              {broadcastEval && <> · broadcast eval <span className="mono">{formatEval(broadcastEval)}</span></>}
            </div>
          )}
          {result?.lines.slice(0, 3).map((l) => {
            const parts = pvText(fen, l.pv);
            return (
              <div className="pv" key={l.multipv} onClick={() => onPlayLine?.(l.pv.slice(0, 12))} title="Play this line on the board">
                <span className="pv-eval">{formatEval({ cp: l.cp, mate: l.mate })}</span>
                <span className="pv-moves" title={parts.join(' ')}><b>{parts[0]}</b> {parts.slice(1).join(' ')}</span>
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}
