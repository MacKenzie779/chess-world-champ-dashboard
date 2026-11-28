import { MATCH } from '../config';
import { fmtClock, fmtDuration } from '../lib/analysis';
import type { MatchPlayer } from '../lib/match';

const FED_TO_ISO: Record<string, string> = {
  IND: 'IN', UZB: 'UZ', NOR: 'NO', USA: 'US', CHN: 'CN', FRA: 'FR', GER: 'DE', NED: 'NL', RUS: 'RU',
  ENG: 'GB', ESP: 'ES', ITA: 'IT', HUN: 'HU', POL: 'PL', ARM: 'AM', AZE: 'AZ', IRI: 'IR', UKR: 'UA',
};
export function flag(fed?: string) {
  const iso = fed ? FED_TO_ISO[fed] : undefined;
  if (!iso) return '';
  return String.fromCodePoint(...[...iso].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

const GLYPH: Record<string, string> = { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

interface Props {
  player?: MatchPlayer;
  name: string;
  rating?: string;
  side: 'w' | 'b';
  clock?: number;
  running: boolean;
  thinking?: number;
  movesMade: number;
  captured: string[];
  materialAdv: number;
  /** final score of this player when the game is over */
  result?: '1' | '0' | '½';
}

/** One player row above/below the board: identity, captured material, clock and time-control pressure. */
export function PlayerBar(p: Props) {
  const color = p.player ? `var(--p${p.player.slot + 1})` : 'var(--faint)';
  const toControl = !p.result && p.movesMade < MATCH.tc.controlMove ? MATCH.tc.controlMove - p.movesMade : 0;
  const perMove = toControl && p.clock != null ? p.clock / toControl : undefined;
  const pressure = perMove != null && perMove < 120;
  const low = p.clock != null && p.clock < 5 * 60;
  return (
    <div className="prow" style={{ ['--pc' as string]: color }}>
      {p.player?.photo ? <img className="prow-photo" src={p.player.photo.small} alt="" /> : <div className="prow-photo" />}
      <div className="prow-id">
        <div className="prow-name">
          <span className="nm">{p.name}</span>
          <span className="tt">{p.player?.title} <span className="mono">{p.rating}</span> {flag(p.player?.fed)}</span>
        </div>
        <div className="prow-sub">
          <span>{p.side === 'w' ? 'White' : 'Black'}</span>
          {p.captured.length > 0 && (
            <span className="captured" title="Material captured">
              {p.captured.map((c, i) => <span key={i}>{GLYPH[c]}</span>)}
              {p.materialAdv > 0 && <span className="mat-adv">+{p.materialAdv}</span>}
            </span>
          )}
        </div>
      </div>
      {p.result && <span className={`prow-result ${p.result === '1' ? 'win' : p.result === '0' ? 'loss' : 'draw'}`} title={p.result === '1' ? 'Won' : p.result === '0' ? 'Lost' : 'Draw'}>{p.result}</span>}
      <div className="clock-box">
        <div className="clock-note">
          {p.running && p.thinking != null && <span>thinking <b>{fmtDuration(p.thinking)}</b></span>}
          {toControl > 0 && (
            <span className={pressure ? 'warn' : ''} title={`${toControl} moves to make before the move-40 time control`}>
              {toControl} to TC{perMove != null ? ` · ${fmtDuration(perMove)}/move` : ''}
            </span>
          )}
        </div>
        <div className={`clock ${p.running ? 'running' : ''} ${low ? 'low' : ''}`}>{fmtClock(p.clock)}</div>
      </div>
    </div>
  );
}
