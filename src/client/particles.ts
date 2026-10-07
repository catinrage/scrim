import type { RGB } from "../core/math";
import type { ParticleBatch } from "../render/frame";

/**
 * Glow batch kinds (additive): see render/glsl/particles.ts. APPEND-ONLY.
 * Star: a muzzle flash (spikes along `angle`, the long one forward); Tracer: a
 * segment particle (spawnTracer); Flame: a noisy fireball lick; Beam (Phase 4:
 * the laser rifle, client/systems/beams.ts) a stretch of a beam's glow — from
 * its head back `stretch` metres, round caps, the energy running along it.
 */
export const GLOW_KIND = { Glow: 0, Spark: 1, Ring: 2, Streak: 3, Star: 4, Tracer: 5, Flame: 6, Front: 7, Beam: 8 } as const;
/**
 * Lit batch kinds (alpha, lit): see render/glsl/particles.ts. APPEND-ONLY.
 * Casing: a brass cylinder that glints; Slab: a flat chip (stone, wood, straw,
 * a magazine); WallMark: a bullet hole standing on a wall face (its "velocity"
 * is the face normal); Smoke: a billowing puff lit per vertex, never fogged;
 * Brick: a rounded box (a dropped magazine, a block of debris); Flare: the
 * muzzle flash's star drawn emissive over the scene (it keeps its colour on
 * sunlit sand, where an additive glow washes out); Tracer: a tracer's
 * emissive core, a segment like the glow tracer (spawnTracer), drawn over the
 * scene so it reads by day; Fire: a boiling ball of flame drawn over the scene
 * (emissive), cooling from white-hot to a sooty red as it fades (its colour's
 * red channel is its brightness); CarvedSmoke: a smoke cloud's own puff (the
 * Smoke look), cut where bullets and blasts carved holes through the cloud
 * (the frame's uCarve holes, feedback round); Gas: a toxic cloud's wisp
 * (foundation P5: a low, flat, wispy haze whose fine lumps flow on the wind
 * and turn, lit per vertex as smoke is); Flames and Fuel: a burning pool's
 * flames in slices and its fuel, once — nothing emits them now (the pools are
 * fire volumes, client/fire-volume.ts); the shader draws them as Fire. Core:
 * a burning core of its own colour (a flare's; HDR), sputtering at its rim,
 * emissive; alpha is how white-hot its heart is. Beam (Phase 4: the laser
 * rifle): a stretch of a beam's core, placed as the glow Beam, emissive over
 * the scene — white-hot along its middle, its colour saturating toward its
 * edges. Molten: a molten spot standing on a wall face (placed as a WallMark:
 * its direction the face normal), emissive, its colour the heat the CPU gives
 * it, hotter at its heart, a ragged molten rim. Stream (Phase 4: the
 * flamethrower): a blob of burning fuel, stretched along its flight (its
 * direction), cooling to black smoke at its rim: red is its brightness, green
 * its heat, blue its soot, alpha how opaque it is; emissive. Wire (Phase 4:
 * the taser, client/systems/taser.ts): a thin wire, placed as the Beam (from
 * its head back `stretch` metres, round caps), lit as a thin cylinder with a
 * sheen along it — its colour is its albedo; draw it a pixel or so wide.
 * Shade: a soft disc lying on the floor (an incoming shell's shadow, a
 * warning's glow on the ground), drawn as a Puff but flat: the smoke, dust
 * and fire kinds are volumes, depth-tested at their top so they veil whoever
 * stands in them (render/glsl/particle-volume.ts); a Shade stays under them.
 */
export const LIT_KIND = { Puff: 0, Dust: 1, Chunk: 2, Droplet: 3, Casing: 4, Slab: 5, WallMark: 6, Smoke: 7, Brick: 8, Flare: 9, Tracer: 10, Fire: 11, CarvedSmoke: 12, Gas: 13, Flames: 14, Fuel: 15, Core: 16, Beam: 17, Molten: 18, Stream: 19, Wire: 20, Shade: 21 } as const;

