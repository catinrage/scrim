/**
 * A server's soak (docs/plan M8a: "a server soak of ten minutes with ten bot
 * clients stays within its tick budget and does not grow in memory"): the
 * real server process (`bun server/main.ts`), on a real port, in real time,
 * with headless clients that play (tools/net-client.ts) — and what it took,
 * read from the server itself: its log's lines on its ticks, its status page
 * for its memory and its traffic.
 *
 *   bun tools/net-soak.ts [--minutes=10] [--clients=10] [--bots=5v5] [--port=4599] [--compress] [--in-step]
 *
 * It prints a line every ten seconds and a verdict at the end, and exits 1
 * unless the server stayed within its tick budget (after its first ten
 * seconds: the engine is still compiling the sim's code then), kept every
 * client, kept up with its clock, and did not grow: its heap after a full
 * collection, late in the run against early in it. `SCRIM_SOAK=1 bun test
 * tests/net-soak.test.ts` runs the same as a test.
 *
 * **The budget is judged by the wakes that were over it by the clock and by
 * the processor's time both** (server/loop.ts times a wake by each): those are
 * the server's own. By the clock alone a wake also waits for whatever else
 * the machine is doing — on a busy machine some take longer than a tick's
 * period with the server's work unchanged — so those are counted and said,
 * and fail the soak only when they are more than a few in a thousand
 * (`WALL_OVER_SHARE`).
 *
 * The clients keep time as a game's client does (client/net/timeline.ts: each
 * tick's commands stamped ahead and sent with the last ones repeated, their
 * own soldier predicted) unless `--in-step` asks for one plain command a tick.
 * They share this process and one core between them: what is measured is the
 * server, a process of its own.
 */
import { availableParallelism, loadavg } from "node:os";
import { TICK_MS } from "../server/loop";
import { HeadlessClient, wander } from "./net-client";

export interface SoakOptions {
  readonly minutes: number;
  readonly clients: number;
  /** Seats a side (`--bots`). */
  readonly bots: string;
  readonly port: number;
  readonly compress?: boolean;
  /** The clients keep time as a game's client does (default); false: one plain command a tick, as each state arrives. */
  readonly timed?: boolean;
  /** Hears each line the soak prints. */
  readonly log?: (line: string) => void;
}

/** One reading of the server, a while into the run. */
export interface SoakSample {
  /** Seconds since the clients were in. */
  readonly at: number;
  /** The server's heap after a full collection, and its resident memory (bytes). */
  readonly heap: number;
  readonly rss: number;
  /** Ticks made since it started, and those that took longer than a tick's period. */
  readonly ticks: number;
  readonly over: number;
  /** Characters sent and received so far. */
  readonly sent: number;
  readonly received: number;
  /** The machine's load over the last minute (processes that want a processor): what else it was doing. */
  readonly load: number;
}

export interface SoakResult {
  readonly samples: readonly SoakSample[];
  /** By the clock, after the first ten seconds: the worst a wake took (ms), the mean, and the wakes over a tick's period. */
  readonly worstMs: number;
  readonly meanMs: number;
  readonly over: number;
  /** By the processor's time, after the first ten seconds: the worst and the mean. */
  readonly cpuWorstMs: number;
  readonly cpuMeanMs: number;
  /** Wakes over a tick's period by the clock and by the processor's time both: the server's own. */
  readonly ownOver: number;
  /** Wakes judged. */
  readonly wakes: number;
  /** The server's heap early in the run and late in it (bytes: the median of the readings of its second and of its last fifth). */
  readonly heapEarly: number;
  readonly heapLate: number;
  /** Sent to each client, and received from each, a second (KB). */
  readonly downKb: number;
  readonly upKb: number;
  /** Clients that lost their link. */
  readonly lost: number;
  /** The machine's load during the run, at its most (see `SoakSample.load`), and the processors it has. */
  readonly load: number;
  readonly processors: number;
  /** What was wrong (none: the soak passed). */
  readonly problems: readonly string[];
}

/** The share of wakes that may take longer than a tick's period by the clock — the machine's doing, when the processor's time says the server's work was not. */
export const WALL_OVER_SHARE = 0.005;
/** A server's heap may be this much larger late in a run than early in it and still not be growing (collections come when they come). */
export const HEAP_GROWTH = 1.25;
/** … and this many bytes more, whatever the share. */
export const HEAP_SLACK = 8 * 1024 * 1024;

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

