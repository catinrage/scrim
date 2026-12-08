/**
 * The HQ's shield (base war): up while its side holds a forward pad, or has lost fewer than `shieldLosses` of its
 * buildings; down once it holds none and has lost that many — so a single early rush cannot end a match. A pad
 * retaken raises it again. Kept on the HQ's `shield` work (sim/build/work-shield.ts), told as `basewar` news.
 *
 * What a side has lost is counted here too: each building of it that stood whole and is gone from the world (wrecked)
 * is one more. Its HQ is not counted — wrecked, the match is over.
 */
import { BUILDINGS } from "../content";
import type { SimContext } from "../context";
import { BUILDING } from "../build/building";
import type { BuildingEntity } from "../build/types";
import { stateOf } from "../build/work-registry";
import type { ShieldState } from "../build/work-shield";
import type { BaseWarState } from "./types";
import { gone } from "../world/entity";

/** Count each side's wrecks since the last tick, and take note of what stands whole now. */
export function countLosses(ctx: SimContext, st: BaseWarState): void {
  st.sides.forEach((side, team) => {
    const still: number[] = [];
    for (const id of side.standing) {
      const e = ctx.world.get(id);
      if (e && !gone(e)) still.push(id);
      else side.lost++;
    }
    for (const e of ctx.world.all(BUILDING)) {
      if (gone(e) || e.team !== team || e.progress < 1 || e.id === side.hq || still.includes(e.id)) continue;
      still.push(e.id);
    }
    side.standing = still;
  });
}

/** Should side `team`'s shield be up? */
export const shieldUp = (st: Readonly<BaseWarState>, team: number): boolean => {
  const side = st.sides[team]!;
  return side.pads > 0 || side.lost < st.shieldLosses;
};

/** Each side's shield as the rule says, its HQ's work kept to it; every change told. */
export function stepShields(ctx: SimContext, st: BaseWarState): void {
  st.sides.forEach((side, team) => {
    const up = shieldUp(st, team);
    const hq = side.hq >= 0 ? (ctx.world.get(side.hq) as BuildingEntity | undefined) : undefined;
    if (hq && !gone(hq)) setShield(hq, up);
    if (up === side.shield) return;
    side.shield = up;
    ctx.emit("basewar", { what: up ? "shield-up" : "shield-down", team, value: 0, id: side.hq, x: hq?.x ?? -1, y: hq?.y ?? -1 });
  });
}

/** Building `e`'s shield up or down (a building with no `shield` work: nothing). */
export function setShield(e: BuildingEntity, up: boolean): void {
  const st = stateOf<ShieldState>(e, BUILDINGS.get(e.def), "shield");
  if (st) st.up = up;
}
