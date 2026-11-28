import { Chess } from 'chess.js';

/**
 * Thin UCI wrapper around the single-threaded Stockfish WASM build (runs in a Web Worker).
 * Handles the stop → bestmove → restart dance so a newer request always supersedes an older one.
 */
export interface EngineLine {
  multipv: number;
  depth: number;
  /** White POV */
  cp?: number;
  mate?: number;
  /** White POV, permille [white win, draw, black win] */
  wdl?: [number, number, number];
  pv: string[];
}

export interface EngineResult {
  fen: string;
  depth: number;
  nodes?: number;
  nps?: number;
  lines: EngineLine[];
  done: boolean;
}

interface Job {
  fen: string;
  depth: number;
  multiPv: number;
  /** restrict the search to these moves (UCI `searchmoves`) */
  searchMoves?: string[];
  onUpdate?: (r: EngineResult) => void;
  resolve: (r: EngineResult) => void;
  reject: (e: unknown) => void;
  result: EngineResult;
}

const ENGINE_URL = `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`;

export class Engine {
  private worker: Worker;
  private state: 'booting' | 'idle' | 'running' | 'stopping' = 'booting';
  private current: Job | null = null;
  private pending: Job | null = null;
  private lastMultiPv = -1;
  readonly ready: Promise<void>;
  name = 'Stockfish';

  constructor(hashMb = 32) {
    this.worker = new Worker(ENGINE_URL);
    let resolveReady!: () => void;
    this.ready = new Promise((r) => (resolveReady = r));
    this.worker.onmessage = (ev: MessageEvent) => {
      const line = typeof ev.data === 'string' ? ev.data : String(ev.data);
      if (line.startsWith('id name')) this.name = line.slice(8).trim();
      if (line === 'uciok') {
        this.send(`setoption name Hash value ${hashMb}`);
        this.send('setoption name UCI_ShowWDL value true');
        this.send('isready');
      } else if (line === 'readyok' && this.state === 'booting') {
        this.state = 'idle';
        resolveReady();
        this.next();
      } else if (line.startsWith('info ')) {
        this.onInfo(line);
      } else if (line.startsWith('bestmove')) {
        this.onBestMove();
      }
    };
    this.worker.onerror = (e) => console.error('[engine] worker error', e);
    this.send('uci');
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd);
  }

  /** Analyse a position. Any in-flight analysis is stopped (its promise resolves with done=false). */
  analyse(fen: string, opts: { depth: number; multiPv?: number; searchMoves?: string[]; onUpdate?: (r: EngineResult) => void }): Promise<EngineResult> {
    return new Promise((resolve, reject) => {
      const job: Job = {
        fen,
        depth: opts.depth,
        multiPv: opts.multiPv ?? 1,
        searchMoves: opts.searchMoves,
        onUpdate: opts.onUpdate,
        resolve,
        reject,
        result: { fen, depth: 0, lines: [], done: false },
      };
      if (this.pending) this.pending.resolve(this.pending.result); // superseded before it started
      this.pending = job;
      if (this.state === 'running') {
        this.state = 'stopping';
        this.send('stop');
      } else if (this.state === 'idle') {
        this.next();
      }
    });
  }

  stop() {
    if (this.pending) { this.pending.resolve(this.pending.result); this.pending = null; }
    if (this.state === 'running') { this.state = 'stopping'; this.send('stop'); }
  }

  terminate() {
    this.worker.terminate();
  }

  private next() {
    if (this.state !== 'idle' || !this.pending) return;
    const job = this.pending;
    this.pending = null;
    this.current = job;
    this.state = 'running';
    if (job.multiPv !== this.lastMultiPv) {
      this.send(`setoption name MultiPV value ${job.multiPv}`);
      this.lastMultiPv = job.multiPv;
    }
    this.send(`position fen ${job.fen}`);
    this.send(`go depth ${job.depth}${job.searchMoves?.length ? ` searchmoves ${job.searchMoves.join(' ')}` : ''}`);
  }

  private onInfo(line: string) {
    const job = this.current;
    if (!job || this.state !== 'running') return;
    if (!line.includes(' pv ') || line.includes('lowerbound') || line.includes('upperbound')) return;
    const tok = line.split(' ');
    const at = (k: string) => {
      const i = tok.indexOf(k);
      return i >= 0 ? tok[i + 1] : undefined;
    };
    const depth = +(at('depth') ?? 0);
    const multipv = +(at('multipv') ?? 1);
    const whiteToMove = job.fen.split(' ')[1] === 'w';
    const sign = whiteToMove ? 1 : -1;
    const si = tok.indexOf('score');
    let cp: number | undefined;
    let mate: number | undefined;
    if (si >= 0) {
      if (tok[si + 1] === 'cp') cp = +tok[si + 2] * sign;
      else if (tok[si + 1] === 'mate') mate = +tok[si + 2] * sign;
    }
    let wdl: [number, number, number] | undefined;
    const wi = tok.indexOf('wdl');
    if (wi >= 0) {
      const w = +tok[wi + 1], d = +tok[wi + 2], l = +tok[wi + 3];
      wdl = whiteToMove ? [w, d, l] : [l, d, w];
    }
    const pv = tok.slice(tok.indexOf('pv') + 1);
    const r = job.result;
    const lines = r.lines.slice();
    lines[multipv - 1] = { multipv, depth, cp, mate, wdl, pv };
    r.lines = lines;
    if (multipv === 1) r.depth = depth;
    const nodes = at('nodes');
    const nps = at('nps');
    if (nodes) r.nodes = +nodes;
    if (nps) r.nps = +nps;
    job.onUpdate?.({ ...r, lines: lines.filter(Boolean) });
  }

  private onBestMove() {
    const job = this.current;
    const wasStopping = this.state === 'stopping';
    this.current = null;
    this.state = 'idle';
    if (job) {
      job.result.done = !wasStopping;
      job.result.lines = job.result.lines.filter(Boolean);
      if (job.result.done) job.onUpdate?.(job.result);
      job.resolve(job.result);
    }
    this.next();
  }
}

/** Convert a UCI principal variation to SAN using chess.js. */
export function pvToSan(fen: string, pv: string[], max = 10): { san: string[]; startMove: number; whiteFirst: boolean } {
  const c = new Chess(fen);
  const san: string[] = [];
  for (const u of pv.slice(0, max)) {
    try {
      const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      san.push(m.san);
    } catch {
      break;
    }
  }
  const parts = fen.split(' ');
  return { san, startMove: +parts[5] || 1, whiteFirst: parts[1] === 'w' };
}
