import { useSyncExternalStore } from 'react';

/**
 * Live viewer count from the presence service (server/presence.mjs).
 *
 * One tab per browser (elected with a Web Lock, like the live stream) sends a heartbeat with a random id made
 * in memory for this page load, and shares the answer with the other tabs over a BroadcastChannel. Closing the
 * leading tab tells the server right away, so the next tab can take over with its own id without counting twice.
 * Where no presence service runs (plain static hosting, the dev server alone) the count stays hidden.
 */
const ENDPOINT = 'api/presence';
const HEARTBEAT_MS = 25_000;

let count: number | undefined;
const listeners = new Set<() => void>();
function set(n: number | undefined) {
  if (n === count) return;
  count = n;
  listeners.forEach((l) => l());
}

let started = false;
function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('wcc-presence') : null;
  let leading = false;

  channel?.addEventListener('message', (e: MessageEvent<{ type: 'count'; n?: number } | { type: 'hello' }>) => {
    if (e.data.type === 'count') set(e.data.n);
    else if (e.data.type === 'hello' && leading) channel.postMessage({ type: 'count', n: count });
  });

  const beat = async (): Promise<boolean> => {
    try {
      const r = await fetch(ENDPOINT, { method: 'POST', body: id, headers: { 'content-type': 'text/plain' }, cache: 'no-store' });
      if (r.status === 404) return false; // no presence service here: stop asking
      if (!r.ok) return true; // e.g. rate-limited: keep showing the last count
      const j = (await r.json()) as { viewers?: number };
      const n = typeof j.viewers === 'number' ? j.viewers : undefined;
      set(n);
      channel?.postMessage({ type: 'count', n });
    } catch {
      set(undefined);
    }
    return true;
  };

  // holds the lock (and keeps beating) for as long as this page lives
  const lead = () =>
    new Promise<void>((resolve) => {
      leading = true;
      let timer = 0;
      const loop = async () => {
        if (await beat()) timer = window.setTimeout(loop, HEARTBEAT_MS);
        else resolve();
      };
      void loop();
      window.addEventListener('pagehide', () => {
        navigator.sendBeacon?.(`${ENDPOINT}?leave=1`, id);
        clearTimeout(timer);
      });
      // back from the back/forward cache: count again
      window.addEventListener('pageshow', (e) => { if (e.persisted) { clearTimeout(timer); void loop(); } });
    });

  if (navigator.locks && channel) {
    void navigator.locks.request('wcc-presence', lead);
    channel.postMessage({ type: 'hello' }); // a leading tab answers with the count it has
  } else {
    void lead(); // no Web Locks: every tab counts itself
  }
}

/** Number of browsers with the dashboard open, or undefined when unknown. */
export function useViewers(): number | undefined {
  return useSyncExternalStore(
    (l) => {
      start();
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => count,
  );
}
