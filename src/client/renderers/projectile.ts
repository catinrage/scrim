/**
 * The `projectile` kind's renderer (P7c): everything in flight. What has a
 * model — today's thrown grenades — is drawn with the model its item's look
 * names (ItemLook.model), larger than life by the look's `grenade.scale`,
 * tumbling end over end in the air, settling onto its side as it lands,
 * rolling about its axis and lying still at rest (renderers/thrown.ts), with
 * its footprint cast along the sun; what has none (P4's test rockets and
 * shells, until the launchers bring their looks) is a plain shell along its
 * flight (renderers/shell.ts); what flies with a look of its own (PROJECTILE_LOOKS: a
 * rocket, a 40 mm round) is its model along its flight (renderers/flying.ts),
 * and its dud tumbles as a thrown thing. The effects keep what they add round them: the
 * held grenade's arc, the trails behind them in flight, a rocket's flame,
 * light and smoke, the glint on a fast round, the sparks and dust where they
 * bounce (systems/effects-grenades.ts, systems/projectiles.ts).
 *
 * High in its flight (a mortar's shell at the top of its arc, a 40 mm round
 * lobbed far) it is drawn under the lens at a capped height, softer the higher
 * it truly is (client/altitude.ts), so it never drops out of the picture; what
 * falls out of the sky as a picture of its own (a meteor: its look's `fall`)
 * lower still, and sharp.
 *
 * What it leaves behind: a smoke grenade's canister lies under its cloud
 * while the cloud lives (drawAfter), turned as it came to rest — its pose is
 * kept one frame past its `entityEnd` so the `smoke` event that follows can
 * take it. Until an `area` renderer draws the clouds (area entities since
 * P5.1: client/renderers/index.ts), their puffs are the effects'
 * (effects-blasts.ts drawSmokes) and their canisters are drawn here.
 *
 * A noise maker (its look's `husk`) lies where it went off — its `noise`
 * event — for a few seconds: shaking as its clacker runs down, then still.
 */
import { PROJECTILES } from "../../sim/content";
import { kindOf } from "../../sim/world/kinds";
import type { ProjectileEntity } from "../../sim/projectiles/projectile";
import { altitudeBlur, fallHeight, shownHeight } from "../altitude";
import type { Pose } from "../interpolate";
import { CLOUD_CANISTER, lookOf, projectileLookOf } from "../looks";
import { cloudLookOf } from "../looks/area-looks";
import { itemModelRow } from "../looks/model-items";
import { NO_ANIM2, drawModel, placeOf } from "../looks/model-draw";
import { LIT_KIND, type FrameParticle } from "../particles";
import type { ClientContext } from "../system";
import { seenByEye } from "./fog";
import { fromTurn, quat, toTurn, type Turn } from "./orient";
import { drawFlying, flyingRow, flyingTail } from "./flying";
import { drawShell, shellSize } from "./shell";
import { THROWN_ORDER, drawThrown, ThrownPose, type ThrownState } from "./thrown";
import type { EntityRenderer } from "./types";
import type { Known, KnownEntity } from "../../sim/known";

/** How much larger than life a thrown item is drawn (its look's), or life size. */
const scaleOf = (item: string): number => lookOf(item)?.grenade?.scale ?? 1;

const state: ThrownState = { vx: 0, vy: 0, vz: 0, angle: 0, lying: false };
const turn: Turn = { yaw: 0, pitch: 0, roll: 0 };
const still = quat();
const wallPlace = placeOf();
const WALL_ANIM: [number, number, number, number] = [0, 0, 0, 0];
wallPlace.anim = WALL_ANIM;
wallPlace.anim2 = NO_ANIM2;
/** Where a projectile is drawn this frame: its pose, at the height it is shown at (client/altitude.ts). */
const shown: Pose = { x: 0, y: 0, z: 0, angle: 0 };
/** A body high in its flight, out of focus: a soft haze round it, this many times its length across at full blur. */
const HAZE = { across: 2.6, alpha: 0.5, color: [0.1, 0.1, 0.08] as const } as const;
/** A spent noise maker rattling where it lies: how fast it turns, rocks and hops (rad/s), and how far (rad, rad, m). */
const HUSK = { turn: 47, rock: 61, hop: 39, yaw: 0.22, roll: 0.5, lift: 0.025 } as const;
const haze: FrameParticle = { x: 0, y: 0, z: 0, size: 1, color: [...HAZE.color], alpha: 0, kind: LIT_KIND.Puff };

