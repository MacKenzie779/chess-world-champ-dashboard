import { LEVEL_LABEL, PLAYABLE_MARGIN, type Sharpness } from '../lib/sharpness';

interface Props {
  sharp?: Sharpness;
  depth?: number;
  source: 'live' | 'cache' | 'none';
  moverName: string;
  tension: { captures: number; checks: number };
  loose: number;
  kingZoneAttacks: number;
  engineOn: boolean;
  gameOver?: boolean;
}

const BANDS = [
  { from: 0, to: 20, label: 'calm' },
  { from: 20, to: 40, label: 'moderate' },
  { from: 40, to: 65, label: 'sharp' },
  { from: 65, to: 100, label: 'razor-sharp' },
];

/** Segmented 0–100 gauge in the analysis hue; the band names under it carry the meaning. */
function Gauge({ score }: { score: number }) {
  return (
    <>
      <div className="gauge" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(score)}>
        {BANDS.map((b) => (
          <span key={b.label}><i style={{ width: `${Math.max(0, Math.min(1, (score - b.from) / (b.to - b.from))) * 100}%` }} /></span>
        ))}
      </div>
      <div className="gauge-labels">
        {BANDS.map((b) => <span key={b.label} className={score >= b.from && (score < b.to || b.to === 100) ? 'on' : ''}>{b.label}</span>)}
      </div>
    </>
  );
}

export function SharpnessPanel({ sharp, depth, source, moverName, tension, loose, kingZoneAttacks, engineOn, gameOver }: Props) {
  if (gameOver) return null;
  const maxLoss = Math.max(15, ...(sharp?.candidates.map((c) => Math.min(c.loss, 60)) ?? [0]));
  return (
    <section className="sec">
      <div className="sec-head">
        <span className="sec-title">Sharpness</span>
        <span className="sec-meta">
          {sharp ? <>{moverName} to move · depth <span className="mono">{depth}</span>{source === 'cache' ? ' · cached' : ''}</> : ''}
        </span>
      </div>

      {!sharp ? (
        <div className="empty">{engineOn ? 'Comparing candidate moves…' : 'Turn the engine on to measure sharpness.'}</div>
      ) : sharp.level === 'forced' ? (
        <div className="sh-top">
          <div className="big-num">—</div>
          <div><div className="sh-level">Forced</div><div className="small muted" style={{ marginTop: 6 }}>Only one legal move.</div></div>
        </div>
      ) : (
        <>
          <div className="sh-top">
            <div className="big-num">{Math.round(sharp.score)}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span className="sh-level">{LEVEL_LABEL[sharp.level]}</span>
                {sharp.onlyMove && !sharp.obvious && <span className="tag only">only move</span>}
                {sharp.obvious && <span className="tag">obvious recapture</span>}
              </div>
              <Gauge score={sharp.score} />
            </div>
          </div>

          <p className="sh-text">
            {sharp.obvious
              ? <>The recapture <b>{sharp.candidates[0].san}</b> is forced in practice: critical on paper, not a hard decision.</>
              : sharp.onlyMove
                ? <>Only <b>{sharp.candidates[0].san}</b> holds. The next-best move already gives away <b>{sharp.gap2!.toFixed(0)}%</b>.</>
                : sharp.playable >= sharp.checked
                  ? <>All top {sharp.checked} candidates are within {PLAYABLE_MARGIN}% of each other. {moverName} has plenty of good options.</>
                  : <><b>{sharp.playable}</b> playable move{sharp.playable === 1 ? '' : 's'} within {PLAYABLE_MARGIN}% of the best, out of the top {sharp.checked}.</>}
          </p>

          <div className="cands">
            {sharp.candidates.map((c, i) => (
              <div className="cand" key={c.uci} title={`${moverName}'s winning chances after ${c.san}: ${c.win.toFixed(1)}%`}>
                <span className="cand-san">{i === 0 && <span className="star">●</span>}{c.san}</span>
                <span className="cand-win">{c.win.toFixed(0)}%</span>
                <div className="cand-track"><div className="cand-bar" style={{ width: `${(Math.min(c.loss, 60) / maxLoss) * 100}%` }} /></div>
                <span className="cand-loss">{i === 0 ? 'best' : c.loss < 0.5 ? '≈' : `−${c.loss.toFixed(c.loss < 10 ? 1 : 0)}`}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="sh-foot">
        <span><b>{tension.captures}</b> captures</span>
        <span><b>{tension.checks}</b> checks</span>
        <span><b>{loose}</b> loose pieces</span>
        <span><b>{kingZoneAttacks}</b> attacks near {moverName}'s king</span>
      </div>
    </section>
  );
}
