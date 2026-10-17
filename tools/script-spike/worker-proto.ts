// The handshake between the host thread and a script Worker (see rt-worker.ts and worker-guest.ts).
export const IDLE = 0, CALL = 1, CALLBACK = 2, REPLY = 3, RETURN = 4, THROW = 5;
export const FNS = ["onEmpty", "onArgs", "onJson", "onHook", "onTick", "digest", "probeEnv", "spin", "recurse", "hog", "bfs"];
/** Busy-wait iterations before sleeping: latency for CPU. SCRIM_SPIKE_SPINS=0 measures the futex alone. */
const SPINS = Number(process.env.SCRIM_SPIKE_SPINS ?? 2000);
const A = Atomics; // captured: the guest prelude deletes the global

/** Waits while ctrl[0] is one of `states`; spins first (latency), then sleeps. Returns false on timeout. */
export function spinWait(ctrl: Int32Array, ...states: number[]): boolean {
  for (let i = 0; i < SPINS; i++) if (!states.includes(A.load(ctrl, 0))) return true;
  for (;;) {
    const v = A.load(ctrl, 0);
    if (!states.includes(v)) return true;
    A.wait(ctrl, 0, v, 50);
  }
}

/** The host's wait: like spinWait, but gives up at `deadline` (performance.now() ms). */
export function waitUntil(ctrl: Int32Array, state: number, deadline: number): boolean {
  for (let i = 0; i < SPINS; i++) if (A.load(ctrl, 0) !== state) return true;
  for (;;) {
    if (A.load(ctrl, 0) !== state) return true;
    const left = deadline - performance.now();
    if (left <= 0) return false;
    A.wait(ctrl, 0, state, Math.min(left, 50));
  }
}