/** What particles collide with: the tile height field (GameMap has it). */
export interface ParticleWorld {
  /** Tile height in metres (0 floor; outside the map counts as a tall solid). */
  heightAt(tx: number, ty: number): number;
  /** Covered tiles have a roof at `roof` metres that particles bounce off. */
  isCovered?(tx: number, ty: number): boolean;
}

export interface ParticleSpec {
  x: number;
  y: number;
  z?: number;
  vx?: number;
  vy?: number;
  vz?: number;
  life: number;
  size: number;
  sizeEnd?: number;
  color: RGB;
  alpha?: number;
  drag?: number;
  gravity?: number;
  kind?: number;
  stretch?: number;
  /** Particles bounce off the floor instead of sinking. */
  bounce?: boolean;
  /** Collide with the world's solids too: bounce off wall faces, land on tops (needs setWorld). Implies bounce. */
  walls?: boolean;
  /** Vertical speed kept on a floor bounce (default 0.35) and horizontal speed kept (default 0.6). */
  restitution?: number;
  friction?: number;
  /** Sliding friction on the ground once it stops hopping (1/s, default 6): stone lets a casing skitter, sand stops it. */
  slide?: number;
  /** Oriented quad: it faces `angle` (radians), turning at `spin` rad/s, instead of its velocity. */
  angle?: number;
  spin?: number;
  /** Seconds to fade in and out (defaults: a twelfth and a third of the life). */
  fadeIn?: number;
  fadeOut?: number;
  /** Report where it lands (takeLanded) and die there: blood droplets become decals. */
  stamp?: boolean;
  // appended (the fire-look track: embers spiralling up and drifting)
  /** The air it rides (m/s): its drag pulls it toward this velocity (the wind), not to rest. */
  airX?: number;
  airY?: number;
  /** It whirls round as it flies (rad/s): its velocity through the air turns, so it spirals (an ember on a fire's draught). */
  swirl?: number;
}

/** A tracer segment (spawnTracer). */
export interface TracerSpec {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  /** Height at the end (default z0): the path climbs or dips linearly. */
  z1?: number;
  speed: number;
  tail: number;
  width: number;
  color: RGB;
  alpha?: number;
  /** GLOW_KIND.Tracer (default) in the glow pool, LIT_KIND.Tracer in the lit one. */
  kind?: number;
}

/** A velocity change (m/s) for `Particles.push`. */
export interface PushVelocity {
  vx: number;
  vy: number;
  vz: number;
}

/** A particle that landed with `stamp` set. */
export interface Landing {
  x: number;
  y: number;
  z: number;
  size: number;
  color: RGB;
}

/** A particle drawn for one frame only (emit): computed afresh by its system every frame. */
export interface FrameParticle {
  x: number;
  y: number;
  z: number;
  size: number;
  color: RGB;
  alpha: number;
  kind: number;
  /** Orientation (unit vector; default +x) and extra length along it. */
  dirX?: number;
  dirY?: number;
  stretch?: number;
  /** 0..1: the shader's per-particle random (shape, spin). */
  seed?: number;
}

export const MAX_PARTICLES = 6000;
/** Per-frame particles (emit) on top of the pool. */
export const MAX_FRAME_PARTICLES = 1024;
/** Landings kept until the effects system takes them. */
export const MAX_LANDINGS = 256;
/** Covered roofs (m): debris thrown up in the tunnel does not fly through them. */
export const PARTICLE_ROOF = 2.2;

const FIELDS = 25;
const F_BOUNCE = 1;
const F_WALLS = 2;
const F_ORIENTED = 4;
const F_STAMP = 8;
const F_SEGMENT = 16;
const F_RESTING = 32;
/** A floor contact slower than this (m/s) stops the hopping: it slides, then rests. */
const HOP_SPEED = 0.45;
/** Below this ground speed a sliding particle rests. */
const REST_SPEED = 0.04;
const WALL_RESTITUTION = 0.4;
/** Longest move per physics sub-step for colliding particles (m): no tunnelling through a 1 m wall. */
const MAX_STEP = 0.2;

