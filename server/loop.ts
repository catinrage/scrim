/**
 * A server's clock (docs/plan D1: the server's sim is the truth, at 64 Hz):
 * a loop that wakes for every tick and feeds whoever makes the ticks the real
 * time that passed (`MatchServer.advance`, which counts them: sim/fixed-step.ts).
 *
 * **Drift-corrected**: each wake is aimed at its own deadline — the start
 * plus a whole number of periods — not at "a period after the last wake", so
 * a timer that fires a millisecond late does not push every later tick back.
 * The ticks made follow the time that really passed (a wake that comes late
 * makes the ticks that are due, eight at most: the rest of a long stall is
 * dropped by the fixed step, not caught up in a burst).
 *
 * `TickTimes` keeps what each wake cost and how late it came, for the log and
 * the status page: a server is within its budget while a tick takes less than
 * its period. A wake is timed twice: by the clock (what a player waits for)
 * and by the processor's time the process used meanwhile. Which went over
 * says whose doing it was: on a machine busy with other things the clock's
 * time grows and the processor's does not; the engine's own helper threads
 * (its compiler, its collector) use the processor beside a tick that was
 * quick by the clock. A wake over its period by both is the server's own.
 */
import { TICK_DT } from "../src/sim/types";

/** A tick's period (ms): 15.625 at 64 Hz. */
export const TICK_MS = TICK_DT * 1000;

export interface LoopOptions {
  /** Real seconds have passed: make the ticks due. */
  advance(realSeconds: number): void;
  /** The period between two wakes (ms; default a tick's). */
  readonly periodMs?: number;
  /** The clock (ms; default `performance.now`) and the timer (default `setTimeout`): a test's own. */
  readonly now?: () => number;
  readonly later?: (fn: () => void, ms: number) => unknown;
  /** The processor's time the process has used so far (ms; default: `process.cpuUsage`, user and system). */
  readonly cpu?: () => number;
  /** Hears each wake: what `advance` took by the clock (ms), how late the wake came after its deadline (ms), and the processor's time it took (ms). */
  readonly timed?: (tookMs: number, lateMs: number, cpuMs: number) => void;
}

const processCpu = (): number => {
  const used = process.cpuUsage();
  return (used.user + used.system) / 1000;
};

export interface Loop {
  stop(): void;
  readonly running: boolean;
}

/** Start the loop (see the header). */
export function startLoop(o: LoopOptions): Loop {
  const period = o.periodMs ?? TICK_MS;
  const now = o.now ?? (() => performance.now());
  const later = o.later ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cpu = o.cpu ?? processCpu;
  let running = true;
  let last = now();
  let deadline = last + period;
  const wake = (): void => {
    if (!running) return;
    const t = now();
    const late = t - deadline;
    const used = o.timed ? cpu() : 0;
    o.advance(Math.max(0, t - last) / 1000);
    last = t;
    o.timed?.(now() - t, Math.max(0, late), cpu() - used);
    // The next deadline: a period after this one — or, after a stall longer than that, a period from now.
    deadline += period;
    const after = now();
    if (deadline <= after) deadline = after + period;
    later(wake, Math.max(0, deadline - after));
  };
  later(wake, period);
  return {
    stop() {
      running = false;
    },
    get running() {
      return running;
    },
  };
}

export interface TimeSummary {
  /** Wakes counted. */
  readonly n: number;
  readonly mean: number;
  readonly p50: number;
  readonly p99: number;
  readonly max: number;
  /** Wakes that took longer than a tick's period: over the budget. */
  readonly over: number;
}

/** What the wakes of a while cost (ms): kept until it is read (`take`), so each summary is of the time since the last. */
export class TickTimes {
  private took: number[] = [];
  private late: number[] = [];
  private cpu: number[] = [];
  /** Wakes over the budget by the clock and by the processor's time both, since the last `take`. */
  private own = 0;
  /** Since the server started: wakes, those over the budget by the clock, by the processor's time and by both (the server's own), and the worst of each. */
  total = 0;
  totalOver = 0;
  worst = 0;
  cpuOver = 0;
  cpuWorst = 0;
  ownOver = 0;

  add(tookMs: number, lateMs: number, cpuMs = 0): void {
    this.took.push(tookMs);
    this.late.push(lateMs);
    this.cpu.push(cpuMs);
    this.total++;
    if (tookMs > TICK_MS) this.totalOver++;
    if (tookMs > this.worst) this.worst = tookMs;
    if (cpuMs > TICK_MS) this.cpuOver++;
    if (cpuMs > this.cpuWorst) this.cpuWorst = cpuMs;
    if (tookMs > TICK_MS && cpuMs > TICK_MS) {
      this.own++;
      this.ownOver++;
    }
  }

  /**
   * The summaries of what was added since the last call — what the wakes took by the clock, how late they came, the
   * processor's time they took, and how many were over the budget by both (`own`) — and a fresh start.
   */
  take(): { readonly took: TimeSummary; readonly late: TimeSummary; readonly cpu: TimeSummary; readonly own: number } {
    const out = { took: summarise(this.took, TICK_MS), late: summarise(this.late, Number.POSITIVE_INFINITY), cpu: summarise(this.cpu, TICK_MS), own: this.own };
    this.took = [];
    this.late = [];
    this.cpu = [];
    this.own = 0;
    return out;
  }
}

const round = (ms: number): number => Math.round(ms * 1000) / 1000;

export function summarise(samples: readonly number[], budget: number): TimeSummary {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
  let sum = 0;
  let over = 0;
  for (const v of sorted) {
    sum += v;
    if (v > budget) over++;
  }
  return { n: sorted.length, mean: round(sum / Math.max(1, sorted.length)), p50: round(at(0.5)), p99: round(at(0.99)), max: round(sorted[sorted.length - 1] ?? 0), over };
}
