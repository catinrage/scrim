/**
 * The blades' effects (ROADMAP Phase 4; their looks: client/looks/melee/):
 *
 * - **A blade's trail** (its look's `trail`: the machete): as it swings — on
 *   the sim's `melee`, and through a chop's wind-up — its tip is followed
 *   frame by frame (the rig's pose: rig/anchors.ts), and a bright steel arc
 *   streams behind it, each stretch fading over the trail's life.
 * - **A running saw** (its look's `saw`: the chainsaw): blue-grey two-stroke
 *   smoke puffing out of its muffler (its model's port anchor), faster with
 *   the revs; and its teeth's blows — every pulse, `continuous` in its fire
 *   style, so the generic effects leave them here — a stream of sparks off a
 *   wall along the chain's run and a gouge in it now and then, a spray of
 *   blood and a red mist thrown off a body (the droplets land as stains:
 *   the effects system stamps them).
 * - **The refuel's can** (its look's `saw.can`): drawn in the off hand while
 *   the rig holds it (a reload's MAG_STATE.InHand), tipped over the cap as it
 *   pours (the sim's reload stage `magIn`).
 */
import { actorLookOf } from "../looks/actor-looks";
import { DAMAGE_TYPES } from "../../sim/content";
import type { SimEventMap } from "../../sim/events";
import { held, spent } from "../../sim/items/inventory";
import { eyeHeight } from "../../sim/stance";
import { friendly } from "../../sim/teams/teams";
import { registerDebug } from "../debug-ext";
import { lookOf, strikesOnAndOn, type TrailLook } from "../looks";
import { drawModel, NO_ANIM2, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { ejectAnchor, livePose, muzzleAnchor, type Anchor } from "../rig/anchors";
import { MAG_STATE } from "../rig/body";
import { ORDER } from "../rig/draw";
import { DRAW_SCALE } from "../rig/space";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { budgeted, TIER } from "./effects-core";
import { BLOOD, scale, SPARK } from "./effects-palette";
import type { KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** How long after a swing its tip is followed (s): the machete's sweep is over by then. */
const SWING_FOLLOW = 0.4;
/** Tip samples a trail keeps. */
const TRAIL_SAMPLES = 24;
/** Two-stroke smoke: blue-grey, and how long a puff lives (s). */
const EXHAUST: readonly [number, number, number] = [0.5, 0.56, 0.66];
const EXHAUST_LIFE = 1.4;
/** A gouge in the wall at most this often (s) while the saw bites it. */
const GOUGE_EVERY = 0.35;

interface Sample {
  at: number;
  /** The tip (world). */
  x: number;
  y: number;
  z: number;
  /** The hilt (world): the band runs between it and the tip. */
  hx: number;
  hy: number;
  hz: number;
}

/** The trail's soft band behind the tip's bright line: its middle along the blade (hilt 0 .. tip 1), its half depth, its brightness. */
const BAND = { at: 0.78, half: 0.2, bright: 0.3 } as const;

/** What each soldier keeps: its blade's tip samples and until when to follow it; its saw's exhaust and gouge clocks. */
interface Blade {
  samples: Sample[];
  until: number;
  smoke: number;
  gouge: number;
}

export interface MeleeFxStats {
  trails: number;
  segments: number;
  puffs: number;
  sparks: number;
  sprays: number;
  cans: number;
}

/** Soldier `id` is a body that does not bleed (its actor's look: a skeleton's bones). */
function bloodless(ctx: ClientContext, id: number): boolean {
  const s = ctx.sim.soldier(id);
  return s !== undefined && actorLookOf(s.actor)?.chips !== undefined;
}

export function meleeFxSystem(): ClientSystem {
  const blades = new Map<number, Blade>();
  const stats: MeleeFxStats = { trails: 0, segments: 0, puffs: 0, sparks: 0, sprays: 0, cans: 0 };
  const tip: Anchor = { x: 0, y: 0, z: 0, dirX: 0, dirY: 0, dirZ: 0 };
  const port: Anchor = { x: 0, y: 0, z: 0, dirX: 0, dirY: 0, dirZ: 0 };
  const seg: FrameParticle = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 0, kind: GLOW_KIND.Streak, dirX: 1, dirY: 0, stretch: 0 };
  const can = placeOf();
  const unsub: (() => void)[] = [];
  let now = 0;
  let seed = 0.61;
  const rand = (): number => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  const blade = (id: number): Blade => {
    let b = blades.get(id);
    if (!b) blades.set(id, (b = { samples: [], until: -1, smoke: 0, gouge: 0 }));
    return b;
  };

  function attach(ctx: ClientContext): void {
    const ev = ctx.sim.events;
    // A swing, or a chop's wind-up: follow the blade's tip (a pulse of a saw is no swing).
    unsub.push(
      ev.on("melee", (e) => {
        if (!e.pulse && lookOf(e.item)?.trail) blade(e.soldierId).until = now + SWING_FOLLOW;
      }),
    );
    unsub.push(
      ev.on("busy", (e) => {
        if (e.what === "melee" && e.state === "start" && lookOf(e.item)?.trail) blade(e.soldierId).until = now + e.time + SWING_FOLLOW;
      }),
    );
    unsub.push(
      ev.on("impact", (e) => {
        if (strikesOnAndOn(e.weapon)) bite(ctx, e);
      }),
    );
    unsub.push(
      ev.on("hit", (e) => {
        // (Only a blow that draws blood: a laser's beam burns on and on too, bloodless.)
        if (strikesOnAndOn(e.source) && e.targetKind === "soldier" && DAMAGE_TYPES.find(e.damageType ?? "")?.blood !== false && !bloodless(ctx, e.targetId)) spray(ctx, e);
      }),
    );
    unsub.push(ev.on("leave", (e) => blades.delete(e.soldierId)));
    unsub.push(ev.on("reset", () => blades.clear()));
    registerDebug("meleeFx", { stats: () => ({ ...stats }) });
  }

  /** The local player, friends, and whoever the local eye sees (the soldiers' fog of war). */
  function seen(ctx: ClientContext, s: KnownSoldier): boolean {
    if (s.id === ctx.localId) return true;
    const me = ownSoldier(ctx.sim, ctx.localId);
    return (me !== undefined && friendly(ctx.sim.state, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s));
  }

  /** A saw's teeth on a wall: sparks thrown back along the chain's run, and a gouge now and then. */
  function bite(ctx: ClientContext, e: SimEventMap["impact"]): void {
    if (!ctx.visibility.canSee(e.x + e.nx * 0.1, e.y + e.ny * 0.1, e.z)) return;
    const s = ctx.sim.soldier(e.soldierId);
    const face = Math.atan2(e.ny, e.nx);
    const n = budgeted(ctx.glow, e.surface === "metal" || e.surface === "stone" ? 7 : 3, TIER.Normal);
    for (let i = 0; i < n; i++) {
      // Off the chain toward the sawyer's right, and back out of the cut.
      const side = s ? s.aim + Math.PI / 2 : face;
      const a = face * 0.6 + side * 0.4 + (rand() - 0.5) * 1.3;
      const v = 3 + rand() * 6;
      ctx.glow.spawn({ x: e.x + e.nx * 0.02, y: e.y + e.ny * 0.02, z: e.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand() * 2.2 - 0.3, life: 0.15 + rand() * 0.3, size: 0.012 + rand() * 0.01, color: scale(SPARK, 0.8 + rand() * 0.6), kind: GLOW_KIND.Spark, stretch: 0.06, drag: 1.5, gravity: 8, walls: true });
      stats.sparks++;
    }
    const d = budgeted(ctx.lit, 1, TIER.Cosmetic);
    if (d > 0) ctx.lit.spawn({ x: e.x + e.nx * 0.05, y: e.y + e.ny * 0.05, z: e.z, vx: e.nx * 0.5, vy: e.ny * 0.5, vz: 0.2, life: 0.6, size: 0.04, sizeEnd: 0.2, color: [0.62, 0.58, 0.52], alpha: 0.3, drag: 3, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
    const b = blade(e.soldierId);
    if (now - b.gouge < GOUGE_EVERY) return;
    b.gouge = now;
    ctx.lit.spawn({ x: e.x, y: e.y, z: e.z, life: 25, size: 0.07, color: [0.08, 0.07, 0.06], kind: LIT_KIND.WallMark, angle: face, spin: 0, fadeIn: 1e-4, fadeOut: 4 });
  }

  /** A saw's teeth in a body: blood thrown off to the side along the chain, and a red mist. */
  function spray(ctx: ClientContext, e: SimEventMap["hit"]): void {
    const t = ctx.sim.soldier(e.targetId);
    if (!t || !seen(ctx, t)) return;
    stats.sprays++;
    const drops = budgeted(ctx.lit, 6, TIER.Normal);
    for (let i = 0; i < drops; i++) {
      const a = e.angle + Math.PI / 2 + (rand() - 0.3) * 1.6;
      const v = 1.5 + rand() * 3.5;
      ctx.lit.spawn({ x: e.x, y: e.y, z: e.z * (0.8 + rand() * 0.25), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand() * 2.2, life: 3, size: 0.01 + rand() * 0.013, color: BLOOD, gravity: 9.8, drag: 0.3, kind: LIT_KIND.Droplet, walls: true, stamp: true, fadeIn: 1e-4 });
    }
    if (budgeted(ctx.lit, 1, TIER.Cosmetic) > 0) {
      const a = e.angle + Math.PI / 2;
      ctx.lit.spawn({ x: e.x, y: e.y, z: e.z, vx: Math.cos(a) * 0.9, vy: Math.sin(a) * 0.9, vz: 0.1, life: 0.45, size: 0.05, sizeEnd: 0.28, color: BLOOD, alpha: 0.4, drag: 4, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.02 });
    }
  }

  function update(ctx: ClientContext, frame: FrameInfo): void {
    now = frame.time;
    stats.puffs = 0;
    for (const s of ctx.sim.state.soldiers) {
      const it = s.alive ? held(s) : null;
      const look = it ? lookOf(it.def) : undefined;
      if (!it || !look) continue;
      if (look.trail) follow(s, it.def);
      if (look.saw && !spent(it) && seen(ctx, s)) exhaust(ctx, s, it.def, look.saw.exhaust, it.spin, frame.dt);
    }
  }

  /** While a swing is on, the tip's place now. */
  function follow(s: KnownSoldier, item: string): void {
    const b = blades.get(s.id);
    if (!b || now > b.until) return;
    const pose = livePose(s.id);
    if (!pose || pose.weapon.id !== item) return;
    muzzleAnchor(s, item, s.aim, pose, tip);
    const g = pose.weapon.origin;
    b.samples.push({ at: now, x: tip.x, y: tip.y, z: tip.z, hx: g.x * DRAW_SCALE.xy, hy: g.y * DRAW_SCALE.xy, hz: g.z * DRAW_SCALE.z });
    if (b.samples.length > TRAIL_SAMPLES) b.samples.shift();
  }

  /** Two-stroke smoke out of the muffler: `rate` puffs a second from idling to full revs. */
  function exhaust(ctx: ClientContext, s: KnownSoldier, item: string, rate: readonly [number, number], revs: number, dt: number): void {
    const b = blade(s.id);
    b.smoke += dt * (rate[0] + (rate[1] - rate[0]) * revs);
    const pose = livePose(s.id);
    if (!pose || pose.weapon.id !== item) return;
    while (b.smoke >= 1) {
      b.smoke -= 1;
      if (budgeted(ctx.lit, 1, TIER.Cosmetic) === 0) continue;
      ejectAnchor(s, item, s.aim, pose, port);
      // Out to the left of the saw (its muffler's side), faster with the revs.
      const v = (0.4 + revs * 1.2) * 0.3;
      ctx.lit.spawn({ x: port.x, y: port.y, z: port.z, vx: Math.sin(s.aim) * v + (rand() - 0.5) * 0.3, vy: -Math.cos(s.aim) * v + (rand() - 0.5) * 0.3, vz: 0.25 + rand() * 0.3, life: EXHAUST_LIFE * (0.7 + rand() * 0.6), size: 0.07, sizeEnd: 0.36 + revs * 0.3, color: EXHAUST, alpha: 0.34 + revs * 0.22, drag: 1.8, gravity: -0.15, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.05 });
      stats.puffs++;
    }
  }

  function draw(ctx: ClientContext, _frame: FrameInfo, out: Parameters<NonNullable<ClientSystem["draw"]>>[2]): void {
    stats.trails = stats.segments = stats.cans = 0;
    const cam = ctx.camera.view();
    for (const s of ctx.sim.state.soldiers) {
      const b = blades.get(s.id);
      const it = s.alive ? held(s) : null;
      const look = it ? lookOf(it.def) : undefined;
      if (b && look?.trail && seen(ctx, s)) trail(ctx, b, look.trail);
      // The gas can in the off hand while a saw is refuelled, tipped over the cap as it pours.
      const pose = livePose(s.id);
      const canModel = look?.saw?.can;
      if (!it || !canModel || !pose || pose.weapon.id !== it.def || pose.weapon.mag !== MAG_STATE.InHand || !seen(ctx, s)) continue;
      const pour = s.reloadStage === "magIn";
      can.x = pose.handL.x * DRAW_SCALE.xy;
      can.y = pose.handL.y * DRAW_SCALE.xy;
      can.z = pose.handL.z * DRAW_SCALE.z - 0.02;
      // Its spout toward the saw's cap: across the saw (its right), tipped down over it as it pours.
      can.yaw = pour ? pose.weapon.yaw + Math.PI / 2 : s.aim - 0.9;
      can.pitch = pour ? -0.75 : -0.1;
      can.roll = 0;
      can.scale = -1;
      can.anim = NO_ANIM;
      can.anim2 = NO_ANIM2;
      can.baseX = s.x;
      can.baseY = s.y;
      can.floor = eyeHeight(s);
      can.shadow = 0;
      drawModel(out, cam, modelRow(canModel), can, (s.id === ctx.localId ? ORDER.local : ORDER.soldier) + 0.01);
      stats.cans++;
    }
  }

  /** The trail behind a blade's tip: a streak between each two samples still alive, fading with its age. */
  function trail(ctx: ClientContext, b: Blade, look: TrailLook): void {
    const list = b.samples;
    while (list.length > 0 && now - list[0]!.at > look.life) list.shift();
    if (list.length < 2) return;
    stats.trails++;
    for (let i = 1; i < list.length; i++) {
      const p = list[i - 1]!;
      const q = list[i]!;
      const k = 1 - (now - q.at) / look.life;
      const fade = k * k;
      // The tip's bright line, and the soft band the blade swept behind it (as deep as the blade's outer part).
      if (streak(ctx, p, q, 1, look.width * (0.55 + 0.45 * k), fade, look)) stats.segments++;
      const depth = Math.hypot(q.x - q.hx, q.y - q.hy) * BAND.half;
      streak(ctx, p, q, BAND.at, Math.max(look.width, depth), fade * BAND.bright, look);
    }
  }

  /** One streak of the band from sample p to q, `f` along the blade (hilt 0 .. tip 1). False when too short to see. */
  function streak(ctx: ClientContext, p: Sample, q: Sample, f: number, width: number, alpha: number, look: TrailLook): boolean {
    const px = p.hx + (p.x - p.hx) * f;
    const py = p.hy + (p.y - p.hy) * f;
    const qx = q.hx + (q.x - q.hx) * f;
    const qy = q.hy + (q.y - q.hy) * f;
    const len = Math.hypot(qx - px, qy - py);
    if (len < 0.008) return false;
    seg.x = (px + qx) / 2;
    seg.y = (py + qy) / 2;
    seg.z = (p.hz + (p.z - p.hz) * f + q.hz + (q.z - q.hz) * f) / 2;
    seg.dirX = (qx - px) / len;
    seg.dirY = (qy - py) / len;
    seg.size = width;
    seg.stretch = len / 2 / width;
    seg.color = look.color;
    seg.alpha = alpha;
    seg.kind = GLOW_KIND.Streak;
    ctx.glow.emit(seg);
    return true;
  }

  return {
    name: "melee-fx",
    attach,
    update,
    draw,
    dispose() {
      for (const u of unsub) u();
      unsub.length = 0;
      blades.clear();
    },
  };
}

const NO_ANIM = [0, 0, 0, 0] as const;
