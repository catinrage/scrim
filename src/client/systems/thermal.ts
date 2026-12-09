/**
 * The thermal view's heat (thermal goggles; a drone's thermal camera): every frame the view shows (`post.thermal`, set
 * by client/systems/kit-view.ts and drone-view.ts), what is hot in view as heat stamps into `DrawLists.heat`
 * (client/thermal-heat.ts says what and how hot; render/heat.ts draws them). It follows the sim's events all along —
 * blasts, flashbangs' pops, beams and streams, footsteps, shots, deaths — and every vehicle's engine warmth, so the
 * view comes up on a world already warm where it should be.
 *
 * What the local eye could not see is not sent: an enemy's body, barrel and footprints only where the fog of war shows
 * them (client/visibility.ts; smoke hides nothing from eyes that see heat), its vehicle's engine, exhaust and burning
 * hull only while its hull is drawn (renderers/fog.ts), its beam or stream only along the stretch of it in sight, and
 * from a drone's camera nothing under a roof or a crown (sim/drone/sky.ts: walls and roofs stop heat as they stop
 * light).
 */
import { AREA, areaExtent } from "../../sim/areas/area";
import { AREAS, ITEMS, STATUSES, VEHICLES } from "../../sim/content";
import { skyClear } from "../../sim/drone/sky";
import { wielded } from "../../sim/items/inventory";
import { eyeHeight } from "../../sim/stance";
import { NO_SMOKE } from "../../sim/thermal-sight";
import { VEHICLE_STATE } from "../../sim/vehicles/types";
import { VEHICLE } from "../../sim/vehicles/vehicle";
import { WRECK } from "../../sim/vehicles/wreck";
import { barrelOf } from "../barrels";
import type { Pose } from "../interpolate";
import { hullSeenByEye } from "../renderers/fog";
import { areaLookOf } from "../looks/area-looks";
import { actorLookOf } from "../looks/actor-looks";
import { lookOf } from "../looks";
import { VEHICLE_LOOKS } from "../looks/vehicle-looks";
import { FULL_FALL_ROOM } from "../rig/fall-room";
import { livePose, muzzleAnchor, type Anchor } from "../rig/anchors";
import { BONE_THIN } from "../rig/skins";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { blastHeat, corpseHeat, engineWarmth, HeatWriter, THERMAL, type RigThermalOpts } from "../thermal-heat";
import { stampBuildings, stampDrones, stampLamps, stampProjectiles } from "./thermal-world";
import { chillOf } from "./status-ice";
import { handsOn } from "../mounts";
import type { KnownSoldier } from "../../sim/known";

/** Something hot for a moment, where it was (a blast, a pop, a beam's or a stream's stretch, a footprint). */
interface Moment {
  x: number;
  y: number;
  z: number;
  x2: number;
  y2: number;
  z2: number;
  /** A blast's radius; a beam's or a stream's: 1 if it struck something. */
  size: number;
  /** Whose it is (a beam's or a stream's shooter, who left a footprint: a soldier's id; -1: nobody's in particular). */
  by: number;
  /**
   * An enemy's beam or stream: the pieces of it the local eye saw when it first showed (bit j: its j-th piece;
   * UNJUDGED until then). Judged once: it is gone in a moment, and the same line is sent again every tick.
   */
  seen: number;
  age: number;
}

/** A line not judged for the fog of war yet (`Moment.seen`), and the most pieces one is judged in (a mask's bits). */
const UNJUDGED = -1;
const MAX_PIECES = 30;

/** Where a soldier fell and when (sim time), and which way. */
interface Fallen {
  x: number;
  y: number;
  angle: number;
  at: number;
}

