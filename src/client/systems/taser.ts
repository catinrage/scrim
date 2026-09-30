/**
 * The taser (Phase 4; the `taser` fire style and its look's `wires`: client/looks/taser/): what the looks draw of it
 * beyond the probes' own model (their projectile renderer) and a stunned body's arcs (the status's look:
 * client/systems/status-fx.ts):
 *
 * - the SHOT: a kick for the shooter's camera, a blue-white spark at the cartridge's face, a breath of nitrogen, a
 *   spray of confetti tags (the cartridge's ID tags) fluttering down to lie on the floor;
 * - the WIRES — two thin lacquered wires from the cartridge to the two probes: taut behind them in flight, to the body
 *   they struck while the current runs (its arcs crackling between the probes, their glow), and slack on the floor
 *   once they drop — the probes falling short, the stun over, the cartridge swapped, the gun put away, the shooter too
 *   far off —, lying there `linger` s before they fade (client/taser-wires.ts);
 * - a DRIVE STUN's contact: sparks bursting where the contacts pressed in, a snap of arcs, a flash of light;
 * - the spent cartridge dropped at the bay on a reload;
 * - tased yourself, the view shaking with the current.
 *
 * An enemy's wires show where the local eye sees them (the fog of war). `__echo.ext.taser.stats()`: wires flying,
 * stuck and lying, the pieces drawn.
 */
import type { RGB } from "../../core/math";
import { Rng } from "../../core/rng";
import { PROJECTILES } from "../../sim/content";
import { isHeld } from "../../sim/damage/status";
import { heldDef } from "../../sim/items/inventory";
import type { ProjectileEntity } from "../../sim/projectiles/projectile";
import type { Soldier } from "../../sim/state";
import { friendly } from "../../sim/teams/teams";
import { registerDebug } from "../debug-ext";
import type { Pose } from "../interpolate";
import { lookOf, projectileLookOf, type WireLook } from "../looks";
import { PROBE_GAP } from "../looks/taser/model";
import { GLOW_KIND, LIT_KIND } from "../particles";
import { magAnchor, muzzleAnchor, type Anchor } from "../rig/anchors";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { drawHanging, drawLying, lyingWire, LYING_POINTS, type P3 } from "../taser-wires";
import { drawArc } from "./status-shock";

/** Probes in flight on their wires: the projectile, whose, what, where the gun was, its wires' bows. */
interface Flying {
  id: number;
  shooter: number;
  item: string;
  look: WireLook;
  def: string;
  from: P3;
  bow: number;
}

/** Probes in a body, their wires back to the gun: until when the current runs (sim time), where on the body. */
interface Stuck {
  shooter: number;
  target: number;
  item: string;
  look: WireLook;
  /** Sim time the current stops (the stun's end). */
  until: number;
  /** Where they struck, off the body's centre: distance, angle off its facing, height. */
  dist: number;
  turn: number;
  z: number;
  bow: number;
  /** The gun's muzzle last drawn (where the wires fall from if the gun is gone), and the body's last place. */
  gun: P3;
  last: { x: number; y: number };
}

/** Wires lying on the floor: their two lines' points, when they fell (real s), what they are. */
interface Lying {
  look: WireLook;
  born: number;
  pts: Float32Array;
}

/** A body's point struck by the probes: its centre, how it faces. */
interface Body {
  x: number;
  y: number;
  angle: number;
}

