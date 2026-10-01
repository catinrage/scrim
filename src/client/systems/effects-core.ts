/**
 * What every effect shares (effects track): the environment handed to the
 * event handlers (the client context, a cosmetic RNG, the decal queue), short
 * lived lights and screen warps with their own clocks, delayed actions (a
 * pump throws its shell a moment after the shot), the particle budget, and
 * the fog-of-war rule for enemy effects.
 */
import type { RGB } from "../../core/math";
import { Rng } from "../../core/rng";
import type { ShockView } from "../../render/frame";
import { friendly, type Side } from "../../sim/teams/teams";
import type { LightInput, LightList } from "../frame-builder";
import type { Particles } from "../particles";
import type { ClientContext } from "../system";
import { legTime, RoundLegs, TRACER_SOURCES } from "../tracer";
import { DecalQueue } from "./effects-decals";
import { Fireballs } from "./fireballs";

/** Delays shorter than this show at once (a quarter of a 60 Hz frame). */
const AT_ONCE = 1 / 240;

/** Light priorities: above the lamps (0), so a flash is never the one dropped. */
export const PRIORITY = { muzzle: 2, flash: 4, explosion: 6 } as const;
/** Effect lights alive at once (the weakest go first; explosions always win). */
export const MAX_FX_LIGHTS = 10;
/** Screen warps (rings, heat haze) at once; the world's noon haze uses up to 2 of the 8 slots. */
export const MAX_FX_SHOCKS = 6;

/** How much an effect matters when particles run short: cosmetic bits go first. */
export const TIER = { Cosmetic: 0, Normal: 1, Vital: 2 } as const;
export type Tier = (typeof TIER)[keyof typeof TIER];

/**
 * Pool fill (0..1) from which a tier starts thinning, and where it stops spawning: its fill of what it may hold now
 * (`Particles.limit`: the graphics quality's budget, within its capacity).
 */
const THIN: readonly (readonly [number, number])[] = [
  [0.45, 0.75],
  [0.65, 0.92],
  [0.88, 1.0],
];

/**
 * How many of `n` particles a tier may spawn with the pool this full (graceful dropping) — full of its limit, not of
 * its capacity: on a lower quality the cosmetic bits stop short of the budget too, and a tracer still finds a slot.
 */
export function budgeted(pool: Pick<Particles, "count" | "limit">, n: number, tier: Tier): number {
  const fill = pool.count / Math.max(1, pool.limit);
  const [a, b] = THIN[tier]!;
  const k = fill <= a ? 1 : fill >= b ? 0 : 1 - (fill - a) / (b - a);
  return Math.floor(n * k + 0.5);
}

interface TimedLight extends LightInput {
  age: number;
  life: number;
  /** Colour at full strength (the light's colour is rescaled each frame). */
  base: RGB;
  /** Share of the life held at full strength before it decays. */
  hold: number;
}

/** Flash lights with a life: full for a moment, then a quick fall-off. */
export class TimedLights {
  private readonly list: TimedLight[] = [];

  add(l: Omit<LightInput, "color"> & { color: RGB; life: number; hold?: number }): void {
    const light: TimedLight = { ...l, color: [l.color[0], l.color[1], l.color[2]], base: l.color, age: 0, hold: l.hold ?? 0.25 };
    if (this.list.length >= MAX_FX_LIGHTS) {
      // Drop the weakest: lowest priority, then the most spent.
      let worst = 0;
      const score = (t: TimedLight) => (t.priority ?? 0) * 10 - t.age / t.life;
      for (let i = 1; i < this.list.length; i++) if (score(this.list[i]!) < score(this.list[worst]!)) worst = i;
      if (score(this.list[worst]!) > score(light)) return;
      this.list.splice(worst, 1);
    }
    this.list.push(light);
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const l = this.list[i]!;
      l.age += dt;
      if (l.age >= l.life) this.list.splice(i, 1);
    }
  }

  draw(out: LightList): void {
    for (const l of this.list) {
      const t = l.age / l.life;
      const k = t <= l.hold ? 1 : Math.pow(1 - (t - l.hold) / (1 - l.hold), 2);
      const c = l.color as [number, number, number];
      c[0] = l.base[0] * k;
      c[1] = l.base[1] * k;
      c[2] = l.base[2] * k;
      out.add(l);
    }
  }

  get count(): number {
    return this.list.length;
  }

  clear(): void {
    this.list.length = 0;
  }
}