/** A soft haze round a body `length` m long drawn out of focus by `blur` (0..1) at `at`: it grows and thickens with it. */
function blurred(ctx: ClientContext, at: Pose, length: number, blur: number): void {
  haze.x = at.x;
  haze.y = at.y;
  haze.z = at.z;
  haze.size = Math.max(0.2, length) * (1 + (HAZE.across - 1) * blur);
  haze.alpha = HAZE.alpha * blur;
  ctx.lit.emit(haze);
}

export function projectileRenderer(): EntityRenderer<Known<ProjectileEntity>> {
  const poses = new Map<number, ThrownPose>();
  /** Poses of projectiles that left the world this frame (what went off may leave something turned as it was). */
  const ended = new Map<number, ThrownPose>();
  /** Each smoke cloud's canister, by smoke id: what was thrown, and how it lay (its yaw and roll). */
  const canisters = new Map<number, { item: string; yaw: number; roll: number }>();
  /** Each venting canister under a cloud that hides nothing (gas), by area id: the same. */
  const vented = new Map<number, { item: string; yaw: number; roll: number }>();
  /** What lies spent where it went off (a noise maker), by the projectile's id: where, how it lay, and since when (sim time). */
  const husks = new Map<number, { item: string; x: number; y: number; yaw: number; roll: number; since: number }>();
  const offs: (() => void)[] = [];

  const poseOf = (id: number): ThrownPose => {
    let p = poses.get(id);
    if (!p) {
      p = new ThrownPose();
      poses.set(id, p);
    }
    return p;
  };

  return {
    kind: "projectile",
    devourable: () => true,
    attach(ctx: ClientContext) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("smoke", (e) => {
          const p = ended.get(e.grenadeId) ?? poses.get(e.grenadeId);
          if (p) toTurn(p.q, turn);
          canisters.set(e.smokeId, { item: e.item ?? CLOUD_CANISTER, yaw: p ? turn.yaw : 0, roll: p ? turn.roll : 0 });
        }),
        ev.on("smokeEnd", (e) => canisters.delete(e.smokeId)),
        // A canister venting a cloud that hides nothing (a gas grenade: its look's `vent`) lies under it the same way.
        ev.on("area", (e) => {
          if (!lookOf(e.item)?.grenade?.vent || canisters.has(e.areaId)) return;
          const p = ended.get(e.sourceId) ?? poses.get(e.sourceId);
          if (p) toTurn(p.q, turn);
          vented.set(e.areaId, { item: e.item, yaw: p ? turn.yaw : 0, roll: p ? turn.roll : 0 });
        }),
        ev.on("areaEnd", (e) => vented.delete(e.areaId)),
        // What made a noise and lies there spent (a noise maker: its look's `husk`), turned as it came to rest.
        ev.on("noise", (e) => {
          if (e.sourceId < 0 || !lookOf(e.source)?.grenade?.husk) return;
          const p = ended.get(e.sourceId) ?? poses.get(e.sourceId);
          if (p) toTurn(p.q, turn);
          husks.set(e.sourceId, { item: e.source, x: e.x, y: e.y, yaw: p ? turn.yaw : 0, roll: p ? turn.roll : 0, since: ctx.sim.state.time });
        }),
      );
    },
    update() {
      ended.clear();
    },
    // An enemy's grenade is judged at its centre: z is its lowest point, its kind's extent its radius.
    visible: (ctx, e, pose) => seenByEye(ctx, e.owner, e.team, pose.x, pose.y, pose.z + kindOf(e).extent(e)),
    draw(ctx, frame, e, pose, out, cam) {
      // An energy bolt (the portal gun's) is its fire style's to draw (client/systems/portals.ts).
      if (lookOf(e.item)?.fire === "energy") return;
      // High in its flight (a mortar's shell at the top of its arc): under the lens, softer the higher it truly is.
      // What flies with a look of its own (a rocket, a 40 mm round): along its flight; a dud of it tumbles as thrown.
      const flies = projectileLookOf(e.def);
      // What falls out of the sky as a picture of its own (a meteor: its look's `fall`) is shown lower, and sharp.
      const falls = flies?.fall !== undefined;
      shown.x = pose.x;
      shown.y = pose.y;
      shown.z = falls ? fallHeight(pose.z, cam.height) : shownHeight(pose.z, cam.height);
      shown.angle = pose.angle;
      const blur = falls ? 0 : altitudeBlur(pose.z, cam.height);
      const ground = ctx.sim.map.groundAt(pose.x, pose.y);
      if (blur > 0) blurred(ctx, shown, flies ? 2 * flyingTail(flies) : 2 * shellSize(PROJECTILES.get(e.def)).half, blur);
      if (flies && e.dudAt < 0) {
        drawFlying(out, cam, e, flies, shown, ground);
        return;
      }
      const row = flies ? flyingRow(flies, e.age) : itemModelRow(e.item);
      if (row === 0) {
        drawShell(out, e, PROJECTILES.get(e.def), shown, ground);
        return;
      }
      if (e.resting && e.wallMount) {
        // Mounted flat on a vertical wall/car/prop/body: model's +Z front (straps, receiver, LED) points out along `pose.angle`.
        const def = PROJECTILES.get(e.def);
        const nx = Math.cos(pose.angle);
        const ny = Math.sin(pose.angle);
        wallPlace.x = shown.x - nx * def.radius;
        wallPlace.y = shown.y - ny * def.radius;
        wallPlace.z = shown.z;
        wallPlace.yaw = pose.angle + Math.PI / 2;
        wallPlace.pitch = 0;
        wallPlace.roll = Math.PI / 2;
        wallPlace.scale = flies ? flies.scale : scaleOf(e.item);
        WALL_ANIM[1] = def.trigger === "command" && (frame.time + (e.id % 5) * 0.21) % 1.1 < 0.14 ? 1 : 0;
        wallPlace.baseX = shown.x;
        wallPlace.baseY = shown.y;
        wallPlace.floor = shown.z;
        wallPlace.shadow = 0;
        drawModel(out, cam, row, wallPlace, THROWN_ORDER.body);
        return;
      }
      state.vx = e.vx;
      state.vy = e.vy;
      state.vz = e.vz;
      state.angle = pose.angle;
      // The sim rolls it (vz exactly 0) until it rests.
      state.lying = e.resting || e.vz === 0;
      const q = poseOf(e.id).update(frame.time, state);
      drawThrown(out, cam, row, q, flies ? flies.scale : scaleOf(e.item), shown.x, shown.y, shown.z, ground);
    },
    drawAfter(ctx, _frame, out, cam) {
      const map = ctx.sim.map;
      for (const c of ctx.sim.world.sightBlockers()) {
        // (None lies under a rocket's smoke: its area's look says so — client/looks/area-looks.ts `cloud`.)
        if (!cloudLookOf(c).canister) continue;
        // The canister stays where it came to rest; the cloud drifts downwind of it (sim/blast.ts, on the one wind).
        const can = canisters.get(c.id);
        const item = can?.item ?? CLOUD_CANISTER;
        const row = itemModelRow(item);
        if (row === 0) continue;
        const x = c.originX ?? c.x;
        const y = c.originY ?? c.y;
        const ground = map.groundAt(x, y);
        fromTurn(can?.yaw ?? 0, 0, can?.roll ?? 0, still);
        drawThrown(out, cam, row, still, scaleOf(item), x, y, ground, ground);
      }
      for (const [id, can] of vented) {
        const a = ctx.sim.world.get(id) as (KnownEntity & { originX: number; originY: number }) | undefined;
        const row = itemModelRow(can.item);
        if (!a || row === 0) continue;
        const ground = map.groundAt(a.originX, a.originY);
        fromTurn(can.yaw, 0, can.roll, still);
        drawThrown(out, cam, row, still, scaleOf(can.item), a.originX, a.originY, ground, ground);
      }
      // The spent: a noise maker where it went off, shaking as it runs down, then lying still until it is gone.
      const now = ctx.sim.state.time;
      for (const [id, h] of husks) {
        const husk = lookOf(h.item)?.grenade?.husk;
        const age = now - h.since;
        const row = itemModelRow(h.item);
        if (!husk || row === 0 || age < 0 || age >= husk.time) {
          husks.delete(id);
          continue;
        }
        const k = Math.max(0, 1 - age / husk.shake);
        const ground = map.groundAt(h.x, h.y);
        fromTurn(h.yaw + Math.sin(age * HUSK.turn) * HUSK.yaw * k, 0, h.roll + Math.sin(age * HUSK.rock) * HUSK.roll * k, still);
        drawThrown(out, cam, row, still, scaleOf(h.item), h.x, h.y, ground + Math.abs(Math.sin(age * HUSK.hop)) * HUSK.lift * k, ground);
      }
    },
    forget(id, gone) {
      const p = poses.get(id);
      if (p && gone) ended.set(id, p);
      poses.delete(id);
    },
    reset() {
      poses.clear();
      ended.clear();
      canisters.clear();
      vented.clear();
      husks.clear();
    },
    held: () => poses.size + canisters.size + vented.size + husks.size,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}