/** Seconds a jolt that did not take (numb, a shield) keeps its wires on the body before they drop. */
const NO_TAKE = 0.35;
/** Beyond the wire's reach and this much more (m) the wires pull out and drop. */
const SNAP = 1.5;
/** The wires' length (m): the probes' tether. */
const tetherOf = (def: string): number => PROJECTILES.find(def)?.tether ?? 6;
/** How much larger than life a projectile look draws what flies (the darts' spread follows it). */
const scaleOf = (def: string): number => projectileLookOf(def)?.scale ?? 1;
/** Most wire pairs lying at once (the oldest go first). */
const MAX_LYING = 12;
/** The two probes on a body: this far either side of the strike across its front (m), and above and below it. */
const ON_BODY = { across: 0.05, up: 0.1 } as const;
/** A contact's burst: sparks, and how long its snap of arcs lasts (s). */
const CONTACT = { sparks: 22, snap: 0.14 } as const;
/** The tag confetti's colours (paper dots: yellow, white, pink, green). */
const TAG_COLORS: readonly RGB[] = [
  [0.72, 0.62, 0.12],
  [0.78, 0.78, 0.74],
  [0.7, 0.32, 0.42],
  [0.3, 0.6, 0.3],
];

interface TaserStats {
  flying: number;
  stuck: number;
  lying: number;
  pieces: number;
}

