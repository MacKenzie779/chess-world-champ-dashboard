import { fmtDuration } from '../lib/analysis';
import { RESULT_TEXT, type GameEnd } from '../lib/termination';

interface Props {
  end: GameEnd;
  names: { w: string; b: string };
  colorOf: (c: 'w' | 'b') => string;
  /** total thinking time of both players, seconds */
  thinking: number;
  /** the board already shows the final position */
  atEnd: boolean;
  onShow: () => void;
}

/** The result of a finished game, and how it ended – at the top of the moves column. */
export function GameOverCard({ end, names, colorOf, thinking, atEnd, onShow }: Props) {
  const accent = end.winner ? colorOf(end.winner) : 'var(--muted)';
  return (
    <button
      className="go-card"
      style={{ ['--wc' as string]: accent }}
      onClick={onShow}
      disabled={atEnd}
      title={atEnd ? undefined : 'Show the final position'}
    >
      <span className="go-result">{RESULT_TEXT[end.result]}</span>
      <span className="go-body">
        <span className="go-title">
          {end.winner ? <><span className="pdot" style={{ background: accent }} />{names[end.winner]} wins</> : 'Draw'}
          <span className="go-reason"> · {end.reason}</span>
        </span>
        <span className="go-sub">
          {end.moves} moves · {fmtDuration(thinking)} of thinking
          {end.inferred ? ' · reason inferred from the final position' : ''}
          {!atEnd ? ' · show final position →' : ''}
        </span>
      </span>
    </button>
  );
}