export function thermalSystem(): ClientSystem {
  const writer = new HeatWriter();
  const blasts: Moment[] = [];
  const pops: Moment[] = [];
  const beams: Moment[] = [];
  const steps: Moment[] = [];
  const flashes: Moment[] = [];
  const fallen = new Map<number, Fallen>();
  /** Each soldier's barrel heat from its shots (0..1), and each vehicle's engine warmth (0..1). */
  const shots = new Map<number, number>();
  const engines = new Map<number, number>();
  const offs: (() => void)[] = [];
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const at: Anchor = { x: 0, y: 0, z: 0, dirX: 1, dirY: 0, dirZ: 0 };
  const rigOpts: RigThermalOpts = { armored: false, thin: 1, weapon: true };

  const moment = (list: Moment[], x: number, y: number, z: number, x2: number, y2: number, z2: number, size: number, by = -1, max = 256): void => {
    if (list.length >= max) list.shift();
    list.push({ x, y, z, x2, y2, z2, size, by, seen: UNJUDGED, age: 0 });
  };
  const age = (list: Moment[], dt: number, life: number): void => {
    let n = 0;
    for (const m of list) {
      m.age += dt;
      if (m.age < life) list[n++] = m;
    }
    list.length = n;
  };

  /** What a restart, or a new round, takes (client/round-clean.ts): the heat left behind: blasts, shots, beams, steps, the fallen, the engines. */
  const clear = (): void => {
    for (const list of [blasts, pops, beams, steps, flashes]) list.length = 0;
    fallen.clear();
    shots.clear();
    engines.clear();
  };
  return {
    name: "thermal",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("explode", (e) => moment(blasts, e.x, e.y, e.z, e.x, e.y, e.z, e.radius)),
        ev.on("flash", (e) => moment(pops, e.x, e.y, e.z, e.x, e.y, e.z, 0)),
        ev.on("beam", (e) => moment(beams, e.x0, e.y0, e.z0, e.x1, e.y1, e.z1, e.end === "range" || e.end === "portal" ? 0 : 1, e.soldierId)),
        ev.on("stream", (e) => moment(beams, e.x, e.y, e.z, e.ex, e.ey, e.ez, 1, e.soldierId)),
        ev.on("step", (e) => {
          const s = ctx.sim.soldier(e.soldierId);
          const speed = s ? Math.hypot(s.vx, s.vy) : 0;
          const heading = s && speed > 0.2 ? Math.atan2(s.vy, s.vx) : (s?.aim ?? 0);
          // Left foot to the left of the heading (y down: left is (sin, −cos)), as the effects' prints.
          const side = (e.foot === 0 ? 1 : -1) * THERMAL.step.side;
          moment(steps, e.x + Math.sin(heading) * side, e.y - Math.cos(heading) * side, 0, 0, 0, 0, 0, e.soldierId, THERMAL.step.max);
        }),
        ev.on("shot", (e) => {
          // (Its own gun's barrel: a sentry's rounds, which name their owner, warm nothing in its hands.)
          const onHands = handsOn(ctx.sim, e.soldierId, e.mountId);
          if (onHands) shots.set(e.soldierId, Math.min(1, (shots.get(e.soldierId) ?? 0) + THERMAL.barrel.perShot));
          const s = ctx.sim.soldier(e.soldierId);
          const suppressed = lookOf(e.weapon, e.mode)?.fire === "suppressed";
          // Anchor the thermal muzzle burst to the visual rig muzzle (matching effects-guns.ts), not the unscaled sim centerline.
          let mx = e.x;
          let my = e.y;
          let mz = e.z;
          let dx = Math.cos(e.angle);
          let dy = Math.sin(e.angle);
          if (onHands && s && Math.hypot(e.x - s.x, e.y - s.y) >= 0.5) {
            muzzleAnchor(s, e.weapon, e.angle, undefined, at);
            mx = at.x;
            my = at.y;
            mz = at.z;
            dx = at.dirX;
            dy = at.dirY;
          }
          const len = suppressed ? THERMAL.muzzle.plume * 0.45 : THERMAL.muzzle.plume;
          moment(flashes, mx, my, mz, mx + dx * len, my + dy * len, mz, suppressed ? 0 : 1, e.soldierId, THERMAL.muzzle.max);
        }),
        ev.on("death", (e) => {
          if (e.victimKind === "soldier") fallen.set(e.victimId, { x: e.x, y: e.y, angle: e.angle, at: ctx.sim.state.time });
        }),
        ev.on("spawn", (e) => {
          fallen.delete(e.soldierId);
          shots.delete(e.soldierId);
        }),
        ev.on("entityEnd", (e) => engines.delete(e.entityId)),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      const dt = frame.dt;
      if (dt <= 0) return;
      age(blasts, dt, THERMAL.blast.life);
      age(pops, dt, THERMAL.pop.time);
      age(beams, dt, THERMAL.beam.fade);
      age(steps, dt, THERMAL.step.life);
      age(flashes, dt, THERMAL.muzzle.life);
      for (const [id, h] of shots) {
        const left = h - THERMAL.barrel.cool * dt;
        if (left > 0) shots.set(id, left);
        else shots.delete(id);
      }
      for (const v of ctx.sim.world.all(VEHICLE)) {
        const w = engineWarmth(engines.get(v.id) ?? 0, v.seats.some((id) => id >= 0), dt);
        if (w > 0) engines.set(v.id, w);
        else engines.delete(v.id);
      }
    },
    draw(ctx, frame, out) {
      if ((out.post.thermal ?? 0) <= 0.001) return;
      writer.begin(out.heat);
      const eye = ctx.camera.eye;
      const map = ctx.sim.map;
      // From a drone's camera, nothing under a roof or a crown shows (as nothing does to it by day).
      const open = (x: number, y: number, z: number): boolean => !eye || z >= eye.z || skyClear(map, NO_SMOKE, eye.x, eye.y, eye.z, x, y, z);
      const vis = ctx.visibility;
      const st = ctx.sim.state;
      // (The player's own body always; a friend's, as an enemy's, where the eye sees it: the fog shows no ally out of sight.)
      const ours = (s: KnownSoldier): boolean => s.id === ctx.localId;
      for (const s of st.soldiers) {
        if (!s.alive) {
          corpse(s);
          continue;
        }
        frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, pose);
        const eyeZ = eyeHeight(s);
        if (!(ours(s) || vis.canSeeSoldier(pose.x, pose.y, eyeZ, s.id)) || !open(pose.x, pose.y, eyeZ - THERMAL.body.below)) continue;
        let burn = 0;
        for (const inst of s.status) burn = Math.max(burn, (STATUSES.find(inst.id)?.heat ?? 0) * Math.min(1, inst.amount));
        // Burning, it blazes; iced over (frozen, chilled: client/systems/status-ice.ts), it reads cold.
        const extra = burn > 0 ? THERMAL.burning.body : chillOf(s);
        const rig = livePose(s.id);
        if (rig) {
          rigOpts.armored = (s.armour ?? 0) > 20;
          rigOpts.thin = actorLookOf(s.actor)?.skin.bones ? BONE_THIN : 1;
          rigOpts.weapon = true;
          writer.rigBody(rig, 1, extra, rigOpts);
        } else {
          writer.body(pose.x, pose.y, pose.angle, eyeZ, extra);
        }
        if (burn > 0) writer.disc(pose.x, pose.y, 0.2, burn, THERMAL.burning.ground, false);
        barrel(s);
      }
      // Footprints: an enemy's only where the local eye sees the floor.
      for (const m of steps) {
        const who = ctx.sim.soldier(m.by);
        if (who && !ours(who) && !vis.canSee(m.x, m.y, 0)) continue;
        if (open(m.x, m.y, 0)) writer.disc(m.x, m.y, 0, THERMAL.step.r, THERMAL.step.heat * (1 - m.age / THERMAL.step.life), false);
      }
      areas();
      vehicles();
      const worldEnv = { ctx, frame, writer, pose, open, oursId: (id: number) => id === ctx.localId };
      stampProjectiles(worldEnv);
      stampBuildings(worldEnv);
      stampDrones(worldEnv);
      stampLamps(worldEnv);
      const M = THERMAL.muzzle;
      for (const m of flashes) {
        if (!(m.by === ctx.localId || vis.canSee(m.x, m.y, m.z)) || !open(m.x, m.y, m.z)) continue;
        const k = 1 - m.age / M.life;
        const loud = m.size > 0.5;
        const r = loud ? M.r : M.suppressedR;
        const r2 = loud ? M.r2 : M.suppressedR2;
        const heat = (loud ? M.heat : M.suppressedHeat) * k;
        writer.capsule(m.x, m.y, m.x2, m.y2, m.z, r, heat, false, m.z2, r2);
      }
      for (const m of blasts) {
        if (!open(m.x, m.y, 0)) continue;
        const h = blastHeat(m.age, m.size);
        if (h.flash > 0) writer.disc(m.x, m.y, Math.min(m.z, 1.5), h.flashR, h.flash, false);
        if (h.spot > 0) writer.disc(m.x, m.y, 0, h.spotR, h.spot, false);
      }
      for (const m of pops) if (open(m.x, m.y, m.z)) writer.disc(m.x, m.y, m.z, THERMAL.pop.r, THERMAL.pop.heat * (1 - m.age / THERMAL.pop.time), false);
      const B = THERMAL.beam;
      for (const m of beams) {
        const k = 1 - m.age / B.fade;
        // A friend's shows whole; anyone else's only where the local eye sees it — its line, and where it strikes.
        const who = ctx.sim.soldier(m.by);
        const whole = !vis.enabled || (who !== undefined && ours(who));
        if (whole) writer.capsule(m.x, m.y, m.x2, m.y2, (m.z + m.z2) / 2, B.r, B.heat * k, false);
        else line(m, B.heat * k);
        if (m.size > 0 && open(m.x2, m.y2, m.z2) && (whole || vis.canSee(m.x2, m.y2, m.z2))) writer.disc(m.x2, m.y2, m.z2, B.strikeR, B.strike * k, false);
      }

      /**
       * An enemy's beam or stream, `heat` hot: the stretches of it the local eye sees — judged in pieces of at most
       * THERMAL.beam.piece m, each at its middle (as the beam itself is drawn: systems/beams.ts), each run of pieces in
       * sight one capsule.
       */
      function line(m: Moment, heat: number): void {
        const dx = m.x2 - m.x;
        const dy = m.y2 - m.y;
        const dz = m.z2 - m.z;
        const n = Math.min(MAX_PIECES, Math.max(1, Math.ceil(Math.hypot(dx, dy) / B.piece)));
        if (m.seen === UNJUDGED) {
          m.seen = 0;
          for (let j = 0; j < n; j++) {
            const t = (j + 0.5) / n;
            if (vis.canSee(m.x + dx * t, m.y + dy * t, m.z + dz * t)) m.seen |= 1 << j;
          }
        }
        let from = -1;
        for (let j = 0; j <= n; j++) {
          if (j < n && (m.seen & (1 << j)) !== 0) {
            if (from < 0) from = j;
            continue;
          }
          if (from < 0) continue;
          const t0 = from / n;
          const t1 = j / n;
          writer.capsule(m.x + dx * t0, m.y + dy * t0, j === n ? m.x2 : m.x + dx * t1, j === n ? m.y2 : m.y + dy * t1, m.z + dz * (t0 + t1) * 0.5, B.r, heat, false);
          from = -1;
        }
      }

      /** A fallen soldier's body, cooling along its articulated fall — where the local eye sees it. */
      function corpse(s: KnownSoldier): void {
        const f = fallen.get(s.id);
        const heat = f ? corpseHeat(st.time - f.at) : 0;
        if (!f || heat <= 0) return;
        const dx = Math.cos(f.angle);
        const dy = Math.sin(f.angle);
        const mx = f.x + dx * FULL_FALL_ROOM * 0.5;
        const my = f.y + dy * FULL_FALL_ROOM * 0.5;
        if (!(ours(s) || vis.canSeeSoldier(mx, my)) || !open(mx, my, THERMAL.corpse.z)) return;
        const rig = livePose(s.id);
        if (rig && rig.fallen > 0.05) {
          rigOpts.armored = (s.armour ?? 0) > 20;
          rigOpts.thin = actorLookOf(s.actor)?.skin.bones ? BONE_THIN : 1;
          rigOpts.weapon = false;
          writer.rigBody(rig, heat / THERMAL.body.heat, 0, rigOpts);
        } else {
          writer.capsule(f.x + dx * 0.1, f.y + dy * 0.1, f.x + dx * (FULL_FALL_ROOM - 0.05), f.y + dy * (FULL_FALL_ROOM - 0.05), THERMAL.corpse.z, THERMAL.corpse.r, heat, true);
        }
      }

      /** The barrel of the gun in `s`'s hands, hot from its shots (or the sim's heat, or a machine gun's shown heat). */
      function barrel(s: KnownSoldier): void {
        const it = wielded(s);
        if (!it) return;
        const sim = ITEMS.find(it.def)?.heat ? it.heat : 0;
        const h = Math.max(shots.get(s.id) ?? 0, sim, barrelOf(s.id)?.heat ?? 0);
        const R = THERMAL.barrel;
        if (h < R.least) return;
        muzzleAnchor(s, undefined, pose.angle, undefined, at);
        // Lifted slightly (+0.04 m) above the cold weapon capsule so a fired barrel glows cleanly over it.
        const z = at.z + 0.04;
        writer.capsule(at.x - at.dirX * R.length, at.y - at.dirY * R.length, at.x, at.y, z, R.r, R.heat * h, true, z, R.r * 0.85);
      }

      /** Hot areas round themselves (a fire, a pool, a flare), gas a faint cool haze, smoke a thin warm one, frost very cold. */
      function areas(): void {
        for (const a of ctx.sim.world.all(AREA)) {
          const def = AREAS.find(a.def);
          if (!def || a.strength <= 0 || !open(a.x, a.y, 0)) continue;
          const k = Math.min(1, a.strength);
          const ext = areaExtent(a);
          const style = areaLookOf(a.def).style;
          if ((def.heat ?? 0) > 0) writer.disc(a.x, a.y, THERMAL.area.z, ext.radius * def.heat! * k, THERMAL.area.heat * k, false);
          else if (style === "gas") writer.disc(a.x, a.y, THERMAL.gas.z, ext.radius, THERMAL.gas.heat * k, false);
          else if (style === "frost") writer.disc(a.x, a.y, THERMAL.frost.z, ext.radius, THERMAL.frost.heat * k * ext.density, false);
          else if (style === "cloud") writer.disc(a.x, a.y, THERMAL.smoke.z, ext.radius, THERMAL.smoke.heat * ext.density, false);
        }
      }

      /** Engines warm while they run, their exhaust; burning hulls and wrecks, smouldering ones warm. */
      function vehicles(): void {
        const E = THERMAL.engine;
        const H = THERMAL.hull;
        for (const v of ctx.sim.world.all(VEHICLE)) {
          const def = VEHICLES.find(v.def);
          if (!def) continue;
          frame.interp.pose(v.id, v.x, v.y, 0, v.angle, frame.alpha, pose);
          // An enemy's hull the local eye does not see is not drawn, and sends no heat (the renderer's own rule).
          if (!hullSeenByEye(ctx, v.owner, v.team, pose.x, pose.y, pose.angle, def.hull)) continue;
          if (!open(pose.x, pose.y, def.hull.height)) continue;
          const c = Math.cos(pose.angle);
          const sn = Math.sin(pose.angle);
          const w = engines.get(v.id) ?? 0;
          if (w > 0.02) {
            const nose = def.hull.length * E.nose;
            writer.disc(pose.x + c * nose, pose.y + sn * nose, def.hull.height * 0.85, def.hull.width * 0.42, E.heat * w, true);
            const ex = VEHICLE_LOOKS.find(v.def)?.exhaust.at;
            if (ex) writer.disc(pose.x + c * ex.x - sn * ex.y, pose.y + sn * ex.x + c * ex.y, ex.z, E.exhaustR, E.exhaust * w, false);
          }
          if (v.state === VEHICLE_STATE.Burning) hull(pose.x, pose.y, pose.angle, def.hull, H.heat, true);
        }
        for (const w of ctx.sim.world.all(WRECK)) {
          const def = VEHICLES.find(w.def);
          if (!def || !open(w.x, w.y, def.hull.height)) continue;
          const burning = w.age <= def.wreck.burn;
          const heat = burning ? H.heat : H.smoulder * Math.max(0, 1 - (w.age - def.wreck.burn) / def.wreck.smoulder);
          if (heat > 0.02) hull(w.x, w.y, w.angle, def.hull, heat, burning);
        }
      }

      /** A hull `heat` hot along its length (`ground`: the ground round it burning too). */
      function hull(x: number, y: number, angle: number, h: { length: number; width: number; height: number }, heat: number, ground: boolean): void {
        const dx = Math.cos(angle) * h.length * 0.3;
        const dy = Math.sin(angle) * h.length * 0.3;
        writer.capsule(x - dx, y - dy, x + dx, y + dy, h.height * 0.8, h.width * 0.5, heat, true);
        if (ground) writer.disc(x, y, 0.2, Math.hypot(h.length, h.width) * 0.55, THERMAL.hull.ground, false);
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}
