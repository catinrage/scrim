/**
 * The `flag` kind's renderer (Capture the Flag; P7c's recipe): a team's flag as its look says (FLAG_LOOKS, by its
 * definition) — its stand always at its base, its band in its team's colour, so the base reads whose it is where the
 * flag is not; its pole and its cloth (client/ctf/flag-cloth.ts: a sheet that billows, its folds catching the light),
 * the cloth dyed its team's colour, by its state. Nothing is drawn round it: no ring, no wave (its marker on the HUD
 * and the radar says where it is: client/ctf/flag-marks.ts).
 *
 *  - **Home**: upright in its stand's collar, its cloth flying off the pole's top with the wind (the weather's, swung
 *    by its gusts), swaying a little and rippling where there is none.
 *  - **Carried**: a short staff slung across the carrier's back — its foot at his left hip, rising past his right
 *    shoulder —, its smaller cloth flying behind him with the air going past: streaming and quick as he runs, hanging
 *    behind and slow as he stands, leaning in over his back so it is never wider than he is. Drawn just after the body,
 *    as he is: where the local eye makes him out (client/seen.ts). An unseen carrier's flag is its marker alone.
 *  - **Dropped**: lying where it fell, its pole along the ground, its cloth spread flat beside it, creased.
 */
import { FLAG } from "../../sim/ctf/flag";
import { FLAG_STATE, type FlagEntity } from "../../sim/ctf/types";
import type { Known, KnownSoldier } from "../../sim/known";
import { teamDef } from "../../sim/teams/teams";
import { windAt, type WindNow } from "../../sim/weather";
import type { CameraView } from "../../render/frame";
import { cloth, drawCloth, type Cloth } from "../ctf/flag-cloth";
import { FLAG_LOOKS, type FlagLook } from "../looks/ctf/looks";
import { COLLAR, POLE, STAFF } from "../looks/ctf/models";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import type { DrawLists } from "../frame-builder";
import { livePose } from "../rig/anchors";
import type { RigPose } from "../rig/body";
import { ORDER } from "../rig/draw";
import { DRAW_SCALE } from "../rig/space";
import { seenByLocal } from "../seen";
import type { ClientContext, FrameInfo } from "../system";
import type { EntityRenderer } from "./types";

/** Drawn just after its carrier; on the floor with what lies there. */
const AFTER = 0.04;
/**
 * The staff on a back (world m, from the chest): its top behind his right shoulder blade and over his head — as far to
 * his right as the cloth reaches to his left, so the cloth flies behind him centred on his back —, its foot toward his
 * left hip (back, to the side, down).
 */
const SLUNG = { top: { back: 0.2, up: 0.78 }, foot: { back: 0.17, side: 0.14, down: 0.36 } } as const;
/** How far a carried cloth may swing off straight behind him (rad): a side wind pushes it a little, never out past his sides. */
const SWING = 0.2;
/** A still carrier's cloth hangs behind him: the air it feels from his back (m/s), under the wind and his run. */
const BEHIND = 0.6;
/** A flag at home with no wind sways off the way its base faces: the air it feels that way (m/s). */
const IDLE_AIR = 0.8;

interface Spot {
  x: number;
  y: number;
  z: number;
}

const place = placeOf();
const foot: Spot = { x: 0, y: 0, z: 0 };
const dir: Spot = { x: 0, y: 0, z: 0 };
const sheet: Cloth = cloth();
const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };

/** Team `team`'s id ("" for none). */
const teamId = (ctx: ClientContext, team: number): string => (ctx.sim.state.teams[team] ? teamDef(ctx.sim.state, team).id : "");

/** Set the shared place for a part at (x, y, z), turned (yaw, pitch), at `scale`, judged by the fog over (bx, by) on `floor`. */
function at(x: number, y: number, z: number, yaw: number, pitch: number, scale: number, bx: number, by: number, floor: number, shadow: number): void {
  place.x = x;
  place.y = y;
  place.z = z;
  place.yaw = yaw;
  place.pitch = pitch;
  place.roll = 0;
  place.scale = scale;
  place.baseX = bx;
  place.baseY = by;
  place.floor = floor;
  place.shadow = shadow;
}

/**
 * Set the sheet's motion for air going past it at `speed` m/s, flying `heading`, its waves at `phase`: leaning nearer
 * flat and its waves lower (they run quicker: `rate`) the faster the air goes; `sign` the side it leans to.
 */
