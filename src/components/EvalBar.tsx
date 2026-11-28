import { evalWinPct, formatEval } from '../lib/analysis';
import type { Eval } from '../lib/pgn';

/** Thin vertical bar beside the board. Height of the white fill = White's winning chances. */
export function EvalBar({ ev, orientation }: { ev?: Eval; orientation: 'white' | 'black' }) {
  const w = evalWinPct(ev) ?? 50;
  return (
    <div className="eval-bar" title={`Eval ${formatEval(ev)} · White winning chances ${w.toFixed(0)}%`}>
      <div className="white-fill" style={orientation === 'white' ? { bottom: 0, height: `${w}%` } : { top: 0, height: `${w}%` }} />
      <div className="mid" />
    </div>
  );
}
