/**
 * Board sounds, synthesised with the Web Audio API (no audio files), in the dry, short style of
 * Lichess' "Standard" set: a crisp "tuk" for moves and a sharper, louder snap for captures.
 * Special moves are recognisable on top of that:
 *   castle  – "tuk-tuk": king, then rook a beat later and slightly lower
 *   check   – a firm mid-register "knock-knock" layered on the move / capture sound
 *   mate    – the move sound, then a heavy low thud and a descending, final-sounding close
 *   promote – a short rising two-note blip layered on the move / capture sound
 *   end / notify – a soft two-note "bloop" (game over, or a live move while you look elsewhere)
 */
export type SoundKind = 'move' | 'capture' | 'castle' | 'check' | 'mate' | 'promote' | 'end' | 'notify';

const LS_KEY = 'wcc-dashboard:sound';
let enabled = true;
try {
  enabled = localStorage.getItem(LS_KEY) !== 'off';
} catch { /* default on */ }

interface Graph {
  ctx: BaseAudioContext;
  /** dry + reverb bus */
  out: AudioNode;
  noise: AudioBuffer;
}

let live: Graph | null = null;

/** Build the output chain (compressor → destination, plus a short room reverb send). */
function buildGraph(ctx: BaseAudioContext): Graph {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 12;
  comp.ratio.value = 3;
  comp.attack.value = 0.002;
  comp.release.value = 0.12;
  comp.connect(ctx.destination);

  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(comp);

  // small warm room: decaying, low-passed stereo noise as impulse response
  const len = Math.floor(ctx.sampleRate * 0.32);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp = lp * 0.55 + (Math.random() * 2 - 1) * 0.45; // one-pole low-pass for warmth
      d[i] = lp * Math.pow(1 - i / len, 3.2);
    }
  }
  const verb = ctx.createConvolver();
  verb.buffer = ir;
  const wet = ctx.createGain();
  wet.gain.value = 0.025; // Lichess-style: essentially dry
  verb.connect(wet).connect(master);

  const bus = ctx.createGain();
  bus.connect(master);
  bus.connect(verb);

  const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  return { ctx, out: bus, noise };
}

function audio(): AudioContext | null {
  try {
    if (!live) live = buildGraph(new AudioContext());
    const ctx = live.ctx as AudioContext;
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

// browsers only allow audio after a user gesture: warm the context up on the first one
if (typeof window !== 'undefined') {
  const unlock = () => audio();
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
}

export function isSoundEnabled() {
  return enabled;
}

export function setSoundEnabled(on: boolean) {
  enabled = on;
  try { localStorage.setItem(LS_KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
  if (on) play('move');
}

/* ------------------------------------------------------------------------------ primitives */

const jitter = (amount: number) => 1 + (Math.random() * 2 - 1) * amount;

/** A struck resonant body: damped sines at the given modes (Hz, seconds, relative gain). */
function strike(g: Graph, at: number, modes: [number, number, number][], gain: number, bend = 0.015) {
  const { ctx, out } = g;
  for (const [f, decay, rel] of modes) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * (1 + bend), at);
    o.frequency.exponentialRampToValueAtTime(f, at + 0.02);
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, at);
    e.gain.linearRampToValueAtTime(gain * rel, at + 0.0015);
    e.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    o.connect(e).connect(out);
    o.start(at);
    o.stop(at + decay + 0.02);
  }
}

/** The contact noise of the hit itself: a few milliseconds of filtered noise. */
function contact(g: Graph, at: number, gain: number, freq: number, dur = 0.006) {
  const { ctx, out, noise } = g;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = 0.8;
  const e = ctx.createGain();
  e.gain.setValueAtTime(gain, at);
  e.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(bp).connect(e).connect(out);
  src.start(at);
  src.stop(at + dur + 0.01);
}

/** Lichess-style move: a short, crisp, dry "tuk" – contact click plus a quick mid-range body. */
function tuk(g: Graph, at: number, gain = 0.6, pitch = 1) {
  const p = jitter(0.02) * pitch;
  contact(g, at, gain * 0.55, 2600 * p, 0.007);
  strike(g, at, [[660 * p, 0.085, 1], [1540 * p, 0.05, 0.55], [2980 * p, 0.025, 0.28]], gain * 0.8, 0.02);
}

/** Lichess-style capture: one sharper, noisier, louder snap (with a tiny rattle). */
function snap(g: Graph, at: number, gain = 0.9) {
  const p = jitter(0.02);
  contact(g, at, gain * 0.9, 4200 * p, 0.011);
  strike(g, at, [[930 * p, 0.075, 1], [2350 * p, 0.045, 0.75], [4300 * p, 0.025, 0.5]], gain * 0.85, 0.015);
  strike(g, at, [[150, 0.06, 1]], gain * 0.35, 0); // weight
  contact(g, at + 0.012, gain * 0.3, 3000 * p, 0.006); // rattle of the taken piece
}

/** A short, dry tone blip (used for the check and promotion layers). */
function blip(g: Graph, at: number, f: number, gain = 0.08, dur = 0.12) {
  const { ctx, out } = g;
  for (const [mult, rel] of [[1, 1], [2.01, 0.25]] as const) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f * mult;
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, at);
    e.gain.linearRampToValueAtTime(gain * rel, at + 0.003);
    e.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(e).connect(out);
    o.start(at);
    o.stop(at + dur + 0.02);
  }
}