function inAir(look: FlagLook, heading: number, speed: number, phase: number, sign: number): void {
  const stream = Math.min(1, speed / look.air.full);
  const a = look.air;
  sheet.heading = heading;
  sheet.lean = sign * (a.lean[0] + (a.lean[1] - a.lean[0]) * stream);
  sheet.amplitude = a.amplitude[0] + (a.amplitude[1] - a.amplitude[0]) * stream;
  sheet.waves = a.waves;
  sheet.phase = phase;
}

/** An angle into (-π, π]. */
const wrap = (a: number): number => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/**
 * The staff on a carrier's back, for a cloth reaching `reach` m to his left of its top: its foot (world, into `foot`)
 * and its way up (unit, into `dir`), `length` m from its foot to its top, at `sheet` (x, y, z).
 */
function slung(rig: RigPose, reach: number, length: number): void {
  const facing = Math.atan2(rig.chestForward.y, rig.chestForward.x);
  const fx = Math.cos(facing);
  const fy = Math.sin(facing);
  // His right.
  const rx = -fy;
  const ry = fx;
  const cx = rig.chest.x * DRAW_SCALE.xy;
  const cy = rig.chest.y * DRAW_SCALE.xy;
  const cz = rig.chest.z * DRAW_SCALE.z;
  const side = reach / 2;
  sheet.x = cx - fx * SLUNG.top.back + rx * side;
  sheet.y = cy - fy * SLUNG.top.back + ry * side;
  sheet.z = cz + SLUNG.top.up;
  dir.x = sheet.x - (cx - fx * SLUNG.foot.back - rx * SLUNG.foot.side);
  dir.y = sheet.y - (cy - fy * SLUNG.foot.back - ry * SLUNG.foot.side);
  dir.z = sheet.z - (cz - SLUNG.foot.down);
  const n = Math.hypot(dir.x, dir.y, dir.z);
  dir.x /= n;
  dir.y /= n;
  dir.z /= n;
  foot.x = sheet.x - dir.x * length;
  foot.y = sheet.y - dir.y * length;
  foot.z = sheet.z - dir.z * length;
}

