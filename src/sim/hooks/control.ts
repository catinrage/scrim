/** Shared validated runner for the additional control points. No proposal allocations at unhooked call sites. */
import type { SimContext } from "../context";
import { propose, type Changes, type HookList, type Intervene } from "./list";
import type { ControlProposals } from "./control-types";
export type ControlHooks = { readonly [K in keyof ControlProposals]: HookList<Intervene<ControlProposals[K]>> };
const CHANGES: { readonly [K in keyof ControlProposals]: Changes<ControlProposals[K]> } = {
  weaponSwitch: { toUid: "int" },
  secondaryAction: {  },
  weaponModeChange: { to: "int" },
  move: { moveX: "number", moveY: "number" },
  stanceChange: { to: "scale" },
  tileChanged: {  },
  hitResolve: { damage: "scale", headshot: "boolean" },
  projectileLaunch: { vx: "number", vy: "number", vz: "number", fuse: "scale" },
  projectileImpact: { vx: "number", vy: "number", vz: "number" },
  explode: { radius: "scale", damage: "scale" },
  ammoChange: { mag: "scale", reserve: "scale", count: "int" },
  inventoryChange: {  },
  itemExpire: {  },
  moneyChange: { to: "scale" },
  scoreChange: { to: "scale" },
  assistCredit: { soldierId: "int", flash: "boolean" },
  buildAttempt: {  },
  constructionComplete: {  },
  buildingUpgrade: {  },
  entityDamage: { damage: "scale" },
  entityDestroy: {  },
  seatChange: {  },
  targetSelect: { targetId: "int" },
  botAction: { moveX: "number", moveY: "number", buttons: "int", aimAngle: "number", aimDist: "scale" },
  objectiveStart: { duration: "scale" },
  objectiveProgress: { to: "scale" },
  objectiveComplete: {  },
  doorStateChange: {  },
  mapTrigger: {  },
  visibilityCheck: { visible: "boolean" },
  ruleChange: { value: "string" },
  nameChange: { to: "string" },
  playerAction: {  },
  connectAttempt: {  },
  clientReady: {  },
  spectatorTargetChange: { follow: "int", free: "boolean" },
  mapChange: {  },
  serverStopping: {  },
};
export const CONTROL_POINTS = Object.keys(CHANGES) as (keyof ControlProposals)[];
export function control<K extends keyof ControlProposals>(ctx: SimContext, point: K, p: ControlProposals[K]): Readonly<ControlProposals[K]> | null {
  if (point === "tileChanged" || point === "mapTrigger" || point === "clientReady" || point === "serverStopping") {
    for (const fn of ctx.hooks[point].list) (fn as Intervene<ControlProposals[K]>)(ctx, Object.freeze(p));
    return p;
  }
  return propose(ctx, ctx.hooks[point] as HookList<Intervene<ControlProposals[K]>>, p, CHANGES[point]);
}
