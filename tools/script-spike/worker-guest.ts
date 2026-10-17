// The guest side of the Worker candidate: the script runs in its own thread; every host call and every return is a
// handshake on a SharedArrayBuffer (spin briefly, then Atomics.wait), so calls look synchronous on both sides.

import { GUEST_SRC, PRELUDE } from "./guest.ts";
const A = Atomics;
import { CALLBACK, FNS, IDLE, REPLY, RETURN, THROW, CALL, spinWait } from "./worker-proto.ts";

declare const self: Worker;

self.onmessage = (m: MessageEvent<SharedArrayBuffer>) => {
  const sab = m.data;
  const ctrl = new Int32Array(sab, 0, 4);
  const nums = new Float64Array(sab, 16, 8);
  const bytes = new Uint8Array(sab, 80);
  const dec = new TextDecoder();
  const hostCall = (id: number, x: number): number => {
    nums[4] = id; nums[5] = x;
    A.store(ctrl, 0, CALLBACK);
    A.notify(ctrl, 0);
    spinWait(ctrl, CALLBACK);
    return nums[6]!;
  };
  const g = globalThis as Record<string, any>;
  g.__h_getHp = (i: number) => hostCall(0, i);
  g.__h_getX = (i: number) => hostCall(1, i);
  g.__h_dice = () => hostCall(2, 0);
  const indirectEval = eval;
  indirectEval(PRELUDE);
  indirectEval(GUEST_SRC);
  const fns = FNS.map(n => g[n] as (...a: unknown[]) => unknown);
  postMessage("ready");
  for (;;) {
    spinWait(ctrl, IDLE, REPLY, RETURN, THROW);
    if (A.load(ctrl, 0) !== CALL) continue;
    const id = ctrl[1]!;
    try {
      const arg0 = FNS[id] === "onJson" ? dec.decode(bytes.slice(0, nums[0]!)) : nums[0];
      const r = fns[id]!(arg0, nums[1], nums[2], nums[3]);
      if (typeof r === "string") { const b = new TextEncoder().encode(r); bytes.set(b); nums[7] = b.length; }
      else nums[7] = (r as number) ?? 0;
      A.store(ctrl, 0, RETURN);
    } catch {
      A.store(ctrl, 0, THROW);
    }
    A.notify(ctrl, 0);
  }
};