interface TimedShock {
  x: number;
  y: number;
  kind: 0 | 1;
  age: number;
  life: number;
  /** Ring: final radius (m), peak strength; haze: radius, strength. */
  radius: number;
  strength: number;
  width: number;
  /** What it hands the frame (rewritten every frame, never reallocated). */
  view: ShockView;
}

/** Explosion rings racing outward and heat haze over the blast, fading with age. */
export class TimedShocks {
  private readonly list: TimedShock[] = [];

  ring(x: number, y: number, radius: number, strength: number, life: number): void {
    this.push({ x, y, kind: 0, age: 0, life, radius, strength, width: 1.1, view: { x, y, radius: 0, width: 0, strength: 0, kind: 0 } });
  }

  haze(x: number, y: number, radius: number, strength: number, life: number): void {
    this.push({ x, y, kind: 1, age: 0, life, radius, strength, width: 0, view: { x, y, radius: 0, width: 0, strength: 0, kind: 1 } });
  }

  private push(s: TimedShock): void {
    this.list.push(s);
    if (this.list.length > MAX_FX_SHOCKS) this.list.shift();
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i]!;
      s.age += dt;
      if (s.age >= s.life) this.list.splice(i, 1);
    }
  }

  draw(out: ShockView[]): void {
    for (const s of this.list) {
      const t = s.age / s.life;
      const v = s.view;
      if (s.kind === 0) {
        // The front races out and slows; the warp fades as it spreads. Rings first: they win the slots.
        const front = s.radius * (1 - Math.pow(1 - t, 2.2));
        v.radius = 0.3 + front;
        v.width = s.width * (1 + t);
        v.strength = s.strength * Math.pow(1 - t, 1.6);
        out.unshift(v);
      } else {
        const k = Math.min(1, t * 6) * Math.pow(1 - t, 1.3);
        v.radius = s.radius * (0.8 + 0.4 * t);
        v.strength = s.strength * k;
        out.push(v);
      }
    }
  }

  get count(): number {
    return this.list.length;
  }

  clear(): void {
    this.list.length = 0;
  }
}

/** Counters for the debug helpers and tests. */
export interface FxStats {
  events: Record<string, number>;
  hidden: number;
  dropped: number;
  wallMarks: number;
  /** Hits whose spray reached a wall behind the body (effects-wall-blood.ts). */
  wallSplashes: number;
}

/** What the effect handlers work with. */
export class FxEnv {
  readonly rng = new Rng(0xe5ec75);
  readonly lights = new TimedLights();
  readonly shocks = new TimedShocks();
  readonly decals = new DecalQueue();
  /** Blasts' balls of fire, drawn as volumes (fireballs.ts), on this env's clock (`time`). */
  readonly fireballs = new Fireballs();
  readonly stats: FxStats = { events: {}, hidden: 0, dropped: 0, wallMarks: 0, wallSplashes: 0 };
  /** Shooters whose next bullet whizzed past the local player (its tracer is drawn bright). */
  readonly nearMiss = new Set<number>();
  /** Where each soldier's last shot left the drawn muzzle (the flash): its bullets' tracers start there. */
  readonly muzzles = new Map<number, { x: number; y: number; z: number }>();
  /** Rounds on a leg out of a portal (the portal gun, client/tracer.ts): what they strike waits for the way they flew. */
  readonly legs = new RoundLegs();
  /** When each bullet hole still on a wall was made (effects-impacts keeps them bounded). */
  readonly markTimes: number[] = [];
  /** Full-screen flashes (a blast close by): colour, peak amount, age and life. */
  readonly screenFlashes: { color: RGB; amount: number; age: number; life: number }[] = [];
  /** Freeze the next frame as the flashbang afterimage. */
  captureAfterimage = false;
  /** Game seconds since the system started. */
  time = 0;
  /** How dark it is (0 day .. 1 night, client/sky darkness): flash lights stand out less against the sun. */
  dark = 0;
  private readonly later: { at: number; run: () => void }[] = [];

  constructor(readonly ctx: ClientContext) {}

  /** Run `run` after `delay` game seconds (dropped on a restart). */
  after(delay: number, run: () => void): void {
    this.later.push({ at: this.time + delay, run });
  }

  /**
   * Seconds until the tracer of `shooterId`'s last shot reaches (x, y) from the
   * drawn muzzle (client/tracer.ts: the sim's bullet is instant, its tracer flies
   * at TRACER_SPEED); 0 for a knife, a blast or an unknown muzzle.
   */
  tracerDelay(shooterId: number, source: string, x: number, y: number): number {
    return TRACER_SOURCES.has(source) ? this.flight(shooterId, x, y) : 0;
  }

