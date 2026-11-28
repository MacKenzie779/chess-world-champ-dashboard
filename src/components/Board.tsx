import { useEffect, useMemo, useRef } from 'react';
import { Chessground } from 'chessground';
import { Chess, type Square } from 'chess.js';
import type { Api } from 'chessground/api';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';

interface Props {
  fen: string;
  lastMove?: [string, string];
  orientation: 'white' | 'black';
  check?: 'white' | 'black' | false;
  shapes: DrawShape[];
  squareClasses?: Map<string, string>;
  /** a legal move was made on the board (drag or click) */
  onMove?: (from: string, to: string) => void;
  /** highlight the board as an analysis sandbox */
  exploring?: boolean;
  /** something to show on top of the board (e.g. the game result) */
  overlay?: React.ReactNode;
}

/** Legal destinations per square for chessground, from chess.js. */
function legalDests(fen: string): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>();
  try {
    for (const m of new Chess(fen).moves({ verbose: true })) {
      const from = m.from as Key;
      dests.set(from, [...(dests.get(from) ?? []), m.to as Key]);
    }
  } catch { /* invalid position: no moves */ }
  return dests;
}

export function Board({ fen, lastMove, orientation, check, shapes, squareClasses, onMove, exploring, overlay }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api>();
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  useEffect(() => {
    api.current = Chessground(el.current!, {
      coordinates: true,
      animation: { enabled: true, duration: 200 },
      // right-click drag draws your own arrows / circles; they clear on the next move
      drawable: { enabled: true, visible: true, eraseOnClick: true },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
      draggable: { enabled: true, showGhost: true },
      movable: {
        free: false,
        showDests: true,
        events: { after: (orig, dest) => onMoveRef.current?.(orig, dest) },
      },
    });
    // the board is sized from the viewport: redraw when its box changes
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => api.current?.redrawAll());
    });
    ro.observe(el.current!);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); api.current?.destroy(); };
  }, []);

  const dests = useMemo(() => legalDests(fen), [fen]);

  useEffect(() => {
    const turn = fen.split(' ')[1] === 'b' ? 'black' : 'white';
    api.current?.set({
      fen,
      orientation,
      turnColor: turn,
      lastMove: lastMove as Key[] | undefined,
      check: check || false,
      highlight: { lastMove: true, check: true, custom: squareClasses as Map<Key, string> | undefined },
      movable: { color: onMove ? turn : undefined, dests },
    });
  }, [fen, orientation, lastMove?.[0], lastMove?.[1], check, squareClasses, dests, !!onMove]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api.current?.setAutoShapes(shapes);
  }, [shapes]);

  return (
    <div className={`board-wrap ${exploring ? 'exploring' : ''}`}>
      <div ref={el} className="cg-host" />
      {overlay}
    </div>
  );
}

/** Play a move on a position (auto-queen on promotion). Returns the resulting move info or null if illegal. */
export function playMove(fen: string, from: string, to: string, promotion?: string) {
  const c = new Chess(fen);
  try {
    const piece = c.get(from as Square);
    const isPromo = piece?.type === 'p' && (to[1] === '8' || to[1] === '1');
    const m = c.move({ from, to, promotion: promotion ?? (isPromo ? 'q' : undefined) });
    return { uci: m.from + m.to + (m.promotion ?? ''), san: m.san, fen: c.fen(), from: m.from, to: m.to, captured: !!m.captured, color: m.color };
  } catch {
    return null;
  }
}