export function flagRenderer(): EntityRenderer<Known<FlagEntity>> {
  /** Each flag's wave phase (rad), by entity id: it runs as fast as the air goes past the cloth. */
  const phases = new Map<number, number>();
  /** The phase of flag `id` moved on by `dt` s at `rate` rad/s. */
  const wave = (id: number, dt: number, rate: number): number => {
    const p = ((phases.get(id) ?? id * 1.7) + dt * rate) % (Math.PI * 200);
    phases.set(id, p);
    return p;
  };
  /** The real seconds since the last frame (the cloth moves while the game is paused too: the wind does). */
  let dt = 0;
  /** The rate its waves run at for air at `speed` m/s. */
  const rate = (look: FlagLook, speed: number): number => look.air.rate[0] + (look.air.rate[1] - look.air.rate[0]) * Math.min(1, speed / look.air.full);

  /** Every flag on a back, as its carrier is seen. */
  function drawCarried(ctx: ClientContext, out: DrawLists, cam: CameraView): void {
    for (const e of ctx.sim.world.all(FLAG) as readonly Known<FlagEntity>[]) {
      if (e.state !== FLAG_STATE.Carried) continue;
      const look = FLAG_LOOKS[e.def];
      const s = ctx.sim.state.soldiers.find((o) => o.id === e.carrier) as KnownSoldier | undefined;
      const rig = s ? livePose(s.id) : undefined;
      if (!look || !s || !rig || !s.alive || s.hidden || rig.fallen > 0 || !seenByLocal(ctx, s)) continue;
      const order = (s.id === ctx.localId ? ORDER.local : ORDER.soldier) + AFTER;
      const ground = ctx.sim.map.groundAt(s.x, s.y);
      const scale = DRAW_SCALE.z;
      // The air going past him (the wind, less his run; from his back as he stands): the cloth flies with it, behind
      // him — a side wind swings it a little —, leaning in over his back to his left.
      const facing = Math.atan2(rig.chestForward.y, rig.chestForward.x);
      const behind = facing + Math.PI;
      const ax = wind.x - s.vx + Math.cos(behind) * BEHIND;
      const ay = wind.y - s.vy + Math.sin(behind) * BEHIND;
      const speed = Math.hypot(ax, ay);
      const heading = behind + Math.max(-SWING, Math.min(SWING, wrap(Math.atan2(ay, ax) - behind)));
      inAir(look, heading, speed, wave(e.id, dt, rate(look, speed)), 1);
      sheet.length = look.worn.length * scale;
      sheet.height = look.worn.height * scale;
      sheet.baseX = s.x;
      sheet.baseY = s.y;
      // The staff, its top where the cloth is tied.
      slung(rig, sheet.height * Math.sin(sheet.lean), (STAFF.length - STAFF.tie) * scale);
      at(foot.x, foot.y, foot.z, Math.atan2(dir.y, dir.x), Math.asin(dir.z), scale, s.x, s.y, ground, 0);
      drawModel(out, cam, modelRow(look.staff), place, order);
      drawCloth(out, cam, look, sheet, look.dyes[teamId(ctx, e.team)] ?? look.dye, order);
    }
  }

  return {
    kind: FLAG.id,
    update(ctx, frame: FrameInfo) {
      dt = frame.realDt;
      windAt(ctx.sim.rules, frame.time, wind);
    },
    // Known wherever it is (sim/interest/kinds.ts): its stand, and home or lying the flag, drawn as the fog lets the
    // ground show; carried, the flag is its carrier's to show (`drawAfter`).
    visible: () => true,
    draw(ctx, _frame, e, pose, out, cam) {
      const look = FLAG_LOOKS[e.def];
      if (!look) return;
      const map = ctx.sim.map;
      const team = teamId(ctx, e.team);
      const dye = look.dyes[team] ?? look.dye;
      const stand = map.groundAt(e.homeX, e.homeY);
      at(e.homeX, e.homeY, stand, e.homeAngle, 0, 1, e.homeX, e.homeY, stand, look.shadow);
      drawModel(out, cam, modelRow(look.stands[team] ?? look.stand), place, ORDER.drop);
      if (e.state === FLAG_STATE.Carried) return;
      if (e.state === FLAG_STATE.Home) {
        at(e.homeX, e.homeY, stand + COLLAR, e.homeAngle, Math.PI / 2, 1, e.homeX, e.homeY, stand, 0);
        drawModel(out, cam, modelRow(look.pole), place, ORDER.drop + AFTER);
        sheet.x = e.homeX;
        sheet.y = e.homeY;
        sheet.z = stand + COLLAR + POLE.length - POLE.tie;
        // With the wind; where there is none, off the way the base faces, swaying a little as the air moves.
        const t = ctx.sim.state.time;
        const sway = e.homeAngle + 0.3 * Math.sin(t * 0.45 + e.id) + 0.1 * Math.sin(t * 1.3 + e.id * 2.1);
        const ax = wind.x + Math.cos(sway) * IDLE_AIR;
        const ay = wind.y + Math.sin(sway) * IDLE_AIR;
        const speed = Math.hypot(ax, ay);
        inAir(look, Math.atan2(ay, ax), speed, wave(e.id, dt, rate(look, speed)), 1);
        sheet.length = look.cloth.length;
        sheet.height = look.cloth.height;
        sheet.baseX = e.homeX;
        sheet.baseY = e.homeY;
        drawCloth(out, cam, look, sheet, dye, ORDER.drop + AFTER);
        return;
      }
      // Lying where it fell: the pole along the ground the way its carrier faced, the cloth spread flat off its top,
      // its hoist along the pole.
      const ground = map.groundAt(pose.x, pose.y);
      const half = POLE.length / 2;
      const fx = pose.x - Math.cos(pose.angle) * half;
      const fy = pose.y - Math.sin(pose.angle) * half;
      at(fx, fy, ground + POLE.r, pose.angle, 0, 1, pose.x, pose.y, ground, look.shadow);
      drawModel(out, cam, modelRow(look.pole), place, ORDER.drop);
      const reach = POLE.length - POLE.tie;
      sheet.x = fx + Math.cos(pose.angle) * reach;
      sheet.y = fy + Math.sin(pose.angle) * reach;
      sheet.z = ground + look.air.lying + 0.012;
      sheet.heading = pose.angle + Math.PI / 2;
      sheet.lean = Math.PI / 2;
      sheet.amplitude = look.air.lying;
      sheet.waves = look.air.waves;
      sheet.phase = e.id * 1.7;
      sheet.length = look.cloth.length;
      sheet.height = look.cloth.height;
      sheet.baseX = pose.x;
      sheet.baseY = pose.y;
      drawCloth(out, cam, look, sheet, dye, ORDER.drop);
    },
    drawAfter(ctx, _frame, out, cam) {
      drawCarried(ctx, out, cam);
    },
    forget(id) {
      phases.delete(id);
    },
    reset() {
      phases.clear();
    },
    held: () => phases.size,
  };
}
