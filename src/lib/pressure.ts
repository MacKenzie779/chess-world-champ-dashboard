/**
 * Pressure / momentum: how hard the recent decisions have been for each player.
 * An exponentially weighted average of the sharpness of the last few decisions each player faced
 * (most recent weighted 1, then 0.7, 0.49, …). Obvious recaptures and forced moves count as 0 –
 * they're no real pressure.
 */
export const PRESSURE_WINDOW = 6;
const DECAY = 0.7;

export interface PressureSample {
  mover: 'w' | 'b';
  /** 0..100 sharpness of the decision (0 for obvious / forced) */
  score: number;
}

export interface PlayerPressure {
  value?: number;
  /** value one decision earlier, for the trend arrow */
  prev?: number;
  samples: number;
}

function weighted(scores: number[]): number | undefined {
  if (scores.length < 2) return undefined;
  let num = 0, den = 0;
  scores.slice(0, PRESSURE_WINDOW).forEach((s, i) => {
    const w = DECAY ** i;
    num += w * s;
    den += w;
  });
  return num / den;
}

/** `samples` in game order (oldest first). */
export function computePressure(samples: PressureSample[]): Record<'w' | 'b', PlayerPressure> {
  const side = (c: 'w' | 'b'): PlayerPressure => {
    const recent = samples.filter((s) => s.mover === c).map((s) => s.score).reverse(); // newest first
    return { value: weighted(recent), prev: weighted(recent.slice(1)), samples: recent.length };
  };
  return { w: side('w'), b: side('b') };
}
