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
import { rosterRow } from "../../sim/interest/roster";
import type { Side } from "../../sim/teams/teams";
import { NO_TEAM } from "../../sim/types";
import type { LightInput, LightList } from "../frame-builder";
import type { Particles } from "../particles";
import type { ClientContext } from "../system";
import { HeardShots, legTime, RoundLegs, TRACER_SOURCES, tracerTime } from "../tracer";
import { DecalQueue } from "./effects-decals";
import { Fireballs } from "./fireballs";
import { ownSoldier } from "../../sim/view";

/** Delays shorter than this show at once (a quarter of a 60 Hz frame). */
const AT_ONCE = 1 / 240;

/** Somebody the local player was not told of (a server's filter): on no team, nobody's friend. */
const STRANGER: Side = { id: -1, team: NO_TEAM };

/**
 * Light priorities: above the lamps (0), so a flash is never the one dropped. A blast's burning bits (`embers`) burn
 * for seconds, many at once: they rank under a muzzle flash, so in the frame's light budget
 * (client/frame-builder.ts) they are the first to go, and never keep a flash dark.
 */
export const PRIORITY = { embers: 1, muzzle: 2, flash: 4, explosion: 6 } as const;
/** Effect lights alive at once (`TimedLights`). */
export const MAX_FX_LIGHTS = 10;
/**
 * The lights that linger (a fire's glow, a blast's burning bits: longer than LINGER s) hold at most this many of the
 * slots: the others are always a flash's. Of these, the lights that rank under a flash (the burning bits) leave
 * GLOW_SLOTS to the ones that do not: a blast landing right after another still gets its fire's glow.
 */
export const MAX_LINGERING = 8;
const GLOW_SLOTS = 1;
/**
 * A light that lives longer than this (s) lingers. Every flash is shorter (a muzzle's 0.06 s, a blast's 0.34–0.52 s,
 * a mine's 0.7 s), every fire's glow longer (1 s and more).
 */
const LINGER = 0.75;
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

/** How much of its full strength a light has left (1 while it holds, then a quick fall-off to 0). */
function fade(l: TimedLight): number {
  const t = l.age / l.life;
  return t <= l.hold ? 1 : Math.pow(Math.max(0, 1 - (t - l.hold) / (1 - l.hold)), 2);
}

/** How bright a light is now: its colour at full strength (its luminance), as far as it has faded. */
const brightness = (l: TimedLight): number => (0.2126 * l.base[0] + 0.7152 * l.base[1] + 0.0722 * l.base[2]) * fade(l);

/** How two lights rank: below 0 when `a` is the weaker — of a lower priority, or as high and dimmer now. */
function rank(a: TimedLight, b: TimedLight): number {
  const p = (a.priority ?? 0) - (b.priority ?? 0);
  return p !== 0 ? p : brightness(a) - brightness(b);
}

/** Does it linger (a fire's glow, a burning bit), or is it a flash? */
const lingers = (l: TimedLight): boolean => l.life > LINGER;

/**
 * Flash lights with a life: full for a moment, then a quick fall-off; MAX_FX_LIGHTS at once.
 *
 * No light is put out before its time for another to linger, and no flash goes without a slot:
 *  - a light that lingers is given its slot as it is spawned, or never: the lingering lights hold MAX_LINGERING slots
 *    at most (the burning bits GLOW_SLOTS fewer), so the surplus bits of a big blast simply burn without a light;
 *  - a flash takes a free slot — there are two at least — and with every slot taken, the weakest flash's (the lowest
 *    priority, then the dimmest now; of two as bright, the further spent): a muzzle flash always gets its light.
 *    Anything under a muzzle flash's priority takes only the slot of a flash weaker than itself.
 */
export class TimedLights {
  private readonly list: TimedLight[] = [];

  add(l: Omit<LightInput, "color"> & { color: RGB; life: number; hold?: number }): void {
    const light: TimedLight = { ...l, color: [l.color[0], l.color[1], l.color[2]], base: l.color, age: 0, hold: l.hold ?? 0.25 };
    const flash = !lingers(light) && (light.priority ?? 0) >= PRIORITY.muzzle;
    if (lingers(light)) {
      let held = 0;
      for (const t of this.list) if (lingers(t)) held++;
      if (held >= MAX_LINGERING - ((light.priority ?? 0) < PRIORITY.muzzle ? GLOW_SLOTS : 0)) return;
    }
    if (this.list.length >= MAX_FX_LIGHTS) {
      // Every slot taken: a flash gives way (there are two at least), never a lingering light.
      let worst: TimedLight | null = null;
      for (const t of this.list) {
        if (lingers(t)) continue;
        const r = worst ? rank(t, worst) : -1;
        if (r < 0 || (r === 0 && t.age / t.life > worst!.age / worst!.life)) worst = t;
      }
      if (!worst || (!flash && rank(worst, light) >= 0)) return;
      this.list.splice(this.list.indexOf(worst), 1);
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
      const k = fade(l);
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
  /** Shots heard and not seen this frame (a server's `sound`, client/tracer.ts): what their rounds strike waits for a tracer from there. */
  readonly heard = new HeardShots();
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
    const h = this.heard.from(shooterId);
    if (h) return tracerTime(h.x, h.y, x, y);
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
    this.heard.turn();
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
    this.heard.turn();
    this.markTimes.length = 0;
    this.screenFlashes.length = 0;
    this.captureAfterimage = false;
  }

  /**
   * A soldier as a side (null when there is none: a dummy, a departed bot): whose an effect is, for the fog of war.
   * Behind a server's filter (sim/interest/: the state has its roster) a soldier the state does not hold — or nobody
   * at all: a doer the player was not told of — is no friend of the player's: its row's side, or a stranger's, so
   * the fog hides what it does out of sight as it hides an enemy's.
   */
  sideOf(soldierId: number): Side | null {
    const st = this.ctx.sim.state;
    return this.ctx.sim.soldier(soldierId) ?? (st.roster ? (rosterRow(st, soldierId) ?? STRANGER) : null);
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
   * local player — an enemy's or a friend's (the world under the fog shows
   * what the player's own eyes see: an ally's flash in the fog would show
   * where it is) —, where the local eye cannot see it (the line rule from the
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
    const me = ownSoldier(this.ctx.sim, this.ctx.localId);
    if (!me || side.id === me.id) return false;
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
