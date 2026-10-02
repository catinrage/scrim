/**
 * Shooting at a building (Buildings: "a site can be shot", "the lamp can be shot out"): a round flies chest to chest
 * (sim/shot-line.ts), so it passes over a site lower than a chest and meets a mast at chest height, far under its
 * lamp. With a gun in hand and the cursor on such a thing as it is drawn — the camera looks down in perspective, so
 * a lamp's head 3 m up is drawn well out from its mast's foot — the local player's aim takes it: the building's
 * bearing and distance, and the height to strike as the command's aim point (`Command.aimZ`), as it does for a
 * tripwire's box (client/aim-deployed.ts) and a drone overhead (client/air-aim.ts). Off them, chest to chest as ever.
 *
 *  - **A head** (a work with one: a lamp's): the cursor on it at its height → the aim rises to just under the
 *    building's top, so the round enters its box above `head.z0`.
 *  - **A low body** (a site, or anything built lower than a chest): the cursor on its box → the aim comes down to
 *    half its height.
 * Only what the player may shoot and the eye sees: an enemy's — a friend's too under friendly fire —, never a tent's
 * cloth (rounds pass through it).
 */
import { buildings } from "../../sim/build/building";
import { toBox } from "../../sim/build/geometry";
import { SITE, type BuildingEntity } from "../../sim/build/types";
import { BUILDINGS } from "../../sim/content";
import { wieldedDef } from "../../sim/items/inventory";
import { friendly } from "../../sim/teams/teams";
import { AIM_HEIGHT } from "../../sim/types";
import type { Camera } from "../camera";
import { BUILDING_LOOKS } from "../looks/buildings";
import type { ClientContext } from "../system";
import type { Known, KnownSoldier } from "../../sim/known";

/** How far from a head's middle (m) the cursor still counts as on it, how far from a low body's box; how far under the top a head is struck. */
const ON = { head: 0.5, body: 0.15, under: 0.15 } as const;

export interface BuildingAim {
  angle: number;
  dist: number;
  z: number;
}

const aim: BuildingAim = { angle: 0, dist: 0, z: 0 };
const side = { id: -1, team: -1 };

/** How tall building `e` stands now (m): what is built of it (the sim's body: sim/build/building.ts). */
const builtHeight = (e: Readonly<Known<BuildingEntity>>, height: number): number => Math.max(SITE.low, height * e.progress);

/**
 * The aim at the building under the cursor (screen u, v in 0..1) for soldier `me`, or null: no gun in hand, or
 * nothing there a round should be raised or lowered to. The nearest to the cursor wins.
 */
export function aimAtBuilding(ctx: ClientContext, camera: Camera, me: Readonly<KnownSoldier>, u: number, v: number, aspect: number): BuildingAim | null {
  if (wieldedDef(me).fire?.kind !== "hitscan") return null;
  let best = Infinity;
  for (const e of buildings(ctx.sim)) {
    const def = BUILDINGS.get(e.def);
    const geo = def.geometry;
    if (geo.kind !== "object" || geo.open) continue;
    side.id = e.owner;
    side.team = e.team;
    if (!ctx.sim.rules.friendlyFire && friendly(ctx.sim.state, me, side)) continue;
    const top = builtHeight(e, geo.height);
    if (ctx.visibility.enabled && !ctx.visibility.canSee(e.x, e.y, top * 0.6)) continue;
    let d = Infinity;
    let z = 0;
    // Its head: a work's weak spot, while there is one left to strike.
    const lamp = BUILDING_LOOKS.find(e.def)?.lamp;
    for (let i = 0; i < def.works.length && lamp && e.progress >= 1; i++) {
      const work = def.works[i]!;
      if (work.kind !== "light" || Number(e.work[i]?.hp ?? 0) <= 0) continue;
      const c = Math.cos(e.angle);
      const n = Math.sin(e.angle);
      const p = camera.screenToWorld(u, v, aspect, lamp.at.z);
      const off = Math.hypot(p.x - (e.x + c * lamp.at.x - n * lamp.at.y), p.y - (e.y + n * lamp.at.x + c * lamp.at.y));
      if (off <= ON.head) {
        d = off;
        z = geo.height - ON.under;
      }
    }
    // Its body, lower than a chest: a site, a low heap.
    if (d === Infinity && top < AIM_HEIGHT) {
      const p = camera.screenToWorld(u, v, aspect, top / 2);
      const off = toBox(def, e, p.x, p.y);
      if (off <= ON.body) {
        d = off;
        z = top / 2;
      }
    }
    if (d >= best) continue;
    best = d;
    aim.angle = Math.atan2(e.y - me.y, e.x - me.x);
    aim.dist = Math.hypot(e.x - me.x, e.y - me.y);
    aim.z = z;
  }
  return best < Infinity ? aim : null;
}
