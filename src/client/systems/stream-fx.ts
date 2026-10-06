/**
 * The flamethrower seen (Phase 4; its look's `stream`, client/looks/fire-gas/): the `streams` client system.
 *
 * - **The stream**, while the sim's pulses come (`stream` events): blobs of burning fuel leave the nozzle (the rig's
 *   muzzle anchor: the drawn wand's tip) at the look's rate along the wand, each cast through the world as it leaves
 *   and flying the sim's arc (client/systems/stream-blobs.ts), drawn each frame as a boiling ball of flame (lit
 *   kind Fire: white-hot out of the nozzle, cooling to orange and a sooty red as it flies and splashes) with a glow
 *   over every other one for the bloom; the jet of unburnt fuel out of the nozzle; one flickering, shadowed light
 *   along it (lighting the walls round it) and one where it splashes on a wall; heat haze along it; black smoke
 *   rolling off its far half and its splash; burning drops falling off it; embers where it splashes, some left
 *   glowing on the ground as they fade; splashes of burnt fuel on the floor where it comes down (long the way it
 *   flew, flung into fingers and drops: they build up into a charred smear where it dwells) and soot on the walls it
 *   strikes. A burst's first pulse flares at the nozzle. Let go, the blobs in flight fly on: the stream's tail.
 * - **The pilot light**, while it is in hand with fuel and not pouring: a small flame at the nozzle, and a faint
 *   light by night.
 *
 * A stream poured from a mount (its pulses name it: `mountId` — a sentry's nozzle on its building, sim/build/) is
 * the same stream, from the mount's nozzle instead of a soldier's hands (client/systems/stream-source.ts).
 *
 * An enemy's stream is drawn where the local eye can see it (blob by blob); its light never hides. Cosmetic: its own
 * RNG; it only reads the sim (the blobs' casts are the sim's read-only `castStream`).
 */
import { Rng } from "../../core/rng";
import { DECAL_KIND } from "../../render/decals";
import type { ShockView } from "../../render/frame";
import { ITEMS } from "../../sim/content";
import { held, spent } from "../../sim/items/inventory";
import { arcAt, castStream, streamRay } from "../../sim/items/stream-arc";
import type { StreamAction } from "../../sim/items/types";
import { windAt, type WindNow } from "../../sim/weather";
import { registerDebug } from "../debug-ext";
import type { DrawLists } from "../frame-builder";
import { lookOf, type StreamLook } from "../looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { seenByEye } from "../renderers/fog";
import { muzzleAnchor, type Anchor } from "../rig/anchors";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { fireFlicker } from "./area-fire";
import { budgeted, TIER } from "./effects-core";
import { SCORCH } from "./effects-palette";
import { sootStamps } from "./effects-wall-marks";
import { blobAt, lifeOf, smokeAt, wallSoot, type Blob, type BlobAt, type SmokeAt } from "./stream-blobs";
import { streamKey, streamSources } from "./stream-source";
import type { KnownSoldier } from "../../sim/known";

/** The stream is on while its last pulse is this recent (s: a pulse, and a tick for the frame's timing). */
const POURING = 0.08;
/** Most blobs a stream keeps (its life's worth at its rate, and its smoke's, with room). */
const MAX_BLOBS = 180;
/** Marks held for the next draw at most. */
const MAX_PENDING_MARKS = 256;
/** Wall soot: at least this far (m) from the last, or this long (s) after it. */
const SCORCH_GAP = 0.45;
const SCORCH_EVERY = 0.35;
/**
 * A splash of burnt fuel on the floor where a blob came down (render/glsl/burn-mark.ts `fuelSplash`): at least SPLASH.gap
 * m from the last or SPLASH.every s after it, its size (m), how long along the way it flew, how far its leading
 * edge is flung into fingers, how opaque (× the look's scorch: the splashes build up where the stream dwells); a
 * resting ember left glowing by one splash in `embers`.
 */
const SPLASH = { gap: 0.16, every: 0.1, size: [0.16, 0.3], stretch: [1.25, 1.8], fingers: [0.4, 1], alpha: [0.55, 0.85], embers: 0.6 } as const;

