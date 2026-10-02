/**
 * The drone's camera as an eye for its team (docs/tracks/drone.md): every `spot.every` s, while it flies with a pilot
 * and a feed clear enough to make out a body (`signal` at least SPOT_SIGNAL), every enemy of its pilot's within its
 * view — a wide cone down from it, `spot.halfAngle` off straight down, `spot.reach` m out at most — within the
 * weather's visibility, whose head it sees from the sky (sim/drone/sky.ts: the line rule, roofs, palm crowns, dense
 * smoke), wears `spotted` for `spot.hold` s, dosed by the pilot. Team sight (sim/team-sight.ts) then shows it on its
 * team's radar and in the mortar's targeting view, under the same rules as a teammate's eyes; the bots read it too.
 *
 * What it sees now is `droneSees` (the pilot's HUD boxes the same enemies).
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { applyStatus } from "../damage/status";
import type { SmokeCloud, Soldier } from "../state";
import { bodyTop } from "../stance";
import { hostile } from "../teams/teams";
import { TICK_DT } from "../types";
import { withinVisibility } from "../weather";
import type { GameMap } from "../game-map";
import type { SimRules } from "../state";
import { skyClear } from "./sky";
import type { DroneDef, DroneEntity } from "./types";
import type { Known, KnownSoldier } from "../known";

/** The status it doses (sim/team-sight.ts SPOTTED: not imported — team sight leads back to the bots' senses). */
const SPOTTED = "spotted";
/** Below this link quality the feed is too broken up to make anyone out. */
export const SPOT_SIGNAL = 0.15;
/** Where on a body the camera looks for it: this far under the top of its head (m). */
const HEAD = 0.12;

/** The tick's look: every `spot.every` s, the enemies in view are spotted for the pilot's team. */
export function spotStep(ctx: SimContext, e: DroneEntity, def: DroneDef, pilot: Soldier): void {
  e.spotIn -= TICK_DT;
  if (e.spotIn > 1e-9) return;
  e.spotIn += def.spot.every;
  if (e.signal < SPOT_SIGNAL) return;
  const st = ctx.state;
  const clouds = ctx.world.sightBlockers();
  for (const s of st.soldiers) {
    if (!s.alive || !hostile(st, pilot, s)) continue;
    if (!droneSees(ctx.map, clouds, st.rules, def, e, s)) continue;
    applyStatus(ctx, s, SPOTTED, 1, { source: "drone", by: pilot.id, hold: def.spot.hold, fromX: e.x, fromY: e.y });
  }
}

/** How far out (m) a drone of `def` at height `z` sees: its cone's rim on the floor, `spot.reach` at most. */
export const viewReach = (def: DroneDef, z: number): number => Math.min(def.spot.reach, Math.max(0, z) * smath.tan(def.spot.halfAngle));

/** Drone `e` sees soldier `s` now: in its cone, within the weather's visibility, its head clear from the sky. */
export function droneSees(map: GameMap, clouds: readonly SmokeCloud[], rules: Readonly<Pick<SimRules, "visibility">>, def: DroneDef, e: Readonly<Known<DroneEntity>>, s: Readonly<KnownSoldier>): boolean {
  const dx = s.x - e.x;
  const dy = s.y - e.y;
  const reach = viewReach(def, e.z);
  if (dx * dx + dy * dy > reach * reach) return false;
  const head = bodyTop(s) - HEAD;
  if (!withinVisibility(rules, smath.hypot(dx, dy), e.z - head)) return false;
  return skyClear(map, clouds, e.x, e.y, e.z - def.band, s.x, s.y, head);
}
