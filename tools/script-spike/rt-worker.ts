// Candidate 2b: the host's engine in a Worker thread. A watchdog is the host's own wait: when a call overruns its
// slice, the host terminates the Worker and starts a fresh one (the script's state is lost). No memory cap: Bun's
// Worker has no `resourceLimits`.

import { CALL, CALLBACK, FNS, IDLE, REPLY, RETURN, THROW, waitUntil } from "./worker-proto.ts";
import { errText, type Factory, type Guarded, type Host, type Runner } from "./runner.ts";

interface Live { worker: Worker; ctrl: Int32Array; nums: Float64Array; bytes: Uint8Array }

async function start(): Promise<Live> {
  const sab = new SharedArrayBuffer(80 + 4096);
  const worker = new Worker(new URL("./worker-guest.ts", import.meta.url).href);
  const ready = new Promise<void>((res, rej) => {
    worker.onmessage = () => res();
    worker.onerror = e => rej(e);
  });
  worker.postMessage(sab);
  await ready;
  return { worker, ctrl: new Int32Array(sab, 0, 4), nums: new Float64Array(sab, 16, 8), bytes: new Uint8Array(sab, 80) };
}

export const workerFactory: Factory = async (host: Host) => {
  let live = await start();
  let deadline = Infinity;
  const hostFns = [host.getHp, host.getX, () => host.dice()];
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const invoke = (name: string, a = 0, b = 0, c = 0, d = 0): number | string => {
    const { ctrl, nums } = live;
    nums[0] = a; nums[1] = b; nums[2] = c; nums[3] = d;
    ctrl[1] = FNS.indexOf(name);
    Atomics.store(ctrl, 0, CALL);
    Atomics.notify(ctrl, 0);
    for (;;) {
      if (!waitUntil(ctrl, CALL, deadline) || !waitUntil(ctrl, REPLY, deadline)) throw new Error("budget exceeded");
      const s = Atomics.load(ctrl, 0);
      if (s === CALLBACK) {
        nums[6] = hostFns[nums[4]!]!(nums[5]!);
        Atomics.store(ctrl, 0, REPLY);
        Atomics.notify(ctrl, 0);
        continue;
      }
      if (s === CALL || s === REPLY) continue;
      Atomics.store(ctrl, 0, IDLE);
      if (s === THROW) throw new Error("guest threw");
      if (s === RETURN) return name === "probeEnv" ? dec.decode(live.bytes.slice(0, nums[7]!)) : nums[7]!;
    }
  };
  const runner: Runner & { restart(): Promise<void> } = {
    name: "worker",
    async restart() { live.worker.terminate(); live = await start(); },
    slice(ms) { deadline = performance.now() + ms; },
    call0() { invoke("onEmpty"); },
    call4: (a, b, c, d) => invoke("onArgs", a, b, c, d) as number,
    callObj: ev => invoke("onArgs", ev.victim, ev.attacker, ev.amount, ev.armor) as number,
    callJson: ev => {
      const b = enc.encode(JSON.stringify(ev));
      live.bytes.set(b);
      return invoke("onJson", b.length) as number;
    },
    hook: (k, s, a, b) => invoke("onHook", k, s, a, b) as number,
    tick: t => invoke("onTick", t) as number,
    bfs: () => invoke("bfs") as number,
    digest: () => invoke("digest") as number,
    probeEnv: () => invoke("probeEnv") as string,
    guarded(name, budgetMs): Guarded {
      const t0 = performance.now();
      deadline = t0 + budgetMs;
      try { invoke(name); return { stopped: false, ms: performance.now() - t0, error: "" }; }
      catch (e) {
        live.worker.terminate(); // the stuck thread is killed; the caller must restart() before the next call
        return { stopped: true, ms: performance.now() - t0, error: errText(e) };
      } finally { deadline = Infinity; }
    },
    dispose() { live.worker.terminate(); },
  };
  return runner;
};