  /** Seconds until the tracer of `shooterId`'s last shot passes (x, y) (0 for an unknown muzzle). */
  flight(shooterId: number, x: number, y: number): number {
    const m = this.muzzles.get(shooterId);
    return m ? legTime(this.legs.of(shooterId), m.x, m.y, x, y) : 0;
  }

  /** Run `show` when that tracer arrives (at once when it is already there): what a bullet strikes shows then, not before. */
  whenTracerArrives(shooterId: number, source: string, x: number, y: number, show: () => void): void {
    this.afterFlight(this.tracerDelay(shooterId, source, x, y), show);
  }

  /** Run `show` after a tracer's `flight` (at once when it is already there). */
  afterFlight(flight: number, show: () => void): void {
    if (flight < AT_ONCE) show();
    else this.after(flight, show);
  }

  update(dt: number): void {
    this.time += dt;
    this.lights.update(dt);
    this.shocks.update(dt);
    for (let i = this.screenFlashes.length - 1; i >= 0; i--) {
      const f = this.screenFlashes[i]!;
      f.age += dt;
      if (f.age >= f.life) this.screenFlashes.splice(i, 1);
    }
    for (let i = 0; i < this.later.length; ) {
      const job = this.later[i]!;
      if (job.at <= this.time) {
        this.later.splice(i, 1);
        job.run();
      } else i++;
    }
  }

  reset(): void {
    this.lights.clear();
    this.shocks.clear();
    this.decals.reset();
    this.fireballs.clear();
    this.later.length = 0;
    this.nearMiss.clear();
    this.muzzles.clear();
    this.legs.clear();
    this.markTimes.length = 0;
    this.screenFlashes.length = 0;
    this.captureAfterimage = false;
  }

  /** A soldier as a side (null when there is none: a dummy, a departed bot): whose an effect is, for the fog of war. */
  sideOf(soldierId: number): Side | null {
    return this.ctx.sim.soldier(soldierId) ?? null;
  }

  /** What a world object fights for — its owner and team (a thrown grenade's thrower): a scratch side, read at once. */
  ownerOf(e: { readonly owner: number; readonly team: number }): Side {
    const o = this.owner;
    o.id = e.owner;
    o.team = e.team;
    return o;
  }

  private readonly owner = { id: -1, team: -1 };

  /**
   * Fog of war: an effect at (x, y), `z` above the floor, of anyone but the
   * local player's friends (itself, its team, its allies: sim/teams/teams.ts
   * `friendly`), where the local eye cannot see it (the line rule from the
   * eye: a muzzle flash over a low wall is seen, a spark at its far foot is
   * not) is not drawn (explosion light and sound never hide). Counts what it
   * hides.
   */
  hidden(side: Readonly<Side> | null, x: number, y: number, z = 0): boolean {
    return this.hides(side, x, y, z, false);
  }

  /**
   * The same for what a soldier's own body shows (a reload, a flinch, a glint): hidden when the soldier is
   * (canSeeSoldier, its eyes `eyeZ` up: lower crouched; EYE_HEIGHT when not given).
   */
  hiddenSoldier(side: Readonly<Side> | null, x: number, y: number, eyeZ?: number): boolean {
    return this.hides(side, x, y, eyeZ ?? -1, true);
  }

  /** `z`: the point's height, or for a soldier its eyes' (−1: standing). */
  private hides(side: Readonly<Side> | null, x: number, y: number, z: number, soldier: boolean): boolean {
    const vis = this.ctx.visibility;
    if (!vis.enabled || side === null) return false;
    const me = this.ctx.sim.soldier(this.ctx.localId);
    if (!me || friendly(this.ctx.sim.state, me, side)) return false;
    if (soldier ? vis.canSeeSoldier(x, y, z >= 0 ? z : undefined, side.id >= 0 ? side.id : undefined) : vis.canSee(x, y, z)) return false;
    this.stats.hidden++;
    return true;
  }

  count(event: string): void {
    this.stats.events[event] = (this.stats.events[event] ?? 0) + 1;
  }

  /** Spawn up to `n` particles in `pool` by tier; returns how many to make. */
  budget(pool: Particles, n: number, tier: Tier): number {
    const k = budgeted(pool, n, tier);
    if (k < n) this.stats.dropped += n - k;
    return k;
  }
}
