/**
 * The soldiers (soldier track, M2): one CPU rig per soldier (client/rig/),
 * fed the interpolated sim position, the aim and the sim's events, drawn by
 * the soldier shader with its sun and contact shadows; training dummies that
 * wobble, fall and stand back up; weapons lying on the floor; the bodies of
 * the fallen, which stay a while after their soldier respawns; and
 * flashlights (shadowed cone lights from the weapon's light).
 *
 * Fog of war: an enemy the local eye cannot see (ctx.visibility.canSee) is
 * not drawn — nor its shadow or its body — never the local player or a
 * teammate. A flashlight's light is kept (like explosion light, it spills).
 * Publishes each pose for the effects track's anchors (rig/anchors.ts) and
 * registers __echo.ext.soldier.
 */
import { damp } from "../../core/math";
import type { SimEventMap } from "../../sim/events";
import { activeWeapon } from "../../sim/soldiers";
import type { Soldier } from "../../sim/state";
import type { Team } from "../../sim/types";
import { registerDebug } from "../debug-ext";
import type { Pose } from "../interpolate";
import type { RigPose } from "../rig/body";
import { clearPoses, muzzleAnchor, publishPose } from "../rig/anchors";
import { DummyRig } from "../rig/dummy";
import { addFlashlight, bodyBuffers, drawDrop, drawDummy, drawSoldier, ORDER, type BodyBuffers, type SoldierLook } from "../rig/draw";
import { SoldierRig } from "../rig/rig";
import { DRAW_SCALE, toBody } from "../rig/space";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";

/** Bodies of the fallen kept after their soldier respawns, and for how long (s). */
const MAX_CORPSES = 10;
const CORPSE_TIME = 30;
const CORPSE_FADE = 2;
/** How fast a soldier fades in and out of the fog of war (1/s). */
const SEEN_RATE = 14;
/** Rim light: every soldier's, and the local player's (the shader grows both at night). */
const RIM = 0.2;
const RIM_LOCAL = 0.26;

interface Corpse {
  pose: RigPose;
  team: Team;
  seed: number;
  at: number;
  buf: BodyBuffers;
}

interface Body {
  rig: SoldierRig;
  buf: BodyBuffers;
  seen: number;
}

export interface SoldierStats {
  drawn: number;
  hidden: number;
  corpses: number;
  dummies: number;
  drops: number;
  flashlights: number;
}