/** A firm, full tone with harmonics and a soft wooden attack – audible, not shrill. */
function knock(g: Graph, at: number, f: number, gain = 0.3, decay = 0.2) {
  contact(g, at, gain * 0.25, f * 3, 0.004);
  strike(g, at, [[f, decay, 1], [f * 2, decay * 0.7, 0.45], [f * 3, decay * 0.45, 0.2]], gain, 0.01);
}

/** A soft rounded notification "bloop" (game end / live move elsewhere). */
function bloop(g: Graph, at: number, f: number, gain = 0.09) {
  const { ctx, out } = g;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(f * 0.92, at);
  o.frequency.exponentialRampToValueAtTime(f, at + 0.03);
  const e = ctx.createGain();
  e.gain.setValueAtTime(0, at);
  e.gain.linearRampToValueAtTime(gain, at + 0.012);
  e.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
  o.connect(e).connect(out);
  o.start(at);
  o.stop(at + 0.35);
}

function render(g: Graph, kind: SoundKind, t: number) {
  switch (kind) {
    case 'capture':
      snap(g, t);
      break;
    case 'castle': // king, then rook: a "tuk-tuk"
      tuk(g, t, 0.6, 1);
      tuk(g, t + 0.075, 0.55, 0.84);
      break;
    case 'check': // layer: a firm mid-register "knock-knock"
      knock(g, t + 0.06, 523.25, 0.22, 0.16);
      knock(g, t + 0.15, 659.25, 0.24, 0.24);
      break;
    case 'mate': // layer: heavy low thud + a descending, final-sounding close
      strike(g, t + 0.05, [[110, 0.35, 1], [220, 0.2, 0.4]], 0.45, 0.04);
      knock(g, t + 0.06, 587.33, 0.3, 0.3);
      knock(g, t + 0.22, 392, 0.34, 0.7);
      knock(g, t + 0.22, 293.66, 0.22, 0.7);
      break;
    case 'promote': // layer: a short rising two-note blip
      blip(g, t + 0.05, 988, 0.08, 0.1);
      blip(g, t + 0.12, 1480, 0.08, 0.18);
      break;
    case 'end':
    case 'notify':
      bloop(g, t, 784);
      bloop(g, t + 0.13, 1047);
      break;
    default:
      tuk(g, t);
  }
}

export function play(kind: SoundKind) {
  if (!enabled) return;
  const a = audio();
  if (!a || !live) return;
  const g = live;
  // the context may still be starting up after the first click: play as soon as it runs
  if (a.state !== 'running') {
    a.resume().then(() => a.state === 'running' && render(g, kind, a.currentTime + 0.01)).catch(() => {});
    return;
  }
  render(g, kind, a.currentTime + 0.01);
}

/** Render a sound offline (for tests / previews). */
export async function renderOffline(kind: SoundKind, seconds = 0.8, sampleRate = 44100): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, Math.floor(seconds * sampleRate), sampleRate);
  render(buildGraph(ctx), kind, 0.01);
  return ctx.startRendering();
}

/**
 * The sounds for a move, from its SAN: the base sound (move / capture / castle) plus
 * layers for promotion and check, so e.g. exd8=Q+ plays capture + promotion + check.
 */
export function soundsForSan(san: string): SoundKind[] {
  const out: SoundKind[] = [san.startsWith('O-O') ? 'castle' : san.includes('x') ? 'capture' : 'move'];
  if (san.includes('=')) out.push('promote');
  if (san.includes('#')) out.push('mate');
  else if (san.includes('+')) out.push('check');
  return out;
}
