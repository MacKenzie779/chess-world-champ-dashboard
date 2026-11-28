import { PRESSURE_WINDOW, type PlayerPressure } from '../lib/pressure';

interface Props {
  pressure: Record<'w' | 'b', PlayerPressure>;
  names: { w: string; b: string };
  colorOf: (c: 'w' | 'b') => string;
}

function trend(p: PlayerPressure) {
  if (p.value == null || p.prev == null) return '';
  const d = p.value - p.prev;
  return d >= 4 ? '↑' : d <= -4 ? '↓' : '';
}

/** Two bars growing outward from the centre: the sharpness each player has had to cope with lately. */
export function PressureMeter({ pressure, names, colorOf }: Props) {
  const { w, b } = pressure;
  const has = w.value != null || b.value != null;
  const diff = (b.value ?? 0) - (w.value ?? 0);
  const top = Math.max(w.value ?? 0, b.value ?? 0);
  const leaning = has && top >= 20 && Math.abs(diff) >= 8;
  const verdict = !has
    ? 'needs a few analysed moves'
    : top < 20
      ? 'little pressure on either side'
      : !leaning
        ? 'about even'
        : `${diff > 0 ? names.b : names.w} under more pressure`;

  const side = (c: 'w' | 'b', p: PlayerPressure) => (
    <div className={`pm-side ${c}`} title={`${names[c]}: weighted sharpness of their last ${Math.min(p.samples, PRESSURE_WINDOW)} decisions${trend(p) ? ` (${trend(p) === '↑' ? 'rising' : 'easing'})` : ''}`}>
      <span className="pm-name">{names[c]}</span>
      <span className="pm-val mono">{p.value != null ? Math.round(p.value) : '–'}<span className="pm-trend">{trend(p)}</span></span>
      <div className="pm-track">
        <div className="pm-fill" style={{ width: `${Math.min(100, p.value ?? 0)}%`, background: colorOf(c) }} />
      </div>
    </div>
  );

  return (
    <div className="pressure">
      <div className="mini-label">
        <span title={`Exponentially weighted average sharpness of each player's last ${PRESSURE_WINDOW} decisions, including the one on the board now`}>Pressure</span>
        <span className={leaning ? 'pm-verdict hot' : 'pm-verdict'}>{verdict}</span>
      </div>
      <div className="pm-row">
        {side('w', w)}
        <span className="pm-mid" />
        {side('b', b)}
      </div>
    </div>
  );
}
