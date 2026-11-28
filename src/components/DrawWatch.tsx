import type { EngineLine } from '../lib/engine';
import type { TablebaseResponse } from '../lib/lichess';
import type { Eval } from '../lib/pgn';
import type { PositionInsights } from '../lib/position';
import { evalToCp } from '../lib/analysis';

interface Props {
  insights: PositionInsights;
  repetition: { count: number; repeated: { ply: number; count: number }[] };
  engineTop?: EngineLine;
  ev?: Eval;
  tablebase?: TablebaseResponse | null;
  tbLoading: boolean;
  matchDraws: { draws: number; played: number; avgDrawMoves?: number };
}

type Level = 'good' | 'warn' | 'crit' | 'off';
const ICON: Record<Level, string> = { good: '●', warn: '▲', crit: '■', off: '○' };

function Fact({ level, label, value }: { level: Level; label: React.ReactNode; value?: React.ReactNode }) {
  return (
    <div className="fact">
      <span className={`ic ${level}`}>{ICON[level]}</span>
      <span>{label}</span>
      {value != null && <span className="val">{value}</span>}
    </div>
  );
}

function tbText(tb: TablebaseResponse, turn: 'w' | 'b'): { text: string; level: Level } {
  const mover = turn === 'w' ? 'White' : 'Black';
  const other = turn === 'w' ? 'Black' : 'White';
  const dtz = tb.dtz != null ? ` (DTZ ${Math.abs(tb.dtz)})` : '';
  switch (tb.category) {
    case 'draw': return { text: 'Theoretical draw', level: 'crit' };
    case 'win': return { text: `${mover} wins with best play${dtz}`, level: 'off' };
    case 'loss': return { text: `${other} wins with best play${dtz}`, level: 'off' };
    case 'cursed-win': return { text: `${mover} "wins" but only beyond the 50-move rule → draw`, level: 'crit' };
    case 'blessed-loss': return { text: `${other} "wins" but only beyond the 50-move rule → draw`, level: 'crit' };
    default: return { text: tb.category, level: 'warn' };
  }
}

export function DrawWatch({ insights: pi, repetition, engineTop, ev, tablebase, tbLoading, matchDraws }: Props) {
  const drawPct = engineTop?.wdl ? engineTop.wdl[1] / 10 : undefined;
  const cp = evalToCp(ev);
  const queensOff = pi.w.counts.q + pi.b.counts.q === 0;
  const factors = [
    pi.oppositeBishops,
    pi.symmetricPawns,
    pi.pawnsOnOneWing,
    queensOff,
    pi.pieceCount <= 12,
    cp != null && Math.abs(cp) < 50,
    repetition.count >= 2,
    pi.halfmoveClock >= 40,
  ].filter(Boolean).length;

  return (
    <div className="card">
      <h2>
        Draw outlook
        <span className="right small faint">{factors} drawish signal{factors === 1 ? '' : 's'}</span>
      </h2>

      <div style={{ marginBottom: 10 }}>
        <div className="small muted" style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Engine draw probability</span>
          <b className="num" style={{ color: 'var(--text-primary)' }}>{drawPct != null ? `${drawPct.toFixed(0)}%` : '—'}</b>
        </div>
        <div className="meter" style={{ marginTop: 4 }}>
          <div style={{ width: `${drawPct ?? 0}%`, background: 'var(--text-secondary)' }} />
        </div>
      </div>

      <div className="facts">
        {pi.checkmate && <Fact level="off" label="Checkmate" />}
        {pi.stalemate && <Fact level="crit" label="Stalemate — draw" />}
        {pi.insufficient && <Fact level="crit" label="Insufficient mating material — draw" />}
        <Fact
          level={repetition.count >= 3 ? 'crit' : repetition.count === 2 ? 'warn' : 'off'}
          label={repetition.count >= 3 ? 'Threefold repetition reached' : repetition.count === 2 ? 'Position has occurred twice — one more is a draw claim' : 'Repetition'}
          value={`${repetition.count}× / 3`}
        />
        <Fact
          level={pi.halfmoveClock >= 80 ? 'crit' : pi.halfmoveClock >= 40 ? 'warn' : 'off'}
          label="50-move rule counter"
          value={`${Math.floor(pi.halfmoveClock / 2)} / 50 moves`}
        />
        <Fact level={pi.oppositeBishops ? 'warn' : 'off'} label="Opposite-coloured bishops" value={pi.oppositeBishops ? 'yes' : 'no'} />
        <Fact level={pi.symmetricPawns ? 'warn' : 'off'} label="Symmetrical pawn structure" value={pi.symmetricPawns ? 'yes' : 'no'} />
        <Fact level={pi.pawnsOnOneWing ? 'warn' : 'off'} label="All pawns on one wing" value={pi.pawnsOnOneWing ? 'yes' : 'no'} />
        <Fact level={queensOff ? 'warn' : 'off'} label="Queens traded" value={queensOff ? 'yes' : 'no'} />
        <Fact level={pi.pieceCount <= 12 ? 'warn' : 'off'} label="Pieces on the board" value={`${pi.pieceCount} / 32`} />
        <Fact level={cp != null && Math.abs(cp) < 50 ? 'warn' : 'off'} label="Balanced evaluation (|eval| < 0.50)" value={cp != null ? (cp / 100).toFixed(2) : '—'} />
        {pi.pieceCount <= 7 && (
          <Fact
            level={tablebase ? tbText(tablebase, pi.turn).level : 'off'}
            label={<>Tablebase: {tbLoading ? 'checking…' : tablebase ? tbText(tablebase, pi.turn).text : 'unavailable'}</>}
          />
        )}
      </div>

      {repetition.repeated.length > 0 && (
        <div className="small muted" style={{ marginTop: 8 }}>
          Repeated positions so far: {repetition.repeated.map((r) => `ply ${r.ply} (${r.count}×)`).join(', ')}
        </div>
      )}

      <div className="small muted" style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
        Match so far: <b style={{ color: 'var(--text-primary)' }}>{matchDraws.draws}</b> of {matchDraws.played} games drawn
        {matchDraws.avgDrawMoves ? ` · average draw ${matchDraws.avgDrawMoves.toFixed(0)} moves` : ''}
      </div>
      <div className="tiny faint" style={{ marginTop: 6 }}>
        ▲ = drawish signal · ■ = draw / draw claim imminent · signals are heuristics, the engine % is Stockfish's own estimate
      </div>
    </div>
  );
}