/** Floats per particle in `aux`: floor friction, slide, swirl (rad/s), the air's velocity x, y (m/s). */
const AUX = 5;

/** The shader reads the kind as the integer part and a seed from the fraction (render/glsl/particles.ts). */
const kindCode = (kind: number, seed: number): number => kind + Math.min(0.999, Math.max(0, seed)) * 0.9;

/**
 * Pooled CPU particle system (ported from Sonic Sense). The client keeps two:
 * `glow` (additive) and `lit` (alpha, lit by the scene lighting). Besides the
 * plain particles it knows oriented ones (casings, chips), ones that collide
 * with the map (setWorld), tracer segments, landings to report, and
 * per-frame particles (emit) that a system recomputes every frame.
 *
 * Field layout: 0 x, 1 y, 2 z, 3 vx, 4 vy, 5 vz, 6 life, 7 life0, 8 size,
 * 9 sizeEnd, 10–12 rgb, 13 alpha, 14 drag, 15 gravity, 16 kind, 17 stretch
 * (segments: tail length), 18 flags, 19 angle, 20 spin, 21 fade-in s,
 * 22 fade-out s, 23 restitution (segments: path length), 24 seed (the
 * shader's per-particle random); floor friction, slide, swirl and the air it
 * rides (x, y) live in `aux` (AUX floats each).
 */
export class Particles {
  private readonly s: Float32Array;
  /** Friction and slide per particle (floor contact), its swirl and the air it rides (AUX floats each). */
  private readonly aux: Float32Array;
  private readonly out: Float32Array;
  private readonly frameOut: Float32Array;
  /** Scratch for the batch's particles above the overhead layer (made the first time there are any). */
  private high: Float32Array | null = null;
  private frameCount = 0;
  private world: ParticleWorld | null = null;
  private landed: Landing[] = [];
  /** The list handed out by the last takeLanded (swapped back in on the next: no allocation per frame). */
  private taken: Landing[] = [];
  /** Spawn counter: each particle's seed (a golden-ratio sequence, well spread over 0..1). */
  private seq = 0;
  count = 0;
  /** Most particles alive at once (the graphics quality's budget; the pool's capacity at most). */
  budget: number;

  constructor(readonly capacity = MAX_PARTICLES) {
    this.budget = capacity;
    this.s = new Float32Array(capacity * FIELDS);
    this.aux = new Float32Array(capacity * AUX);
    this.out = new Float32Array((capacity + MAX_FRAME_PARTICLES) * 12);
    this.frameOut = this.out.subarray(capacity * 12);
  }

  /** The map particles with `walls` collide with (null: floor only). */
  setWorld(world: ParticleWorld | null): void {
    this.world = world;
  }

  /** Free slots left in the pool. */
  get free(): number {
    return Math.max(0, this.limit - this.count);
  }

  /**
   * Particles alive at most: the budget, within the capacity. What the effects' tiers thin against
   * (systems/effects-core.ts `budgeted`), so a lower quality drops its cosmetic bits first, never its tracers.
   */
  get limit(): number {
    return Math.min(this.capacity, this.budget);
  }