export function soldierSystem(): ClientSystem {
  const bodies = new Map<number, Body>();
  const dummies = new Map<number, { rig: DummyRig; buf: Float32Array; seed: number }>();
  const corpses: Corpse[] = [];
  const stats: SoldierStats = { drawn: 0, hidden: 0, corpses: 0, dummies: 0, drops: 0, flashlights: 0 };
  const interp: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const look: SoldierLook = { team: 0, local: false, seed: 0, alpha: 1, rim: RIM, flashlight: false };
  const unsub: (() => void)[] = [];
  let now = 0;

  const bodyOf = (s: Soldier): Body => {
    let b = bodies.get(s.id);
    if (!b) {
      b = { rig: new SoldierRig(s.id, toBody(s.x), toBody(s.y), s.aim), buf: bodyBuffers(), seen: 1 };
      bodies.set(s.id, b);
    }
    return b;
  };
  const dummyOf = (id: number) => {
    let d = dummies.get(id);
    if (!d) {
      d = { rig: new DummyRig(), buf: new Float32Array(64), seed: ((id * 0.618034) % 1 + 1) % 1 };
      dummies.set(id, d);
    }
    return d;
  };

  function attach(ctx: ClientContext): void {
    const ev = ctx.sim.events;
    const soldier = (id: number) => ctx.sim.soldier(id);
    const on = <K extends keyof SimEventMap>(type: K, fn: (e: SimEventMap[K]) => void) => unsub.push(ev.on(type, fn));
    const t = () => ctx.sim.state.time;
    on("spawn", (e) => {
      const s = soldier(e.soldierId);
      if (!s) return;
      const b = bodyOf(s);
      if (b.rig.dead) keepCorpse(b, s.team);
      b.rig.onSpawn(toBody(e.x), toBody(e.y), e.angle);
    });
    on("shot", (e) => bodies.get(e.soldierId)?.rig.onShot(t(), e.weapon));
    on("reload", (e) => bodies.get(e.soldierId)?.rig.onReload(t(), e.weapon, e.stage));
    on("switch", (e) => bodies.get(e.soldierId)?.rig.onSwitch(t(), e.from, e.to, e.drawTime));
    on("melee", (e) => bodies.get(e.soldierId)?.rig.onMelee(t(), e.heavy));
    on("pin", (e) => bodies.get(e.soldierId)?.rig.onPin(t(), (soldier(e.soldierId)?.grenadeHold ?? 1) === 2));
    on("throw", (e) => bodies.get(e.soldierId)?.rig.onThrow(t(), e.lob, e.kind));
    on("hit", (e) => {
      if (e.targetKind === "dummy") dummyOf(e.targetId).rig.onHit(e.angle, e.damage + e.armourDamage);
      else bodies.get(e.targetId)?.rig.onHit(e.angle, e.damage + e.armourDamage);
    });
    on("death", (e) => {
      if (e.victimKind === "dummy") dummyOf(e.victimId).rig.onDeath(t(), e.angle);
      else bodies.get(e.victimId)?.rig.onDeath(t(), e.angle);
    });
    on("dummyReset", (e) => dummyOf(e.dummyId).rig.onReset(t()));
    on("leave", (e) => {
      bodies.delete(e.soldierId);
      publishPose(e.soldierId, null);
    });
    on("reset", () => {
      bodies.clear();
      dummies.clear();
      corpses.length = 0;
      clearPoses();
    });
    registerDebug("soldier", {
      stats: () => ({ ...stats }),
      /** The rig's pose (body space: multiply floor coordinates by DRAW_SCALE for the world). */
      pose: (id?: number) => bodies.get(id ?? ctx.localId)?.rig.pose ?? null,
      corpses: () => corpses.length,
    });
  }

  function keepCorpse(b: Body, team: Team): void {
    corpses.push({ pose: b.rig.pose, team, seed: b.rig.seed, at: now, buf: bodyBuffers() });
    if (corpses.length > MAX_CORPSES) corpses.shift();
  }

  /** Can the local player see soldier s (itself and teammates always)? */
  function visible(ctx: ClientContext, s: Soldier): boolean {
    const me = ctx.sim.soldier(ctx.localId);
    if (s.id === ctx.localId || (me && me.team === s.team)) return true;
    return ctx.visibility.canSee(s.x, s.y);
  }

  function update(ctx: ClientContext, frame: FrameInfo): void {
    now = frame.time;
    for (const s of ctx.sim.state.soldiers) {
      const b = bodyOf(s);
      frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, interp);
      const local = s.id === ctx.localId;
      // The local soldier faces the live cursor: no tick of latency on the aim.
      const aim = local ? Math.atan2(frame.aim.y - interp.y, frame.aim.x - interp.x) : interp.angle;
      const aimX = local ? frame.aim.x : interp.x + Math.cos(aim) * s.aimDist;
      const aimY = local ? frame.aim.y : interp.y + Math.sin(aim) * s.aimDist;
      // The rig works in body space (rig/space.ts: the draw scale about the world's origin).
      const pose = b.rig.update({
        x: toBody(interp.x),
        y: toBody(interp.y),
        aim,
        aimX: toBody(aimX),
        aimY: toBody(aimY),
        inHand: s.alive ? activeWeapon(s) : null,
        grenadeHold: s.grenadeHold,
        time: frame.time,
        dt: frame.dt,
      });
      publishPose(s.id, pose);
      b.seen = damp(b.seen, visible(ctx, s) ? 1 : 0, SEEN_RATE, frame.realDt);
    }
    for (const d of ctx.sim.state.dummies) dummyOf(d.id).rig.update(frame.time, frame.dt, d.resetTimer <= 0);
    while (corpses.length > 0 && now - corpses[0]!.at > CORPSE_TIME + CORPSE_FADE) corpses.shift();
  }

  function draw(ctx: ClientContext, frame: FrameInfo, out: Parameters<NonNullable<ClientSystem["draw"]>>[2]): void {
    const cam = ctx.camera.view();
    const state = ctx.sim.state;
    const me = ctx.sim.soldier(ctx.localId);
    stats.drawn = stats.hidden = stats.corpses = stats.dummies = stats.drops = stats.flashlights = 0;
    for (const c of corpses) {
      const fade = Math.min(1, Math.max(0, (CORPSE_TIME + CORPSE_FADE - (now - c.at)) / CORPSE_FADE));
      const friendly = !me || me.team === c.team;
      if (!friendly && !ctx.visibility.canSee(c.pose.x * DRAW_SCALE.xy, c.pose.y * DRAW_SCALE.xy)) continue;
      look.team = c.team;
      look.local = false;
      look.seed = c.seed;
      look.alpha = fade;
      look.rim = RIM * 0.5;
      look.flashlight = false;
      drawSoldier(out, cam, c.pose, look, c.buf, frame.time, ORDER.corpse);
      stats.corpses++;
    }
    for (const d of state.dummies) {
      const r = dummyOf(d.id);
      drawDummy(out, cam, r.rig, d.x, d.y, d.facing, r.seed, frame.time, r.buf);
      stats.dummies++;
    }
    for (const d of state.drops) {
      if (d.fromRack) continue;
      frame.interp.pose(d.id, d.x, d.y, d.z, d.rot, frame.alpha, interp);
      drawDrop(out, cam, d, interp);
      stats.drops++;
    }
    for (const s of state.soldiers) {
      const b = bodyOf(s);
      if (s.alive && s.flashlight) {
        addFlashlight(out, muzzleAnchor(s, activeWeapon(s), s.aim, b.rig.pose, b.buf.muzzle), b.buf.light);
        stats.flashlights++;
      }
      if (b.seen < 0.02) {
        stats.hidden++;
        continue;
      }
      const local = s.id === ctx.localId;
      look.team = s.team;
      look.local = local;
      look.seed = b.rig.seed;
      look.alpha = b.seen;
      look.rim = local ? RIM_LOCAL : RIM;
      look.flashlight = s.alive && s.flashlight;
      drawSoldier(out, cam, b.rig.pose, look, b.buf, frame.time, local ? ORDER.local : s.alive ? ORDER.soldier : ORDER.corpse);
      stats.drawn++;
    }
  }

  return {
    name: "soldiers",
    attach,
    update,
    draw,
    dispose() {
      for (const u of unsub) u();
      unsub.length = 0;
      clearPoses();
    },
  };
}
