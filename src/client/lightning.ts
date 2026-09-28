/**
 * Lightning in a storm (weather round): when strikes come, how far off and
 * in which direction, and how each one flickers — a return stroke, then two
 * or three more down the same channel tens of milliseconds apart, over a dim
 * glow while the current runs. Pure but for its random source (injected:
 * Math.random in the game, a seeded one in tests/weather-thunder.test.ts).
 *
 * The weather system turns the flash into light — a brief, very bright
 * directional light from the strike's side that throws hard shadows across
 * the map, the cloud deck glowing, a glow at the screen's edge toward it —
 * and the audio into thunder, delayed by the distance at 343 m/s.
 */

/** One strike. */
export interface Strike {
  readonly id: number;
  /** When it flashed (s, on the lightning's own clock: game time). */
  readonly at: number;
  /** How far off (m), the world angle toward it (atan2, y down), and how high its light comes from (rad). */
  readonly distance: number;
  readonly angle: number;
  readonly elevation: number;
  /** How bright it is at its peak (1: a strike close by). */
  readonly strength: number;
  /** The strokes: [delay after `at` (s), amplitude 0..1]. */
  readonly pulses: readonly (readonly [number, number])[];
}

export const LIGHTNING = {
  /** Seconds between strikes at full storm: at least `gap`, then an exponential wait of mean `wait` (longer in a lighter storm). */
  gap: 3.5,
  wait: 9,
  /** Distances (m): the nearest and farthest a strike is placed. */
  near: 280,
  far: 7000,
  /** How fast a stroke's light dies (s), and the glow under the strokes: its level and length (s). */
  tau: 0.045,
  glow: 0.12,
  glowFor: 0.32,
  /** How long a strike is remembered (s): the audio collects new ones by id. */
  keep: 30,
} as const;

/** Speed of sound (m/s): thunder arrives this long after its flash. */
export const SOUND_SPEED = 343;

/** A strike's flash at `t` seconds after it began (0..~1.4 at a close one). */
export function strikeFlash(s: Strike, t: number): number {
  if (t < 0 || t > 1.2) return 0;
  let f = t < LIGHTNING.glowFor ? LIGHTNING.glow * (1 - t / LIGHTNING.glowFor) : 0;
  for (const [d, a] of s.pulses) if (t >= d) f += a * Math.exp(-(t - d) / LIGHTNING.tau);
  return f * s.strength;
}

export class Lightning {
  /** Recent strikes, oldest first (the audio reads them by id). */
  readonly strikes: Strike[] = [];
  /** The lightning's clock (s of game time). */
  time = 0;
  /** Strikes come by themselves while it storms (debug and scenarios turn it off and strike by hand). */
  auto = true;
  private next = -1;
  private id = 0;

  constructor(private readonly random: () => number = Math.random) {}

  /** Advance dt seconds in a storm of `storm` (0..1): strikes come at random while it storms. */
  update(dt: number, storm: number): void {
    if (dt <= 0) return;
    this.time += dt;
    while (this.strikes.length > 0 && this.time - this.strikes[0]!.at > LIGHTNING.keep) this.strikes.shift();
    if (storm <= 0.02 || !this.auto) {
      this.next = -1;
      return;
    }
    if (this.next < 0) this.next = this.time + this.wait(storm) * 0.5;
    if (this.time >= this.next) {
      this.strike();
      this.next = this.time + this.wait(storm);
    }
  }

  /** A strike now (debug, scenarios): at `distance` m toward `angle`, or at random. */
  strike(distance?: number, angle?: number): Strike {
    const r = this.random;
    const L = LIGHTNING;
    const d = distance ?? L.near * Math.pow(L.far / L.near, Math.pow(r(), 1.25));
    const a = angle ?? (r() * 2 - 1) * Math.PI;
    // Close by the whole deck lights up overhead; far off the light comes low from the horizon.
    const t = Math.min(1, Math.max(0, (d - 300) / 3700));
    const elevation = ((65 - 50 * t * t * (3 - 2 * t)) * Math.PI) / 180;
    const strength = (0.72 + 0.35 * r()) / Math.sqrt(1 + (d / 1300) * (d / 1300));
    const strokes = 2 + Math.floor(r() * 3);
    const pulses: [number, number][] = [[0, 1]];
    let at = 0;
    for (let k = 1; k < strokes; k++) {
      at += 0.035 + r() * 0.09;
      pulses.push([at, 0.45 + 0.5 * r()]);
    }
    const s: Strike = { id: ++this.id, at: this.time, distance: d, angle: a, elevation, strength, pulses };
    this.strikes.push(s);
    return s;
  }

  /** The flash now, and the strike giving most of it (null: none). */
  flash(): { amount: number; strike: Strike | null } {
    let amount = 0;
    let best: Strike | null = null;
    let bestF = 0;
    for (const s of this.strikes) {
      const f = strikeFlash(s, this.time - s.at);
      amount += f;
      if (f > bestF) {
        bestF = f;
        best = s;
      }
    }
    return { amount, strike: best };
  }

  /** Forget every strike and the schedule (restart). */
  clear(): void {
    this.strikes.length = 0;
    this.next = -1;
  }

  private wait(storm: number): number {
    return LIGHTNING.gap + (-Math.log(1 - this.random() * 0.999) * LIGHTNING.wait) / Math.max(0.2, storm);
  }
}
