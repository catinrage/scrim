/**
 * The `wreck` entity kind (docs/tracks/vehicles.md "The wreck"): the charred hull a vehicle leaves when it blows up
 * (sim/vehicles/harm.ts), where it stood, turned as it was. It stays for good: cover — a body a round, a blast's line
 * and a rocket stop at, a box soldiers and hulls cannot pass — burning for `wreck.burn` s (black smoke, flames: the
 * client's), then smouldering. While it burns, a soldier touching it catches fire (`burning`).
 */
import * as smath from "../../core/smath";
import { VEHICLES } from "../content";
import type { SimContext } from "../context";
import { applyStatus } from "../damage/status";
import type { DamageInfo } from "../damage/types";
import { TICK_DT } from "../types";
import { LAYER, PHASE, type BodyShape, type EntityKindDef } from "../world/entity";
import { circleOut, obb, type Push } from "../world/obb";
import { stepsOf } from "../world/steps";
import type { VehicleDef, VehicleEntity, WreckEntity } from "./types";

const shapes = new Map<string, BodyShape>();

/** How much lower a wreck is than its hull was (the roof sagged, the tyres burnt off). */
const SAG = 0.85;

/** A wreck's body: its hull's box, a little lower — its sections too (a burnt-out pickup's bed is low still). */
function wreckShape(def: VehicleDef): BodyShape {
  let s = shapes.get(def.id);
  if (!s) {
    const h = def.hull;
    const steps = stepsOf(h.length, h.height, h.sections, SAG);
    const box = { shape: "box", r: h.length / 2, hw: h.width / 2, z0: 0, z1: h.height * SAG, profile: "wreck" } as const;
    s = steps ? { ...box, steps } : box;
    shapes.set(def.id, s);
  }
  return s;
}

const box = obb();
const p: Push = { nx: 0, ny: 0, depth: 0 };
const near: number[] = [];

export const WRECK: EntityKindDef<WreckEntity> = {
  id: "wreck",
  phase: PHASE.Static,
  layers: LAYER.Body | LAYER.Blocker,
  extent: (e) => smath.hypot(VEHICLES.get(e.def).hull.length, VEHICLES.get(e.def).hull.width) / 2,
  interpolate: false,
  roundScoped: false,
  step: stepWreck,
  body: (e) => wreckShape(VEHICLES.get(e.def)),
  // Blows do nothing to it but ring off it (the client's sparks).
  damage: (ctx, e, info) => {
    ringOff(ctx, e, info);
    return 0;
  },
  mass: (e) => VEHICLES.get(e.def).mass,
};

/** A blow on a wreck: a `vehicleHit` of nothing, for the sparks and the clang. */
function ringOff(ctx: SimContext, e: WreckEntity, info: DamageInfo): void {
  ctx.emit("vehicleHit", { entityId: e.id, def: e.def, attackerId: info.attackerId, source: info.source, damage: 0, hpLeft: 0, x: info.x, y: info.y, z: info.z, angle: info.angle, damageType: info.type, wreck: true });
}

/** It ages; while it burns, whoever touches it catches fire. */
function stepWreck(ctx: SimContext, e: WreckEntity): void {
  e.age += TICK_DT;
  const def = VEHICLES.get(e.def);
  if (e.age > def.wreck.burn) return;
  box.x = e.x;
  box.y = e.y;
  box.angle = e.angle;
  box.hl = def.hull.length / 2 + def.wreck.reach;
  box.hw = def.hull.width / 2 + def.wreck.reach;
  for (const id of ctx.world.near(e.x, e.y, smath.hypot(box.hl, box.hw), LAYER.Body, near)) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || !circleOut(box, s.x, s.y, s.radius, p)) continue;
    applyStatus(ctx, s, "burning", 1, { source: def.id, by: -1, fromX: e.x, fromY: e.y });
  }
}

/** The wreck vehicle `e` (of `def`) leaves where it stood. */
export function placeWreck(ctx: SimContext, e: VehicleEntity, def: VehicleDef): WreckEntity {
  return ctx.world.spawn(WRECK, { x: e.x, y: e.y, z: 0, vx: 0, vy: 0, vz: 0, angle: e.angle, owner: -1, team: -1, def: def.id, age: 0 });
}
