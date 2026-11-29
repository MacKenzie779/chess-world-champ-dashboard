import { useState } from 'react';
import { MIN_DECISIONS, type MatchExcitement } from '../hooks/useExcitement';
import { SHARP_MOMENT } from '../lib/excitement';
import { Tooltip, useWidth } from './charts';

interface Props {
  data: MatchExcitement;
  /** short player name by player key */
  nameOf: (key?: string) => string | undefined;
  onSelect: (roundId: string) => void;
}

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const moves = (plies: number) => Math.ceil(plies / 2);

/**
 * Excitement of the viewed game next to the other games of the match: one bar per game, height = average
 * sharpness of its decisions up to the same point. The viewed game is highlighted.
 */
export function ExcitementMeter({ data, nameOf, onSelect }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const { rows, current, rank, ranked, cut, pending } = data;
  if (!current) return null;

  const early = current.exc.decisions < MIN_DECISIONS;
  const H = 26;
  const n = rows.length;
  const slot = Math.min(30, width / Math.max(n, 6));
  const barW = Math.max(6, slot - 4);
  const max = Math.max(20, ...rows.map((r) => (r.exc.ready ? r.exc.index ?? 0 : 0))) * 1.1;
  const y = (v: number) => H - (v / max) * H;
  const stretch = cut == null ? 'whole games' : `first ${moves(cut)} moves`;

  const verdict = early
    ? <>from move {moves(MIN_DECISIONS)}</>
    : !current.exc.ready
      ? 'analysing…'
      : ranked < 2
        ? pending > 0 ? 'analysing other games…' : 'first game'
        : rank === 1
          ? <><b>sharpest</b> of {ranked}</>
          : rank === ranked
            ? <><b>calmest</b> of {ranked}</>
            : <><b>{ordinal(rank!)}</b> sharpest of {ranked}</>;
  const caption = early || !current.exc.ready ? undefined
    : `avg sharpness ${Math.round(current.exc.index ?? 0)} · ${current.exc.sharpMoments} sharp moment${current.exc.sharpMoments === 1 ? '' : 's'} · ${stretch}`;

  const hr = hover != null ? rows[hover] : undefined;
  return (
    <div className="excite">
      <div className="mini-label">
        <span title={`Average sharpness of every decision (forced moves and obvious recaptures count as 0), compared at the same point of each game. Sharp moments: decisions scoring ${SHARP_MOMENT}+.`}>Excitement</span>
        <span className={rank === 1 && !early ? 'ex-verdict hot' : 'ex-verdict'}>{verdict}</span>
      </div>
      <div className="chart" ref={ref}>
        <svg width={width} height={H + 13} role="img" aria-label="Excitement per game">
          <line x1={0} x2={n * slot} y1={H - 0.5} y2={H - 0.5} stroke="var(--line-strong)" />
          {rows.map((r, i) => {
            const isCur = r === current;
            const x = i * slot + (slot - barW) / 2;
            const v = r.exc.index ?? 0;
            const ok = r.exc.ready && !(isCur && early);
            return (
              <g key={r.game.round.id}>
                {ok ? (
                  <path
                    d={roundedTop(x, y(v), barW, H - y(v))}
                    fill={isCur ? 'var(--sharp)' : 'var(--muted)'}
                    opacity={isCur ? 1 : hover === i ? 0.75 : 0.42}
                  />
                ) : (
                  <rect x={x + 0.5} y={H - 8.5} width={barW - 1} height={8} rx={2} fill="none" stroke="var(--faint)" strokeDasharray="2 2" />
                )}
                <text x={i * slot + slot / 2} y={H + 11} textAnchor="middle" className={isCur ? 'ex-n cur' : 'ex-n'}>{r.game.index}</text>
                <rect className="hit" x={i * slot} y={-6} width={slot} height={H + 19}
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                  onClick={() => !isCur && onSelect(r.game.round.id)} />
              </g>
            );
          })}
        </svg>
        {hr && (
          <Tooltip x={Math.min(Math.max(hover! * slot + slot / 2, 90), width - 90)} y={0}>
            <div className="tt-title">
              Game {hr.game.index} · {nameOf(hr.game.whiteKey) ?? 'White'}–{nameOf(hr.game.blackKey) ?? 'Black'}
              {hr.game.live ? ' · live' : hr.game.result !== '*' ? ` · ${hr.game.result.replace('1/2-1/2', '½–½')}` : ''}
            </div>
            {hr.exc.ready ? (
              <>
                <div className="tt-row">Average sharpness <b>{Math.round(hr.exc.index ?? 0)}</b></div>
                <div className="tt-row">Sharp moments ({SHARP_MOMENT}+) <b>{hr.exc.sharpMoments}</b></div>
                {hr.exc.peakPressure && (
                  <div className="tt-row">Peak pressure <b>{Math.round(hr.exc.peakPressure.value)} · {nameOf(hr.exc.peakPressure.mover === 'w' ? hr.game.whiteKey : hr.game.blackKey)}</b></div>
                )}
                <div className="tt-row">Compared <b>{hr === current ? (cut == null ? 'whole game' : `first ${moves(cut)} moves`) : hr.whole ? `whole game (${moves(hr.exc.decisions)} moves)` : `first ${moves(hr.exc.decisions)} moves`}</b></div>
              </>
            ) : (
              <div className="tt-row">Analysing… <b>{hr.exc.analysed} / {hr.exc.decisions}</b></div>
            )}
          </Tooltip>
        )}
      </div>
      {(caption || pending > 0) && (
        <div className="ex-cap">{caption}{pending > 0 && ranked >= 1 ? `${caption ? ' · ' : ''}comparing ${pending} positions` : ''}</div>
      )}
    </div>
  );
}

/** A bar with 4px rounded top corners, anchored to the baseline. */
function roundedTop(x: number, y: number, w: number, h: number) {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