interface Stream {
  item: string;
  /** The mount it pours from (the entity's id: a sentry's nozzle on its building), or -1: the hands of the soldier it is kept under. */
  mount: number;
  /** Sim time of its last pulse, and that pulse's arc: where it comes down. */
  last: number;
  land: number;
  /** The burst's first pulse came: flare at the nozzle this frame. */
  flare: boolean;
  blobs: Blob[];
  due: number;
  smoke: number;
  drips: number;
  scorch: { x: number; y: number; t: number };
  soot: { x: number; y: number; t: number };
  hazes: [ShockView, ShockView];
}

type Emitted = FrameParticle & { color: [number, number, number] };

export function streamsSystem(): ClientSystem {
  const rng = new Rng(0xf1a3_e5);
  const streams = new Map<number, Stream>();
  const offs: (() => void)[] = [];
  const anchor: Anchor = { x: 0, y: 0, z: 0, dirX: 0, dirY: 0, dirZ: 0 };
  const ray = streamRay();
  /** Who pours the stream at hand, and from where (`sources.find` fills `src`: read it at once). */
  const sources = streamSources();
  const src = sources.src;
  const at: BlobAt = { x: 0, y: 0, z: 0, size: 0, heat: 0, soot: 0, alpha: 1, dirX: 1, dirY: 0, stretch: 0, along: 0, splash: false };
  const flame: Emitted = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: LIT_KIND.Fire, seed: 0 };
  const blob: Emitted & { dirX: number; dirY: number; stretch: number } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: LIT_KIND.Stream, seed: 0, dirX: 1, dirY: 0, stretch: 0 };
  const puff: Emitted = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: LIT_KIND.Smoke, seed: 0 };
  const smoke: SmokeAt = { x: 0, y: 0, z: 0, size: 0, alpha: 0 };
  const glow: Emitted = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Flame, seed: 0 };
  const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
  const drawn = { blobs: 0, particles: 0, streams: 0, pilots: 0 };
  /** Marks made during a frame's update, handed to the frame in its draw. */
  const pendingMarks: DrawLists["decals"] = [];
  let time = 0;
  let dark = 0;

  const streamOf = (item: string): { action: StreamAction; look: StreamLook } | null => {
    const action = ITEMS.find(item)?.fire;
    const look = lookOf(item)?.stream;
    return action?.kind === "stream" && look ? { action, look } : null;
  };

  const newStream = (item: string, mount = -1): Stream => ({
    item,
    mount,
    last: -Infinity,
    land: 0,
    flare: false,
    blobs: [],
    due: 0,
    smoke: 0,
    drips: 0,
    scorch: { x: 1e9, y: 1e9, t: -Infinity },
    soot: { x: 1e9, y: 1e9, t: -Infinity },
    hazes: [
      { x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 },
      { x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 },
    ],
  });

  /** A new blob leaving the nozzle of the stream's source (`src`) now, cast through the world. */
  const launch = (ctx: ClientContext, st: Stream, action: StreamAction): void => {
    sources.nozzle(st.item, anchor);
    const flat = Math.hypot(anchor.dirX, anchor.dirY) || 1;
    const heading = Math.atan2(anchor.dirY / flat, anchor.dirX / flat) + rng.range(-1, 1) * action.cone * 0.55;
    const land = st.land;
    castStream(ctx.sim, src.side, anchor.x, anchor.y, anchor.z, heading, land, action, ray);
    if (st.blobs.length >= MAX_BLOBS) st.blobs.shift();
    st.blobs.push({
      born: time,
      x0: anchor.x,
      y0: anchor.y,
      z0: anchor.z,
      c: Math.cos(heading),
      s: Math.sin(heading),
      land,
      arc: arcAt(action, land),
      end: ray.d,
      ex: ray.x,
      ey: ray.y,
      ez: ray.z,
      nx: ray.nx,
      ny: ray.ny,
      nz: ray.nz,
      what: ray.end,
      seed: rng.next(),
      splashed: false,
    });
  };

  /** One frame of a stream's life: new blobs while it pours, old ones gone; its smoke, drops, embers and marks. */
  const step = (ctx: ClientContext, key: number, st: Stream, dt: number, out: { scorch: DrawLists["decals"] }): void => {
    const def = streamOf(st.item);
    if (!def) return;
    const { action, look } = def;
    const there = sources.find(ctx, key, st.mount, st.item);
    const pouring = there && src.ready && ctx.sim.state.time - st.last <= POURING;
    if (pouring) {
      st.due += look.rate * dt;
      while (st.due >= 1) {
        st.due -= 1;
        launch(ctx, st, action);
      }
    } else st.due = 0;
    // The spent ones go (their lives differ: the smoke's is longer).
    let kept = 0;
    for (const b of st.blobs) if (time - b.born <= lifeOf(b, look)) st.blobs[kept++] = b;
    st.blobs.length = kept;
    if (kept === 0) return;
    const owner = there ? src.owner : -1;
    const team = there ? src.team : -1;
    // Burning drops falling off the flight (the smoke is the blobs' own: stream-blobs.ts smokeAt).
    st.drips += (pouring ? look.drips : 0) * dt;
    const drops = budgeted(ctx.lit, Math.floor(st.drips), TIER.Cosmetic);
    st.drips -= Math.floor(st.drips);
    for (let i = 0; i < drops; i++) {
      const b = st.blobs[Math.floor(rng.next() * st.blobs.length)]!;
      blobAt(b, time - b.born, action, look, time, at);
      if (!seenByEye(ctx, owner, team, at.x, at.y, at.z)) continue;
      if (!at.splash && time - b.born < b.end / look.speed) {
        const life = rng.range(0.35, 0.8);
        const I = rng.range(1.3, 2.2);
        ctx.lit.spawn({ x: at.x, y: at.y, z: at.z - at.size * 0.3, vx: b.c * look.speed * 0.25, vy: b.s * look.speed * 0.25, vz: -0.5, life, size: rng.range(0.035, 0.06), sizeEnd: rng.range(0.06, 0.1), color: [I, I * 0.45, I * 0.12], kind: LIT_KIND.Fire, gravity: 9.8, walls: true, restitution: 0.02, friction: 0.1, fadeIn: 0.01, fadeOut: life * 0.5 });
      }
    }
    // Each blob's splash, once: embers, and the scorch or soot it leaves.
    for (const b of st.blobs) {
      if (b.splashed || time - b.born < b.end / look.speed) continue;
      b.splashed = true;
      if (b.what === "body" || !seenByEye(ctx, owner, team, b.ex, b.ey, b.ez + 0.3)) continue;
      const sparks = budgeted(ctx.glow, rng.next() < 0.5 ? 2 : 1, TIER.Cosmetic);
      for (let i = 0; i < sparks; i++) ctx.glow.spawn({ x: b.ex, y: b.ey, z: b.ez + 0.1, vx: b.nx * 1.5 + rng.range(-1, 1), vy: b.ny * 1.5 + rng.range(-1, 1), vz: rng.range(0.8, 2.4), life: rng.range(0.4, 0.9), size: rng.range(0.012, 0.022), color: [3.6, 1.2, 0.3], kind: GLOW_KIND.Spark, stretch: 0.02, gravity: 2, drag: 1, walls: true, restitution: 0.3 });
      // An ember left glowing on the ground, fading as it cools.
      if (b.nz > 0.5 && budgeted(ctx.glow, rng.next() < SPLASH.embers ? 1 : 0, TIER.Cosmetic) > 0) {
        const life = rng.range(1.2, 2.8);
        const k = rng.range(0.7, 1.2);
        ctx.glow.spawn({ x: b.ex + b.c * rng.range(-0.1, 0.35) + rng.range(-0.12, 0.12), y: b.ey + b.s * rng.range(-0.1, 0.35) + rng.range(-0.12, 0.12), z: b.ez + 0.012, life, size: rng.range(0.01, 0.019), color: [2.9 * k, 0.85 * k, 0.16 * k], kind: GLOW_KIND.Spark, fadeIn: 0.05, fadeOut: life * 0.8 });
      }
      mark(ctx, st, b, look, out.scorch);
    }
  };

  /** The scorch a splash leaves: on the floor where the fuel comes down, soot up a wall's face — spaced out. */
  const mark = (ctx: ClientContext, st: Stream, b: Blob, look: StreamLook, decals: DrawLists["decals"]): void => {
    if (decals.length >= MAX_PENDING_MARKS) return;
    if (b.what === "wall" || b.what === "post") {
      if (time - st.soot.t < SCORCH_EVERY && Math.hypot(b.ex - st.soot.x, b.ey - st.soot.y) < SCORCH_GAP) return;
      const soot = wallSoot(ctx.sim.map, b.ex, b.ey, b.ez, b.nx, b.ny, rng.range(0.45, 0.7), look.scorch * rng.range(0.5, 0.8));
      if (!soot) return;
      for (const d of sootStamps([soot], rng.next())) decals.push(d);
      st.soot.x = b.ex;
      st.soot.y = b.ey;
      st.soot.t = time;
      return;
    }
    if (time - st.scorch.t < SPLASH.every && Math.hypot(b.ex - st.scorch.x, b.ey - st.scorch.y) < SPLASH.gap) return;
    decals.push({
      x: b.ex,
      y: b.ey,
      z: b.ez,
      radius: rng.range(SPLASH.size[0], SPLASH.size[1]),
      rot: Math.atan2(b.s, b.c) + rng.range(-0.25, 0.25),
      kind: DECAL_KIND.FuelSplash,
      color: SCORCH,
      alpha: look.scorch * rng.range(SPLASH.alpha[0], SPLASH.alpha[1]),
      seed: rng.next(),
      p: [rng.range(SPLASH.stretch[0], SPLASH.stretch[1]), rng.range(SPLASH.fingers[0], SPLASH.fingers[1])],
    });
    st.scorch.x = b.ex;
    st.scorch.y = b.ey;
    st.scorch.t = time;
  };

  /** Draw a stream's blobs, its jet, its lights and haze. How many particles it drew. */
  const drawStream = (ctx: ClientContext, key: number, st: Stream, out: DrawLists): number => {
    const def = streamOf(st.item);
    if (!def || st.blobs.length === 0) return 0;
    const { action, look } = def;
    const there = sources.find(ctx, key, st.mount, st.item);
    const owner = there ? src.owner : -1;
    const team = there ? src.team : -1;
    const fl = fireFlicker(time * 1.4, owner + 11);
    const I = look.bright * (0.85 + 0.3 * fl);
    const g = 0.35 + 0.65 * dark;
    let n = 0;
    let lx = 0;
    let ly = 0;
    let lz = 0;
    let lw = 0;
    let wall: Blob | null = null;
    for (let i = 0; i < st.blobs.length; i++) {
      const b = st.blobs[i]!;
      // Burnt out (its smoke may roll on: below).
      if (time - b.born > b.end / look.speed + look.linger) continue;
      blobAt(b, time - b.born, action, look, time, at);
      if (at.heat <= 0.01 || at.alpha <= 0.01) continue;
      // The light sits in the thick of the flight; the last blob splashing on a wall lights it up close.
      if (!at.splash) {
        lx += at.x * at.heat;
        ly += at.y * at.heat;
        lz += at.z * at.heat;
        lw += at.heat;
      } else if (b.what === "wall" || b.what === "post") wall = b;
      if (!seenByEye(ctx, owner, team, at.x, at.y, at.z)) continue;
      blob.x = at.x;
      blob.y = at.y;
      blob.z = at.z;
      blob.size = at.size;
      blob.color[0] = I;
      blob.color[1] = at.heat;
      blob.color[2] = at.soot;
      blob.alpha = at.alpha;
      blob.dirX = at.dirX;
      blob.dirY = at.dirY;
      blob.stretch = at.stretch;
      blob.seed = b.seed;
      ctx.lit.emit(blob);
      n++;
      // A glow over every third for the bloom (strong by night), over the hot ones.
      if (i % 3 === 0 && at.heat > 0.35) {
        const k = g * (at.heat - 0.3) * at.alpha;
        glow.x = at.x;
        glow.y = at.y;
        glow.z = at.z;
        glow.size = at.size * 1.3;
        glow.color[0] = 0.8 * k;
        glow.color[1] = 0.32 * k;
        glow.color[2] = 0.08 * k;
        glow.seed = b.seed;
        ctx.glow.emit(glow);
        n++;
      }
    }
    // Black smoke rolling up off the splashes, over the flames (drawn after them).
    const c = look.smoke.color;
    puff.color[0] = c[0];
    puff.color[1] = c[1];
    puff.color[2] = c[2];
    for (const b of st.blobs) {
      if (!smokeAt(b, time - b.born, look, wind.x, wind.y, smoke) || !seenByEye(ctx, owner, team, smoke.x, smoke.y, smoke.z)) continue;
      puff.x = smoke.x;
      puff.y = smoke.y;
      puff.z = smoke.z;
      puff.size = smoke.size;
      puff.alpha = smoke.alpha;
      puff.seed = b.seed;
      ctx.lit.emit(puff);
      n++;
    }
    // The jet out of the nozzle while it pours: small, white-hot, not yet spread.
    if (there && src.ready && ctx.sim.state.time - st.last <= POURING && seenByEye(ctx, owner, team, src.x, src.y, 1)) {
      sources.nozzle(st.item, anchor);
      for (let k = 0; k < 3; k++) {
        const d = look.jet * (k + 0.5) / 3;
        flame.x = anchor.x + anchor.dirX * d;
        flame.y = anchor.y + anchor.dirY * d;
        flame.z = anchor.z + anchor.dirZ * d;
        flame.size = look.size[0] * (0.7 + 0.25 * k);
        flame.color[0] = I * 1.3;
        flame.color[1] = flame.color[0] * 0.55;
        flame.color[2] = flame.color[0] * 0.25;
        flame.alpha = 1;
        flame.seed = (time * 7.3 + k * 0.31) % 1;
        ctx.lit.emit(flame);
        n++;
      }
      if (st.flare) {
        // The burst's first pulse: the fuel catching at the nozzle with a puff of flame.
        st.flare = false;
        for (let k = 0; k < 3; k++) ctx.lit.spawn({ x: anchor.x, y: anchor.y, z: anchor.z, vx: anchor.dirX * rng.range(1.5, 3) + rng.range(-0.5, 0.5), vy: anchor.dirY * rng.range(1.5, 3) + rng.range(-0.5, 0.5), vz: rng.range(0.3, 0.9), life: rng.range(0.2, 0.32), size: look.size[0] * 1.2, sizeEnd: look.size[1] * 0.45, color: [I, I * 0.5, I * 0.2], kind: LIT_KIND.Fire, drag: 5, fadeIn: 0.01, fadeOut: 0.28 });
      }
    }
    if (lw > 0) {
      const k = Math.min(1, lw / 8) * (1 - look.flicker + look.flicker * fl);
      out.lights.add({ x: lx / lw, y: ly / lw, z: Math.max(0.4, lz / lw), color: [look.light[0] * k, look.light[1] * k, look.light[2] * k], radius: look.lightRadius * (0.7 + 0.3 * k), shadows: true, priority: 3 });
      if (look.haze > 0) {
        const [h0, h1] = st.hazes;
        const mx = lx / lw;
        const my = ly / lw;
        h0.x = mx;
        h0.y = my;
        h0.radius = 1.3;
        h0.strength = look.haze * Math.min(1, lw / 8);
        out.shocks.push(h0);
        const last = st.blobs[st.blobs.length - 1]!;
        h1.x = last.ex;
        h1.y = last.ey;
        h1.radius = 1.1;
        h1.strength = look.haze * 0.7 * Math.min(1, lw / 8);
        out.shocks.push(h1);
      }
    }
    if (wall) {
      const k = 0.55 * (0.7 + 0.3 * fl);
      const n2 = Math.hypot(wall.nx, wall.ny) || 1;
      out.lights.add({ x: wall.ex + (wall.nx / n2) * 0.5, y: wall.ey + (wall.ny / n2) * 0.5, z: Math.max(0.5, wall.ez + 0.4), color: [look.light[0] * k, look.light[1] * k, look.light[2] * k], radius: look.lightRadius * 0.5, shadows: true, priority: 3 });
    }
    return n;
  };

  /** The pilot light at the nozzle of a stream item in hand with fuel, not pouring. */
  const pilot = (ctx: ClientContext, s: KnownSoldier, out: DrawLists): boolean => {
    const it = held(s);
    const look = it ? lookOf(it.def)?.stream : undefined;
    // (Its fuel and its draw are its bearer's to know: of anyone else's a client takes the tank to hold some, the gun to be up.)
    if (!it || !look || spent(it) || (s.drawTimer ?? 0) > 0 || s.reloadStage !== "idle") return false;
    const st = streams.get(s.id);
    if (st && ctx.sim.state.time - st.last <= POURING) return false;
    if (!seenByEye(ctx, s.id, s.team, s.x, s.y, 1)) return false;
    muzzleAnchor(s, it.def, s.aim, undefined, anchor);
    const p = look.pilot;
    const fl = fireFlicker(time * 2.2, s.id + 5);
    const x = anchor.x - anchor.dirX * 0.02;
    const y = anchor.y - anchor.dirY * 0.02;
    const z = anchor.z - 0.035;
    flame.x = x;
    flame.y = y;
    flame.z = z + 0.01;
    flame.size = p.size * (0.85 + 0.3 * fl);
    flame.color[0] = p.color[0] * (0.85 + 0.3 * fl);
    flame.color[1] = p.color[1];
    flame.color[2] = p.color[2];
    flame.alpha = 0.95;
    flame.seed = (time * 3.1) % 1;
    ctx.lit.emit(flame);
    glow.x = x;
    glow.y = y;
    glow.z = z + 0.02;
    glow.size = p.size * 2.2;
    const k = 0.3 + 0.7 * dark;
    glow.color[0] = 0.9 * k;
    glow.color[1] = 0.5 * k;
    glow.color[2] = 0.35 * k;
    glow.seed = 0.5;
    ctx.glow.emit(glow);
    if (dark > 0.2) {
      const L = dark * (0.75 + 0.25 * fl);
      out.lights.add({ x, y, z: z + 0.05, color: [p.light[0] * L, p.light[1] * L, p.light[2] * L], radius: p.reach, shadows: false, priority: 1 });
    }
    return true;
  };

  /** What a restart, or a new round, takes (client/round-clean.ts): the streams and the fuel they left burning. */
  const clear = (): void => {
    streams.clear();
  };
  return {
    name: "streams",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("stream", (e) => {
          const key = streamKey(e.soldierId, e.mountId);
          let st = streams.get(key);
          if (!st || st.item !== e.item) streams.set(key, (st = newStream(e.item, e.mountId ?? -1)));
          st.last = ctx.sim.state.time;
          st.land = e.land;
        }),
        ev.on("shot", (e) => {
          // A burst's first pulse flares at the nozzle.
          if (e.burst !== 0 || !streamOf(e.weapon)) return;
          const key = streamKey(e.soldierId, e.mountId);
          const st = streams.get(key);
          if (st) st.flare = true;
          else streams.set(key, { ...newStream(e.weapon, e.mountId ?? -1), flare: true });
        }),
        // (A mount's stream goes with its mount: its blobs burn out, then nothing keeps it.)
        ev.on("entityEnd", (e) => {
          const st = streams.get(streamKey(-1, e.entityId));
          if (st && st.blobs.length === 0) streams.delete(streamKey(-1, e.entityId));
        }),
        ev.on("leave", (e) => streams.delete(e.soldierId)),
        ev.on("reset", clear),
      );
      registerDebug("streams", {
        stats: () => ({ ...drawn, kept: streams.size, blobs: [...streams.values()].reduce((n, s) => n + s.blobs.length, 0) }),
      });
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      time = frame.time;
      dark = darkness(ctx.settings.timeOfDay);
      windAt(ctx.sim.rules, time, wind);
      if (frame.dt <= 0) return;
      // Marks wait for the next draw (several updates may come between two: a paused frame, a stepped scenario).
      for (const [key, st] of streams) step(ctx, key, st, frame.dt, { scorch: pendingMarks });
    },
    draw(ctx: ClientContext, frame: FrameInfo, out: DrawLists) {
      time = frame.time;
      drawn.blobs = 0;
      drawn.particles = 0;
      drawn.streams = 0;
      drawn.pilots = 0;
      for (const d of pendingMarks) out.decals.push(d);
      pendingMarks.length = 0;
      for (const [key, st] of streams) {
        const n = drawStream(ctx, key, st, out);
        if (n > 0) drawn.streams++;
        drawn.particles += n;
        drawn.blobs += st.blobs.length;
      }
      for (const s of ctx.sim.state.soldiers) if (s.alive && pilot(ctx, s, out)) drawn.pilots++;
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      streams.clear();
    },
  };
}