  spawn(p: ParticleSpec): void {
    if (this.count >= this.limit) return;
    const i = this.count++;
    const o = i * FIELDS;
    const s = this.s;
    s[o] = p.x;
    s[o + 1] = p.y;
    s[o + 2] = p.z ?? 0.05;
    s[o + 3] = p.vx ?? 0;
    s[o + 4] = p.vy ?? 0;
    s[o + 5] = p.vz ?? 0;
    s[o + 6] = p.life;
    s[o + 7] = p.life;
    s[o + 8] = p.size;
    s[o + 9] = p.sizeEnd ?? p.size;
    s[o + 10] = p.color[0];
    s[o + 11] = p.color[1];
    s[o + 12] = p.color[2];
    s[o + 13] = p.alpha ?? 1;
    s[o + 14] = p.drag ?? 0;
    s[o + 15] = p.gravity ?? 0;
    s[o + 16] = p.kind ?? 0;
    s[o + 17] = p.stretch ?? 0;
    let flags = 0;
    if (p.bounce) flags |= F_BOUNCE;
    if (p.walls) flags |= F_WALLS | F_BOUNCE;
    if (p.angle !== undefined || p.spin !== undefined) flags |= F_ORIENTED;
    if (p.stamp) flags |= F_STAMP;
    s[o + 18] = flags;
    s[o + 19] = p.angle ?? 0;
    s[o + 20] = p.spin ?? 0;
    s[o + 21] = Math.max(1e-4, p.fadeIn ?? p.life / 12);
    s[o + 22] = Math.max(1e-4, p.fadeOut ?? p.life / 3);
    s[o + 23] = p.restitution ?? 0.35;
    s[o + 24] = (this.seq++ * 0.6180339887) % 1;
    const a = i * AUX;
    this.aux[a] = p.friction ?? 0.6;
    this.aux[a + 1] = p.slide ?? 6;
    this.aux[a + 2] = p.swirl ?? 0;
    this.aux[a + 3] = p.airX ?? 0;
    this.aux[a + 4] = p.airY ?? 0;
  }

  /**
   * A tracer: a streak whose head flies from (x0, y0, z0) to (x1, y1, z1) at
   * `speed`, trailing `tail` metres behind it; the head stops at the end and
   * the tail catches up. `width` is its half width. Glow (the halo that
   * blooms) or lit (LIT_KIND.Tracer: the emissive core that holds its colour
   * on sunlit sand) by `kind`.
   */
  spawnTracer(t: TracerSpec): void {
    const length = Math.hypot(t.x1 - t.x0, t.y1 - t.y0);
    if (this.count >= this.limit || length <= 1e-3 || t.speed <= 0) return;
    const ux = (t.x1 - t.x0) / length;
    const uy = (t.y1 - t.y0) / length;
    const kind = t.kind ?? GLOW_KIND.Tracer;
    this.spawn({ x: t.x0, y: t.y0, z: t.z0, vx: ux * t.speed, vy: uy * t.speed, life: (length + t.tail) / t.speed, size: t.width, color: t.color, alpha: t.alpha ?? 1, kind, stretch: t.tail, fadeIn: 1e-4, fadeOut: 1e-4 });
    const o = (this.count - 1) * FIELDS;
    this.s[o + 18] = F_SEGMENT;
    this.s[o + 23] = length;
    // Segments never integrate: vz holds the climb (m per metre of path) from z0 to z1.
    this.s[o + 5] = ((t.z1 ?? t.z0) - t.z0) / length;
  }

  /** Draw a particle this frame only (a system recomputes it every frame). Dropped when the frame list is full. */
  emit(p: FrameParticle): void {
    if (this.frameCount >= MAX_FRAME_PARTICLES) return;
    const k = this.frameCount++ * 12;
    const o = this.frameOut;
    o[k] = p.x;
    o[k + 1] = p.y;
    o[k + 2] = p.z;
    o[k + 3] = p.size;
    o[k + 4] = p.color[0];
    o[k + 5] = p.color[1];
    o[k + 6] = p.color[2];
    o[k + 7] = p.alpha;
    o[k + 8] = p.dirX ?? 1;
    o[k + 9] = p.dirY ?? 0;
    o[k + 10] = p.stretch ?? 0;
    o[k + 11] = kindCode(p.kind, p.seed ?? 0);
  }

  /**
   * Shove the particles within `reach` of (x, y) (an HE blast, feedback
   * round): `shove` gets each one's position and kind and returns the
   * velocity to add, or null to leave it. A shoved particle stops resting and
   * an oriented one spins up. Tracers are never shoved. Returns how many moved.
   */
  push(x: number, y: number, reach: number, shove: (px: number, py: number, pz: number, kind: number, i: number) => PushVelocity | null): number {
    const s = this.s;
    let moved = 0;
    for (let i = 0; i < this.count; i++) {
      const o = i * FIELDS;
      const flags = s[o + 18]!;
      if (flags & F_SEGMENT) continue;
      const dx = s[o]! - x;
      const dy = s[o + 1]! - y;
      if (dx * dx + dy * dy >= reach * reach) continue;
      const v = shove(s[o]!, s[o + 1]!, s[o + 2]!, s[o + 16]!, i);
      if (!v) continue;
      s[o + 3] = s[o + 3]! + v.vx;
      s[o + 4] = s[o + 4]! + v.vy;
      s[o + 5] = s[o + 5]! + v.vz;
      s[o + 18] = flags & ~F_RESTING;
      if (flags & F_ORIENTED) s[o + 20] = s[o + 20]! + Math.hypot(v.vx, v.vy) * (s[o + 24]! < 0.5 ? -2.5 : 2.5);
      moved++;
    }
    return moved;
  }

