// What every runtime under test implements. The shape is the boundary the spike recommends: calls carry numbers
// (ids, amounts), the guest reads the world back through host functions, and every top-level call runs inside a
// budget that the host sets once per tick.

export interface Host {
  getHp(i: number): number;
  getX(i: number): number;
  dice(): number;
}

export interface Ev { victim: number; attacker: number; amount: number; armor: number }

export interface Guarded { stopped: boolean; ms: number; error: string }

export interface Runner {
  readonly name: string;
  /** Starts a slice of guest time (a tick): every call until the next slice shares this budget. */
  slice(budgetMs: number): void;
  call0(): void;
  call4(a: number, b: number, c: number, d: number): number;
  callObj(ev: Ev): number;
  callJson(ev: Ev): number;
  hook(kind: number, sid: number, a: number, b: number): number;
  tick(t: number): number;
  /** Guest-heavy work (guest.ts `bfs`): how fast the engine runs the script's own code. */
  bfs(): number;
  digest(): number;
  probeEnv(): string;
  /** Runs a misbehaving guest function under `budgetMs`; it must come back, stopped and reported. */
  guarded(fn: "spin" | "recurse" | "hog", budgetMs: number): Guarded;
  dispose(): void;
}

export interface RunnerOptions { memBytes: number; stackBytes: number }
export type Factory = (host: Host, opts: RunnerOptions) => Promise<Runner> | Runner;

/** A stand-in for the sim: 64 soldiers and the gameplay dice (xorshift32, deterministic). */
export function makeHost(seed = 12345): Host {
  const hp = new Float64Array(64);
  const x = new Float64Array(64);
  for (let i = 0; i < 64; i++) { hp[i] = 100 - i; x[i] = i * 1.25 + 0.1; }
  let s = seed >>> 0;
  return {
    getHp: i => hp[i | 0] ?? 0,
    getX: i => x[i | 0] ?? 0,
    dice: () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; },
  };
}

export const DEFAULT_OPTS: RunnerOptions = { memBytes: 32 * 1024 * 1024, stackBytes: 512 * 1024 };

export function errText(e: unknown): string {
  const s = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  return s.split("\n")[0]!.slice(0, 90);
}
