import { useSyncExternalStore } from "react";
import { onCacheSessionReset } from "./query-lifecycle";

const changes = new EventTarget();
const retries = new EventTarget();
let waiting = 0;
let delayed = 0;
const publish = () => changes.dispatchEvent(new Event("change"));
const subscribe = (listener: () => void) => {
  changes.addEventListener("change", listener);
  return () => changes.removeEventListener("change", listener);
};

export function useServerRestart() {
  return useSyncExternalStore(subscribe, () => delayed ? "delayed" : waiting ? "restarting" : null);
}

export function retryServerReads() { retries.dispatchEvent(new Event("retry")); }

function waitForRetry(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      retries.removeEventListener("retry", finish);
      if (signal.aborted) reject(signal.reason);
      else resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish);
    retries.addEventListener("retry", finish);
  });
}

/** Only an explicit maintenance response warrants the shared update notice.
 * A proxy can briefly lose the direct read listener during the switch. */
export async function recoverUpdateRead<T>(read: () => Promise<T>, isRestart: (error: unknown) => boolean,
  isGatewayFailure: (error: unknown) => boolean, signal?: AbortSignal) {
  let failure: unknown;
  try { return await read(); }
  catch (error) {
    if (!isRestart(error) && !isGatewayFailure(error)) throw error;
    failure = error;
  }

  const session = new AbortController();
  const off = onCacheSessionReset(() => session.abort(new Error("Session changed. Please try again.")));
  const active = signal ? AbortSignal.any([signal, session.signal]) : session.signal;
  let delay = 1000, gatewayRetries = 0;
  let notice = false, slow = false;
  try {
    for (;;) {
      if (isRestart(failure)) {
        if (!notice) { notice = true; waiting++; publish(); }
        if (!slow && delay >= 16_000) { slow = true; delayed++; publish(); }
        await waitForRetry(delay, active);
        delay = Math.min(delay * 2, 30_000);
      } else if (isGatewayFailure(failure) && gatewayRetries < 2) {
        await waitForRetry(1000 * ++gatewayRetries, active);
      } else throw failure;
      active.throwIfAborted();
      try { return await read(); }
      catch (error) { failure = error; }
    }
  } finally {
    off();
    if (notice) {
      waiting--;
      if (slow) delayed--;
      publish();
    }
  }
}