  /** Landings since the last call (particles spawned with `stamp`); valid until the next call. */
  takeLanded(): readonly Landing[] {
    const out = this.landed;
    this.landed = this.taken;
    this.landed.length = 0;
    this.taken = out;
    return out;
  }

  clear(): void {
    this.count = 0;
    this.frameCount = 0;
    this.landed.length = 0;
  }

  update(dt: number): void {
    const s = this.s;
    let i = 0;
    while (i < this.count) {
      const o = i * FIELDS;
      s[o + 6] = s[o + 6]! - dt;
      if (s[o + 6]! <= 0 || !this.advance(i, o, dt)) {
        this.remove(i);
        continue;
      }
      i++;
    }
  }

  /** Move one particle by dt. False when it is gone (a stamped landing). */
  private advance(i: number, o: number, dt: number): boolean {
    const s = this.s;
    const flags = s[o + 18]!;
    if (flags & (F_SEGMENT | F_RESTING)) return true;
    if (flags & F_ORIENTED) s[o + 19] = s[o + 19]! + s[o + 20]! * dt;
    const world = this.world;
    if (!(flags & F_WALLS) || !world) {
      this.integrate(i, o, dt);
      if (flags & F_BOUNCE && s[o + 2]! < 0.01) {
        s[o + 2] = 0.01;
        s[o + 5] = Math.abs(s[o + 5]!) * s[o + 23]!;
        s[o + 3] = s[o + 3]! * this.aux[i * AUX]!;
        s[o + 4] = s[o + 4]! * this.aux[i * AUX]!;
        if (flags & F_STAMP) return this.land(o);
      }
      return true;
    }
    // sqrt, not Math.hypot (per particle per frame: hypot is several times slower in V8).
    const vx = s[o + 3]!;
    const vy = s[o + 4]!;
    const vz = s[o + 5]!;
    const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
    const steps = Math.min(8, Math.max(1, Math.ceil((speed * dt) / MAX_STEP)));
    const h = dt / steps;
    for (let k = 0; k < steps; k++) {
      const landed = this.collide(world, i, o, h);
      if (landed && flags & F_STAMP) return this.land(o);
      if (s[o + 18]! & F_RESTING) break;
    }
    return true;
  }

  private integrate(i: number, o: number, dt: number): void {
    const s = this.s;
    const drag = Math.exp(-s[o + 14]! * dt);
    const a = i * AUX;
    const swirl = this.aux[a + 2]!;
    const ax = this.aux[a + 3]!;
    const ay = this.aux[a + 4]!;
    if (swirl !== 0 || ax !== 0 || ay !== 0) {
      // Its velocity through the air turns by its swirl and fades by its drag; the air carries it on.
      let rx = s[o + 3]! - ax;
      let ry = s[o + 4]! - ay;
      if (swirl !== 0) {
        const c = Math.cos(swirl * dt);
        const n = Math.sin(swirl * dt);
        const t = c * rx - n * ry;
        ry = n * rx + c * ry;
        rx = t;
      }
      s[o + 3] = ax + rx * drag;
      s[o + 4] = ay + ry * drag;
    } else {
      s[o + 3] = s[o + 3]! * drag;
      s[o + 4] = s[o + 4]! * drag;
    }
    s[o + 5] = s[o + 5]! * drag - s[o + 15]! * dt;
    s[o] = s[o]! + s[o + 3]! * dt;
    s[o + 1] = s[o + 1]! + s[o + 4]! * dt;
    s[o + 2] = s[o + 2]! + s[o + 5]! * dt;
  }