interface Status {
  readonly tick: number;
  readonly players: number;
  readonly ticks: { readonly made: number; readonly over: number; readonly worstMs: number };
  readonly traffic: { readonly sentBytes: number; readonly receivedBytes: number };
  readonly memory: { readonly rss: number; readonly heapUsed: number };
}

export async function soak(o: SoakOptions): Promise<SoakResult> {
  const say = o.log ?? ((line: string) => console.log(line));
  const url = `ws://127.0.0.1:${o.port}`;
  const status = async (): Promise<Status> => (await (await fetch(`http://127.0.0.1:${o.port}/status`)).json()) as Status;
  // (`--idle=run`: its ticks are timed from its first second, before a client is in.)
  const server = Bun.spawn(["bun", "server/main.ts", `--port=${o.port}`, "--host=127.0.0.1", `--bots=${o.bots}`, `--max-players=${o.clients}`, "--idle=run", "--log-every=10", ...(o.compress ? ["--compress"] : [])], {
    stdout: "pipe",
    stderr: "inherit",
    env: { ...process.env, SCRIM_SERVER_GC: "1" },
  });
  // The server's own lines on its ticks, a window of ten seconds each:
  // "ticks: 0.4 ms mean, 1.2 p99, 23.1 max of 15.6, 2 OVER (0 the server's own); cpu 0.4 ms mean, 2.9 max; …".
  const windows: { mean: number; max: number; over: number; own: number; cpuMean: number; cpuMax: number }[] = [];
  const reading = (async () => {
    const decoder = new TextDecoder();
    let rest = "";
    for await (const chunk of server.stdout) {
      rest += decoder.decode(chunk, { stream: true });
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        const m = /ticks: ([\d.]+) ms mean, ([\d.]+) p99, ([\d.]+) max of [\d.]+(?:, (\d+) OVER \((\d+) the server's own\))?; cpu ([\d.]+) ms mean, ([\d.]+) max/.exec(line);
        if (m) windows.push({ mean: Number(m[1]), max: Number(m[3]), over: Number(m[4] ?? 0), own: Number(m[5] ?? 0), cpuMean: Number(m[6]), cpuMax: Number(m[7]) });
      }
    }
  })();
  const clients: HeadlessClient[] = [];
  const timers: ReturnType<typeof setInterval>[] = [];
  const samples: SoakSample[] = [];
  try {
    // The server is up once its status page answers.
    for (let i = 0; ; i++) {
      try {
        await status();
        break;
      } catch (err) {
        if (i > 100) throw new Error(`The server did not start: ${err instanceof Error ? err.message : String(err)}`);
        await Bun.sleep(100);
      }
    }
    for (let i = 0; i < o.clients; i++) {
      const c = await HeadlessClient.join(url, `Bot ${i + 1}`, { env: { timed: o.timed !== false } });
      c.enter();
      clients.push(c);
      // Each plays at its own 64 Hz, from the time that really passed.
      const play = wander(i + 1);
      let last = performance.now();
      timers.push(
        setInterval(() => {
          const now = performance.now();
          c.advance((now - last) / 1000, play);
          last = now;
        }, TICK_MS),
      );
    }
    const t0 = performance.now();
    const end = t0 + o.minutes * 60_000;
    say(`${o.clients} clients in ${o.bots} on ${url}; ${o.minutes} minutes`);
    while (performance.now() < end) {
      await Bun.sleep(Math.min(10_000, Math.max(0, end - performance.now())));
      const s = await status();
      const at = Math.round((performance.now() - t0) / 1000);
      const load = Math.round((loadavg()[0] ?? 0) * 10) / 10;
      samples.push({ at, heap: s.memory.heapUsed, rss: s.memory.rss, ticks: s.ticks.made, over: s.ticks.over, sent: s.traffic.sentBytes, received: s.traffic.receivedBytes, load });
      const w = windows.at(-1);
      const lost = clients.filter((c) => c.lost !== null).length;
      say(`${String(at).padStart(4)} s: heap ${(s.memory.heapUsed / 1048576).toFixed(1)} MB, rss ${(s.memory.rss / 1048576).toFixed(0)} MB; ticks ${w ? `${w.mean} ms mean, ${w.max} max by the clock; ${w.cpuMean} mean, ${w.cpuMax} max of the processor` : "—"}; ${s.players} playing${lost > 0 ? `, ${lost} LOST` : ""}; the machine's load ${load}`);
    }
  } finally {
    for (const t of timers) clearInterval(t);
    for (const c of clients) c.leave();
    server.kill("SIGTERM");
    await server.exited;
    await reading;
  }
  // The first window is the engine warming up (the sim's code compiled as it first runs): what is judged is what follows.
  const judged = windows.slice(1);
  const worstMs = Math.max(0, ...judged.map((w) => w.max));
  const meanMs = judged.length > 0 ? judged.reduce((n, w) => n + w.mean, 0) / judged.length : 0;
  const over = judged.reduce((n, w) => n + w.over, 0);
  const cpuWorstMs = Math.max(0, ...judged.map((w) => w.cpuMax));
  const cpuMeanMs = judged.length > 0 ? judged.reduce((n, w) => n + w.cpuMean, 0) / judged.length : 0;
  const ownOver = judged.reduce((n, w) => n + w.own, 0);
  // (Ten seconds of wakes a window.)
  const wakes = Math.round((judged.length * 10_000) / TICK_MS);
  const fifth = Math.max(1, Math.floor(samples.length / 5));
  const heapEarly = median(samples.slice(fifth, fifth * 2).map((s) => s.heap));
  const heapLate = median(samples.slice(-fifth).map((s) => s.heap));
  const first = samples[0];
  const last = samples.at(-1);
  const seconds = first && last ? Math.max(1, last.at - first.at) : 1;
  const downKb = first && last ? (last.sent - first.sent) / seconds / o.clients / 1024 : 0;
  const upKb = first && last ? (last.received - first.received) / seconds / o.clients / 1024 : 0;
  const lost = clients.filter((c) => c.lost !== null).length;
  const load = Math.max(0, ...samples.map((x) => x.load));
  const processors = availableParallelism();
  const problems: string[] = [];
  if (judged.length === 0) problems.push("the server logged nothing of its ticks");
  if (ownOver > 0) problems.push(`${ownOver} ticks took longer than a tick's ${TICK_MS.toFixed(1)} ms by the clock and of the processor both: the server's own work (the worst: ${worstMs} ms by the clock, ${cpuWorstMs} ms of the processor)`);
  if (over > wakes * WALL_OVER_SHARE) problems.push(`${over} of ${wakes} wakes took longer than a tick's ${TICK_MS.toFixed(1)} ms by the clock (the worst: ${worstMs} ms)`);
  if (lost > 0) problems.push(`${lost} of ${o.clients} clients lost their link`);
  if (heapLate > heapEarly * HEAP_GROWTH + HEAP_SLACK) problems.push(`the heap grew: ${(heapEarly / 1048576).toFixed(1)} MB early in the run, ${(heapLate / 1048576).toFixed(1)} MB late in it`);
  if (last && last.ticks < seconds * 60) problems.push(`the server made ${last.ticks} ticks in ${seconds} s: it fell behind its clock`);
  // (A machine with more to run than it has processors stretches every tick: the verdict on the ticks is then the machine's.)
  if (problems.length > 0 && load > processors / 2) problems.push(`the machine was busy with other work (a load of ${load} on ${processors} processors): the ticks' times are not the server's alone — judge it on a quiet machine`);
  return { samples, worstMs, meanMs: Math.round(meanMs * 1000) / 1000, over, cpuWorstMs, cpuMeanMs: Math.round(cpuMeanMs * 1000) / 1000, ownOver, wakes, heapEarly, heapLate, downKb, upKb, lost, load, processors, problems };
}

if (import.meta.main) {
  const arg = (name: string, fallback: string): string => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  const result = await soak({ minutes: Number(arg("minutes", "10")), clients: Number(arg("clients", "10")), bots: arg("bots", "5v5"), port: Number(arg("port", "4599")), compress: process.argv.includes("--compress"), timed: !process.argv.includes("--in-step") });
  console.log(
    `ticks by the clock: ${result.meanMs} ms mean, ${result.worstMs} ms worst of ${TICK_MS.toFixed(1)}, ${result.over} of ${result.wakes} over (${result.ownOver} the server's own); of the processor: ${result.cpuMeanMs} ms mean, ${result.cpuWorstMs} ms worst; ` +
      `heap ${(result.heapEarly / 1048576).toFixed(1)} → ${(result.heapLate / 1048576).toFixed(1)} MB; ` +
      `${result.downKb.toFixed(1)} KB/s down and ${result.upKb.toFixed(1)} KB/s up a client; ${result.lost} lost; the machine's load ${result.load} at most, on ${result.processors} processors`,
  );
  if (result.problems.length > 0) {
    console.log(`FAILED: ${result.problems.join("; ")}`);
    process.exit(1);
  }
  console.log("ok: within the tick budget, every client kept, no growth");
  process.exit(0);
}