export function taserSystem(): ClientSystem {
  const flying: Flying[] = [];
  const stuck: Stuck[] = [];
  const lying: Lying[] = [];
  /** Contacts' snaps of arcs still showing: where, until when (real s). */
  const snaps: { x: number; y: number; z: number; until: number; look: WireLook }[] = [];
  const rng = new Rng(0x7a5e);
  const offs: (() => void)[] = [];
  const stats: TaserStats = { flying: 0, stuck: 0, lying: 0, pieces: 0 };
  const at: Anchor = { x: 0, y: 0, z: 0, dirX: 1, dirY: 0, dirZ: 0 };
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const gunA: P3 = { x: 0, y: 0, z: 0 };
  const gunB: P3 = { x: 0, y: 0, z: 0 };
  const endA: P3 = { x: 0, y: 0, z: 0 };
  const endB: P3 = { x: 0, y: 0, z: 0 };
  const body: Body = { x: 0, y: 0, angle: 0 };
  let now = 0;

  /** Can the local eye see (x, y, z) of `s`'s wires? A friend's always show. */
  const seenBy = (ctx: ClientContext, s: Soldier | undefined) => (p: Readonly<P3>): boolean => {
    const vis = ctx.visibility;
    if (!vis.enabled || !s) return true;
    const me = ctx.sim.soldier(ctx.localId);
    if (!me || friendly(ctx.sim.state, me, s)) return true;
    return vis.canSee(p.x, p.y, p.z);
  };

  /** The gun's two bays (the cartridge's face) of `s` holding `item`, drawn this frame, into gunA and gunB; false: not in hand. */
  const bays = (s: Soldier | undefined, item: string): boolean => {
    if (!s || !s.alive || heldDef(s).id !== item) return false;
    muzzleAnchor(s, item, s.aim, undefined, at);
    // The upper and lower bays, seen from above a hair apart across the aim.
    const cx = -at.dirY * 0.006;
    const cy = at.dirX * 0.006;
    gunA.x = at.x + cx;
    gunA.y = at.y + cy;
    gunA.z = at.z + 0.008;
    gunB.x = at.x - cx;
    gunB.y = at.y - cy;
    gunB.z = at.z - 0.008;
    return true;
  };

  /** Where body `id` is drawn now (a soldier, or a body entity: a dummy), into `body`; false: gone. */
  const bodyOf = (ctx: ClientContext, frame: FrameInfo, id: number): boolean => {
    const s = ctx.sim.soldier(id);
    if (s) {
      if (!s.alive) return false;
      frame.interp.pose(id, s.x, s.y, 0, s.aim, frame.alpha, pose);
    } else {
      const e = ctx.sim.world.get(id);
      if (!e) return false;
      frame.interp.pose(id, e.x, e.y, 0, e.angle, frame.alpha, pose);
    }
    body.x = pose.x;
    body.y = pose.y;
    body.angle = pose.angle;
    return true;
  };

  /** The two probes of `w` in its body, into endA and endB. */
  const probesIn = (w: Stuck): void => {
    const a = body.angle + w.turn;
    const x = body.x + Math.cos(a) * w.dist;
    const y = body.y + Math.sin(a) * w.dist;
    const cx = -Math.sin(a) * ON_BODY.across;
    const cy = Math.cos(a) * ON_BODY.across;
    endA.x = x + cx;
    endA.y = y + cy;
    endA.z = w.z + ON_BODY.up;
    endB.x = x - cx;
    endB.y = y - cy;
    endB.z = w.z - ON_BODY.up;
  };

  /** Two wires dropped from (the gun's) `from` to `to`, lying on the floor. */
  const drop = (ctx: ClientContext, look: WireLook, from: P3, to: P3): void => {
    const pts = new Float32Array(LYING_POINTS * 3 * 2);
    const ground = (x: number, y: number): number => ctx.sim.map.groundAt(x, y);
    const seed = Math.floor(rng.next() * 4294967296);
    lyingWire(from, to, seed, ground, pts, 0);
    // The second a hand's width off the first at the far end.
    const far = { x: to.x + rng.range(-0.08, 0.08), y: to.y + rng.range(-0.08, 0.08), z: to.z };
    lyingWire(from, far, seed ^ 0x5bd1e995, ground, pts, LYING_POINTS * 3);
    lying.push({ look, born: now, pts });
    while (lying.length > MAX_LYING) lying.shift();
  };

  /** Stuck wires `i` fall: from the gun (or where it last was) to the body's feet (where it last was). */
  const unstick = (ctx: ClientContext, i: number): void => {
    const w = stuck[i]!;
    stuck.splice(i, 1);
    drop(ctx, w.look, w.gun, { x: w.last.x, y: w.last.y, z: 0 });
  };

  /** The shot: the camera's kick, the spark, the breath of gas and the confetti tags at the cartridge's face. */
  const shot = (ctx: ClientContext, s: Soldier, look: WireLook, x: number, y: number, z: number): void => {
    const dx = Math.cos(s.aim);
    const dy = Math.sin(s.aim);
    if (s.id === ctx.localId) {
      ctx.camera.kick(-dx * look.kick, -dy * look.kick);
      ctx.camera.shake(look.shake);
    }
    if (!seenBy(ctx, s)({ x, y, z })) return;
    ctx.glow.spawn({ x: x + dx * 0.02, y: y + dy * 0.02, z, life: 0.07, size: 0.07, sizeEnd: 0.12, color: look.arc, kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.05 });
    for (let i = 0; i < 5; i++) {
      const a = s.aim + rng.range(-0.5, 0.5);
      const v = rng.range(2, 5);
      ctx.glow.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.3, 0.6), life: rng.range(0.05, 0.12), size: 0.012, color: look.arc, kind: GLOW_KIND.Spark, stretch: 0.015, drag: 5 });
    }
    ctx.lit.spawn({ x: x + dx * 0.05, y: y + dy * 0.05, z, vx: dx * 1.2 + s.vx * 0.5, vy: dy * 1.2 + s.vy * 0.5, vz: 0.2, life: 1.1, size: 0.05, sizeEnd: 0.35, color: [0.62, 0.64, 0.66], alpha: 0.18, drag: 2.5, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
    for (let i = 0; i < look.tags; i++) {
      const a = s.aim + rng.range(-0.7, 0.7);
      const v = rng.range(0.8, 3.2);
      const life = rng.range(7, 11);
      ctx.lit.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.2, 1.4), life, size: 0.016, color: TAG_COLORS[i % TAG_COLORS.length]!, gravity: 2.2, drag: 3.2, kind: LIT_KIND.Slab, walls: true, restitution: 0.1, friction: 0.9, angle: rng.range(0, 6.28), spin: rng.range(-18, 18), fadeIn: 1e-4, fadeOut: 1.5 });
    }
  };

  /** A contact's burst where a drive stun pressed in (and the snap of arcs after it). */
  const contact = (ctx: ClientContext, look: WireLook, x: number, y: number, z: number, took: boolean): void => {
    const n = took ? CONTACT.sparks : Math.round(CONTACT.sparks / 3);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, 6.28);
      const v = rng.range(1.5, 4.5);
      ctx.glow.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.5, 2), life: rng.range(0.1, 0.3), size: 0.013, color: look.arc, kind: GLOW_KIND.Spark, stretch: 0.02, gravity: 9.8, drag: 3, walls: true });
    }
    ctx.glow.spawn({ x, y, z, life: 0.12, size: took ? 0.2 : 0.1, sizeEnd: 0.05, color: look.arc, kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.1 });
    snaps.push({ x, y, z, until: now + CONTACT.snap, look });
  };

  return {
    name: "taser",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("launch", (e) => {
          const look = lookOf(e.item)?.wires;
          const s = ctx.sim.soldier(e.soldierId);
          if (!look || !s) return;
          flying.push({ id: e.projectileId, shooter: e.soldierId, item: e.item, look, def: e.def, from: { x: e.x, y: e.y, z: e.z }, bow: rng.range(-1, 1) });
          shot(ctx, s, look, e.x, e.y, e.z);
        }),
        ev.on("tase", (e) => {
          const look = lookOf(e.item)?.wires;
          if (!look) return;
          const shooter = ctx.sim.soldier(e.soldierId);
          if (!e.probes) {
            if (seenBy(ctx, shooter)({ x: e.x, y: e.y, z: e.z })) contact(ctx, look, e.x, e.y, e.z, e.hold > 0);
            return;
          }
          // The probes that struck: the shooter's in flight (its one cartridge's).
          const i = flying.findIndex((f) => f.shooter === e.soldierId);
          const f = i >= 0 ? flying.splice(i, 1)[0]! : null;
          const target = ctx.sim.soldier(e.targetId);
          const entity = target ? null : ctx.sim.world.get(e.targetId);
          const cx = target?.x ?? entity?.x ?? e.x;
          const cy = target?.y ?? entity?.y ?? e.y;
          const facing = target?.aim ?? entity?.angle ?? 0;
          // The current runs its stun's hold on a soldier it took on; through a body entity (a dummy), its payload's.
          const payload = f ? PROJECTILES.find(f.def)?.payload : undefined;
          const hold = e.hold > 0 ? e.hold : !target && payload?.kind === "stun" ? payload.hold : NO_TAKE;
          stuck.push({
            shooter: e.soldierId,
            target: e.targetId,
            item: e.item,
            look,
            until: ctx.sim.state.time + hold,
            dist: Math.hypot(e.x - cx, e.y - cy),
            turn: Math.atan2(e.y - cy, e.x - cx) - facing,
            z: e.z,
            bow: f?.bow ?? rng.range(-1, 1),
            gun: { x: shooter?.x ?? e.x, y: shooter?.y ?? e.y, z: 1.2 },
            last: { x: cx, y: cy },
          });
          if (shooter?.id === ctx.localId || e.targetId === ctx.localId) ctx.camera.shake(e.targetId === ctx.localId ? 0.35 : 0.05);
        }),
        // A cartridge swapped: its wires go with it, and the spent one falls at the bay.
        ev.on("reload", (e) => {
          if (e.stage !== "magOut") return;
          const look = lookOf(e.weapon)?.wires;
          const s = ctx.sim.soldier(e.soldierId);
          if (!look || !s) return;
          for (let i = flying.length - 1; i >= 0; i--) if (flying[i]!.shooter === s.id) flying.splice(i, 1);
          for (const w of stuck) if (w.shooter === s.id) w.until = 0;
          const well = magAnchor(s, e.weapon);
          if (!seenBy(ctx, s)(well)) return;
          ctx.lit.spawn({ x: well.x, y: well.y, z: well.z, vx: Math.cos(s.aim) * 0.4 + s.vx, vy: Math.sin(s.aim) * 0.4 + s.vy, vz: -0.2, life: 20, size: 0.017, color: look.cartridge, gravity: 9.8, kind: LIT_KIND.Brick, stretch: 1.25, walls: true, restitution: 0.2, friction: 0.7, angle: s.aim + rng.range(-0.4, 0.4), spin: rng.range(-6, 6), fadeIn: 1e-4, fadeOut: 2 });
        }),
        ev.on("leave", (e) => {
          for (let i = flying.length - 1; i >= 0; i--) if (flying[i]!.shooter === e.soldierId) flying.splice(i, 1);
          for (let i = stuck.length - 1; i >= 0; i--) if (stuck[i]!.shooter === e.soldierId || stuck[i]!.target === e.soldierId) stuck.splice(i, 1);
        }),
        ev.on("reset", () => {
          flying.length = 0;
          stuck.length = 0;
          lying.length = 0;
          snaps.length = 0;
        }),
      );
      registerDebug("taser", { stats: () => ({ ...stats }) });
    },
    update(ctx, frame) {
      now += frame.realDt;
      const time = ctx.sim.state.time;
      // Probes in flight: gone (struck: the `tase` took them), or spent and at rest — their wires lie on the floor.
      for (let i = flying.length - 1; i >= 0; i--) {
        const f = flying[i]!;
        const p = ctx.sim.world.get(f.id) as ProjectileEntity | undefined;
        if (!p) {
          flying.splice(i, 1);
          continue;
        }
        if (p.dudAt >= 0 && p.resting) {
          flying.splice(i, 1);
          drop(ctx, f.look, { x: f.from.x, y: f.from.y, z: 0 }, { x: p.x, y: p.y, z: 0 });
        }
      }
      // Probes in a body: the current stopped, the body gone, the gun put away or too far: the wires fall.
      for (let i = stuck.length - 1; i >= 0; i--) {
        const w = stuck[i]!;
        if (!bodyOf(ctx, frame, w.target)) {
          unstick(ctx, i);
          continue;
        }
        w.last.x = body.x;
        w.last.y = body.y;
        const flowing = time < w.until;
        const shooter = ctx.sim.soldier(w.shooter);
        const inHand = bays(shooter, w.item);
        if (inHand) {
          w.gun.x = at.x;
          w.gun.y = at.y;
          w.gun.z = at.z;
        }
        const far = Math.hypot(w.gun.x - body.x, w.gun.y - body.y) > 6 + SNAP;
        if (!flowing || !inHand || far) unstick(ctx, i);
      }
      for (let i = snaps.length - 1; i >= 0; i--) if (snaps[i]!.until <= now) snaps.splice(i, 1);
      while (lying.length > 0 && now - lying[0]!.born > lying[0]!.look.linger) lying.shift();
      // Tased yourself: the view shakes with the current.
      const me = ctx.sim.soldier(ctx.localId);
      if (me?.alive && isHeld(me) && frame.dt > 0) ctx.camera.kick(rng.range(-0.018, 0.018), rng.range(-0.018, 0.018));
    },
    draw(ctx, frame) {
      stats.flying = flying.length;
      stats.stuck = stuck.length;
      stats.lying = lying.length;
      stats.pieces = 0;
      // In flight: from the gun's bays to the darts' tails, nearly taut.
      for (const f of flying) {
        const p = ctx.sim.world.get(f.id) as ProjectileEntity | undefined;
        const s = ctx.sim.soldier(f.shooter);
        if (!p) continue;
        frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, pose);
        if (!bays(s, f.item)) {
          gunA.x = gunB.x = f.from.x;
          gunA.y = gunB.y = f.from.y;
          gunA.z = gunB.z = f.from.z;
        }
        // The darts' tails, where their wires are tied: across the flight by their gap, back from the centre.
        const k = scaleOf(p.def);
        const cx = -Math.sin(pose.angle) * PROBE_GAP * 0.5 * k;
        const cy = Math.cos(pose.angle) * PROBE_GAP * 0.5 * k;
        const back = 0.017 * k;
        const tx = pose.x - Math.cos(pose.angle) * back;
        const ty = pose.y - Math.sin(pose.angle) * back;
        endA.x = tx + cx;
        endA.y = ty + cy;
        endA.z = pose.z;
        endB.x = tx - cx;
        endB.y = ty - cy;
        endB.z = pose.z;
        const len = Math.hypot(pose.x - gunA.x, pose.y - gunA.y);
        const sag = p.dudAt >= 0 ? f.look.sag * Math.min(1, len / tetherOf(p.def)) : 0.01 * len;
        const seen = seenBy(ctx, s);
        stats.pieces += drawHanging(ctx.lit, f.look, gunA, endA, f.bow, sag, 1, seen);
        stats.pieces += drawHanging(ctx.lit, f.look, gunB, endB, -f.bow * 0.7, sag, 1, seen);
      }
      // In a body: from the gun to the probes, sagging; the current crackling between them.
      for (const w of stuck) {
        if (!bodyOf(ctx, frame, w.target)) continue;
        const s = ctx.sim.soldier(w.shooter);
        if (!bays(s, w.item)) continue;
        probesIn(w);
        const len = Math.hypot(body.x - gunA.x, body.y - gunA.y);
        const sag = w.look.sag * Math.min(1, len / 6);
        const seen = seenBy(ctx, s);
        stats.pieces += drawHanging(ctx.lit, w.look, gunA, endA, w.bow, sag, 1, seen);
        stats.pieces += drawHanging(ctx.lit, w.look, gunB, endB, -w.bow * 0.7, sag * 1.1, 1, seen);
        if (ctx.sim.state.time < w.until && seen(endA)) stats.pieces += current(ctx, w.look, frame.time, w.target);
      }
      for (const l of lying) {
        const age = now - l.born;
        const alpha = Math.min(1, Math.max(0, (l.look.linger - age) / 2));
        stats.pieces += drawLying(ctx.lit, l.look, l.pts, 0, alpha, () => true);
        stats.pieces += drawLying(ctx.lit, l.look, l.pts, LYING_POINTS * 3, alpha, () => true);
      }
      for (const c of snaps) {
        arcFrom.x = c.x;
        arcFrom.y = c.y;
        arcFrom.z = c.z;
        for (let i = 0; i < 2; i++) {
          arcTo.x = c.x + rng.range(-0.12, 0.12);
          arcTo.y = c.y + rng.range(-0.12, 0.12);
          arcTo.z = c.z + rng.range(-0.1, 0.1);
          stats.pieces += drawArc(ctx.glow, ctx.lit, arcFrom, arcTo, c.look.arc, 1, 0.8);
        }
      }
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      flying.length = 0;
      stuck.length = 0;
      lying.length = 0;
      snaps.length = 0;
    },
  };

  /** The current between the two probes (endA, endB) in a body: a crackling arc, a glow at each probe. */
  function current(ctx: ClientContext, look: WireLook, time: number, seed: number): number {
    const flick = 0.55 + 0.45 * Math.abs(Math.sin(time * Math.PI * 19 + seed));
    ctx.glow.emit({ x: endA.x, y: endA.y, z: endA.z, size: 0.07 * flick, color: look.arc, alpha: 0.9, kind: GLOW_KIND.Glow, seed: 0.2 });
    ctx.glow.emit({ x: endB.x, y: endB.y, z: endB.z, size: 0.07 * flick, color: look.arc, alpha: 0.9, kind: GLOW_KIND.Glow, seed: 0.6 });
    return 2 + drawArc(ctx.glow, ctx.lit, endA, endB, look.arc, flick, 0.7);
  }
}

/** Arc ends for a contact's snap (scratch). */
const arcFrom: P3 = { x: 0, y: 0, z: 0 };
const arcTo: P3 = { x: 0, y: 0, z: 0 };