  /** One sub-step against the tile height field. True when it touched the ground. */
  private collide(world: ParticleWorld, i: number, o: number, h: number): boolean {
    const s = this.s;
    const px = s[o]!;
    const py = s[o + 1]!;
    const pz = s[o + 2]!;
    this.integrate(i, o, h);
    const ptx = Math.floor(px);
    const pty = Math.floor(py);
    let tx = Math.floor(s[o]!);
    let ty = Math.floor(s[o + 1]!);
    const z = s[o + 2]!;
    let ground = world.heightAt(tx, ty);
    if (z < ground && pz < ground - 1e-3) {
      // Into a solid's face: reflect the axis (or axes) it crossed.
      let hitX = tx !== ptx && world.heightAt(tx, pty) > z;
      let hitY = ty !== pty && world.heightAt(ptx, ty) > z;
      if (!hitX && !hitY) {
        hitX = tx !== ptx;
        hitY = ty !== pty;
      }
      const f = this.aux[i * AUX]!;
      if (hitX) {
        s[o] = px;
        s[o + 3] = -s[o + 3]! * WALL_RESTITUTION;
        s[o + 4] = s[o + 4]! * (0.5 + f * 0.5);
      }
      if (hitY) {
        s[o + 1] = py;
        s[o + 4] = -s[o + 4]! * WALL_RESTITUTION;
        s[o + 3] = s[o + 3]! * (0.5 + f * 0.5);
      }
      s[o + 20] = -s[o + 20]! * 0.7;
      tx = Math.floor(s[o]!);
      ty = Math.floor(s[o + 1]!);
      ground = world.heightAt(tx, ty);
    }
    if (world.isCovered?.(tx, ty) && s[o + 2]! > PARTICLE_ROOF && pz <= PARTICLE_ROOF) {
      s[o + 2] = PARTICLE_ROOF;
      s[o + 5] = -Math.abs(s[o + 5]!) * WALL_RESTITUTION;
    }
    if (s[o + 2]! > ground) return false;
    // On the ground (the floor, or a solid's top).
    s[o + 2] = ground;
    const vz = s[o + 5]!;
    if (vz < -HOP_SPEED) {
      const f = this.aux[i * AUX]!;
      s[o + 5] = -vz * s[o + 23]!;
      s[o + 3] = s[o + 3]! * f;
      s[o + 4] = s[o + 4]! * f;
      s[o + 20] = s[o + 20]! * 0.6;
      return true;
    }
    // Too slow to hop: slide to a stop, then rest.
    s[o + 5] = 0;
    const k = Math.exp(-this.aux[i * AUX + 1]! * h);
    s[o + 3] = s[o + 3]! * k;
    s[o + 4] = s[o + 4]! * k;
    s[o + 20] = s[o + 20]! * k;
    if (Math.sqrt(s[o + 3]! * s[o + 3]! + s[o + 4]! * s[o + 4]!) < REST_SPEED) {
      s[o + 3] = 0;
      s[o + 4] = 0;
      s[o + 20] = 0;
      s[o + 18] = s[o + 18]! | F_RESTING;
    }
    return true;
  }

  private land(o: number): boolean {
    const s = this.s;
    if (this.landed.length < MAX_LANDINGS) {
      this.landed.push({ x: s[o]!, y: s[o + 1]!, z: s[o + 2]!, size: s[o + 8]!, color: [s[o + 10]!, s[o + 11]!, s[o + 12]!] });
    }
    return false;
  }

  private remove(i: number): void {
    const last = this.count - 1;
    if (i !== last) {
      this.s.copyWithin(i * FIELDS, last * FIELDS, last * FIELDS + FIELDS);
      this.aux.copyWithin(i * AUX, last * AUX, last * AUX + AUX);
    }
    this.count--;
  }

  /** Read one particle's position and state (tests, debug). */
  peek(i: number): { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; kind: number; resting: boolean } | null {
    if (i < 0 || i >= this.count) return null;
    const s = this.s;
    const o = i * FIELDS;
    return { x: s[o]!, y: s[o + 1]!, z: s[o + 2]!, vx: s[o + 3]!, vy: s[o + 4]!, vz: s[o + 5]!, life: s[o + 6]!, kind: s[o + 16]!, resting: (s[o + 18]! & F_RESTING) !== 0 };
  }

  /**
   * The batch to draw: every live particle, then the frame's own (emit). Those higher than `above` (m: the top
   * of the overhead layer drawn this frame — canopies, roofs; Infinity when there is none) go last, each group
   * in its order, and `low` counts the others: the renderer draws them under the overhead layer and the high
   * ones over it (a glint at a shell's apex stays over a palm; overhead round).
   */
  batch(above = Infinity): ParticleBatch {
    const s = this.s;
    const out = this.out;
    for (let i = 0; i < this.count; i++) {
      const o = i * FIELDS;
      const k = i * 12;
      const life = s[o + 6]!;
      const life0 = s[o + 7]!;
      const age = life0 - life;
      const t = 1 - life / life0;
      const flags = s[o + 18]!;
      const fade = Math.min(1, age / s[o + 21]!) * Math.min(1, life / s[o + 22]!);
      out[k + 3] = s[o + 8]! + (s[o + 9]! - s[o + 8]!) * t;
      out[k + 4] = s[o + 10]!;
      out[k + 5] = s[o + 11]!;
      out[k + 6] = s[o + 12]!;
      out[k + 7] = s[o + 13]! * fade;
      out[k + 11] = kindCode(s[o + 16]!, s[o + 24]!);
      if (flags & F_SEGMENT) {
        // Head and tail along the path; the head waits at the end while the tail comes in.
        const speed = Math.sqrt(s[o + 3]! * s[o + 3]! + s[o + 4]! * s[o + 4]!);
        const dx = s[o + 3]! / speed;
        const dy = s[o + 4]! / speed;
        const run = age * speed;
        const head = Math.min(run, s[o + 23]!);
        const tail = Math.min(head, Math.max(0, run - s[o + 17]!));
        out[k] = s[o]! + dx * head;
        out[k + 1] = s[o + 1]! + dy * head;
        out[k + 2] = s[o + 2]! + s[o + 5]! * head;
        out[k + 8] = dx;
        out[k + 9] = dy;
        out[k + 10] = head - tail;
        continue;
      }
      out[k] = s[o]!;
      out[k + 1] = s[o + 1]!;
      out[k + 2] = s[o + 2]!;
      if (flags & F_ORIENTED) {
        out[k + 8] = Math.cos(s[o + 19]!);
        out[k + 9] = Math.sin(s[o + 19]!);
      } else {
        out[k + 8] = s[o + 3]!;
        out[k + 9] = s[o + 4]!;
      }
      out[k + 10] = s[o + 17]!;
    }
    // Per-frame particles already sit right after the pool's slots; pack them behind the live ones.
    const n = this.count;
    if (this.frameCount > 0 && n < this.capacity) out.copyWithin(n * 12, this.capacity * 12, (this.capacity + this.frameCount) * 12);
    const count = n + this.frameCount;
    this.frameCount = 0;
    return { count, data: out, low: above === Infinity ? count : this.lowFirst(count, above) };
  }

  /** Move the particles of the batch higher than `above` behind the others (both groups keep their order); how many stay low. */
  private lowFirst(count: number, above: number): number {
    const out = this.out;
    const high = (this.high ??= new Float32Array(out.length));
    let low = 0;
    let up = 0;
    for (let i = 0; i < count; i++) {
      const k = i * 12;
      if (out[k + 2]! > above) {
        for (let j = 0; j < 12; j++) high[up * 12 + j] = out[k + j]!;
        up++;
      } else {
        if (low !== i) out.copyWithin(low * 12, k, k + 12);
        low++;
      }
    }
    if (up > 0) out.set(high.subarray(0, up * 12), low * 12);
    return low;
  }
}
