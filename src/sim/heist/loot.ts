/**
 * The `loot` entity kind (docs/plan M14): a bag of what was in the safe,
 * configured by its definition (LOOTS, content/heist.ts).
 *
 * - **Lying** — in its safe's mouth once the door is open (`inSafe`), or on
 *   the floor where it was put down — it waits for E: whoever is on the side
 *   that stole it (its `owner` and `team`: who opened the safe, then who
 *   carried it last; a friend of theirs) and carries no other takes it up.
 * - **Carried**, it is where its carrier is, and its carrier is burdened:
 *   it wears the definition's `burden` status while it carries it (`laden`:
 *   slower), and running under it is heard further than a step is — at a
 *   running footstep, and no more often than the definition's `noiseGap`,
 *   a `noise` of the bag's (sim/noise.ts) that carries the definition's
 *   `noise` m (less in rain and wind, as a step does).
 * - **Put down**: its carrier presses Drop (G), dies, leaves, or is caught —
 *   it wears one of the definition's `dropsOn` statuses (`cuffed`). It lies
 *   at his feet.
 *
 * - **Secured**: carried into a way out, it is gone and counted (`secureLoot`, the mode's score.ts).
 *
 * A `heist` event says each change: "loot" (taken up), "lootDropped" (why), "secured".
 * A mode asks who carries one (`carriedBy`) and counts those lifted (`taken`).
 */
import * as smath from "../../core/smath";
import { BUTTON, hasButton } from "../command";
import { LOOTS } from "../content";
import type { SimContext, SimRead, SimWhole } from "../context";
import { applyStatus, endStatus, isHeld, statusOf } from "../damage/status";
import { tilesClear } from "../los";
import { makeNoise, movesLoudly } from "../noise";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import { NO_TEAM } from "../types";
import { LAYER, PHASE, type EntityFields, type EntityKindDef } from "../world/entity";
import { announce } from "./state";
import type { LootDef, LootEntity } from "./types";
import type { Known, KnownSoldier } from "../known";

/** How near a soldier's centre must be to a bag's (m) to take it up: an arm's reach, as for a weapon on the floor. */
export const LOOT_REACH = 1.2;
/** A bag put down by hand lies this far in front of its carrier (m), where the floor is open; else at his feet. */
const PUT_AHEAD = 0.45;
/** A burden lasts as long as the bag is carried: the hold its status is dosed with (s) — longer than any match. */
export const BURDEN_HOLD = 1e6;

export const LOOT: EntityKindDef<LootEntity> = {
  id: "loot",
  // After the soldiers have moved: a carried bag is where its carrier stands this tick.
  phase: PHASE.Loose,
  layers: LAYER.Interact,
  extent: () => LOOT_REACH,
  interpolate: false,
  roundScoped: true,
  step: stepLoot,
  interact: {
    reach: LOOT_REACH,
    hold: 0,
    prompt: "loot",
    can: canTake,
    use: takeLoot,
  },
  // G is its carrier's to put it down with (stepLoot), not the hands' (sim/drop-hand.ts).
  takesDrop: (_ctx, e, s) => e.carrier === s.id,
};

/** A bag's definition. */
export const lootDef = (e: Readonly<Pick<LootEntity, "def">>): LootDef => LOOTS.get(e.def);

/** Where a bag starts, and whose it is: who may carry it off is `owner`, and any friend of his side (`team`; NO_TEAM and nobody: anyone). */
export interface LootStart {
  readonly x: number;
  readonly y: number;
  /** Its height over the floor (a safe's own floor; 0 when absent: on the room's). */
  readonly z?: number;
  readonly angle?: number;
  readonly owner?: number;
  readonly team?: number;
  /** The safe that holds it (an entity id). */
  readonly safe?: number;
}

/** A bag of definition `def` lying at `at` — the kind's one factory (the record's keys in a fixed order). */
export function spawnLoot(ctx: SimContext, def: LootDef, at: LootStart): LootEntity {
  const fields: EntityFields<LootEntity> = {
    x: at.x,
    y: at.y,
    z: at.z ?? 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: at.angle ?? 0,
    owner: at.owner ?? -1,
    team: at.team ?? NO_TEAM,
    def: def.id,
    carrier: -1,
    safe: at.safe ?? -1,
    taken: false,
    dropHeld: false,
    foot: 0,
    quietUntil: 0,
  };
  return ctx.world.spawn(LOOT, fields);
}

/** Bag `e` still lies in the safe that held it: nobody has lifted it yet. */
export const inSafe = (e: Readonly<Pick<LootEntity, "safe" | "taken" | "carrier">>): boolean => e.safe >= 0 && !e.taken && e.carrier < 0;

/** The bag soldier `id` carries, if any. */
export function carriedBy(ctx: Pick<SimWhole, "world">, id: number): LootEntity | null;
export function carriedBy(ctx: Pick<SimRead, "world">, id: number): Known<LootEntity> | null;
export function carriedBy(ctx: Pick<SimRead, "world">, id: number): Known<LootEntity> | null {
  for (const e of ctx.world.all(LOOT)) if (e.carrier === id) return e;
  return null;
}

/** May `s` take bag `e` up now: it lies there, he is alive, on the side it belongs to (or it is nobody's), with his hands free of another? */
function canTake(ctx: SimRead, s: Readonly<KnownSoldier>, e: Known<LootEntity>): boolean {
  if (e.carrier >= 0 || !s.alive || s.handsUp) return false;
  const theirs = e.owner < 0 && e.team < 0;
  return (theirs || friendly(ctx.state, { id: e.owner, team: e.team }, s)) && carriedBy(ctx, s.id) === null;
}

/** E on a bag: `s` takes it up — out of its safe's mouth, or off the floor — and is burdened with it. Emits `heist` "loot". */
export function takeLoot(ctx: SimContext, s: Soldier, e: LootEntity): void {
  if (s.handsUp) return;
  const def = lootDef(e);
  e.carrier = s.id;
  e.owner = s.id;
  e.team = s.team;
  e.taken = true;
  e.z = 0;
  // A Drop held as it is taken up is no press: the bag is put down by the next one.
  e.dropHeld = true;
  e.foot = s.foot;
  ride(e, s);
  burden(ctx, s, def);
  announce(ctx, "loot", { by: s.id, entityId: e.id, x: e.x, y: e.y, value: def.value, note: def.id });
}

/** The bag is where its carrier is, turned as he is. */
function ride(e: LootEntity, s: Soldier): void {
  e.x = s.x;
  e.y = s.y;
  e.angle = s.aim;
}

/** Its carrier wears its burden for as long as he carries it. */
function burden(ctx: SimContext, s: Soldier, def: LootDef): void {
  if (statusOf(s, def.burden) === undefined) applyStatus(ctx, s, def.burden, 1, { source: def.id, by: s.id, hold: BURDEN_HOLD });
}

/**
 * Bag `e` is put down — `reason`: "dropped" (its carrier's Drop), "caught", "died", "gone" (he left the game) — and
 * lies where he stood: a step in front of him when he put it down by hand and the floor there is open, else at his
 * feet. His burden ends. Emits `heist` "lootDropped".
 */
export function dropLoot(ctx: SimContext, e: LootEntity, reason: string): void {
  if (e.carrier < 0) return;
  const def = lootDef(e);
  const s = ctx.world.soldier(e.carrier);
  const by = e.carrier;
  e.carrier = -1;
  e.dropHeld = false;
  if (s) {
    e.x = s.x;
    e.y = s.y;
    e.angle = s.aim;
    if (reason === "dropped") {
      const x = s.x + smath.cos(s.aim) * PUT_AHEAD;
      const y = s.y + smath.sin(s.aim) * PUT_AHEAD;
      if (ctx.map.isWalkable(Math.floor(x), Math.floor(y)) && tilesClear(ctx.map, s.x, s.y, x, y)) {
        e.x = x;
        e.y = y;
      }
    }
    endStatus(ctx, s, def.burden, "dropped");
  }
  announce(ctx, "lootDropped", { by, entityId: e.id, x: e.x, y: e.y, value: def.value, note: reason });
}

/**
 * Bag `e`, carried into a way out by its carrier, is secured: it is gone from the world, his burden with it, and what
 * it is worth is the thieves' (`money`). Emits `heist` "secured". Returns what it was worth ($).
 */
export function secureLoot(ctx: SimContext, e: LootEntity): number {
  const def = lootDef(e);
  const s = e.carrier >= 0 ? ctx.world.soldier(e.carrier) : undefined;
  if (s) endStatus(ctx, s, def.burden, "secured");
  announce(ctx, "secured", { by: e.carrier, entityId: e.id, x: e.x, y: e.y, value: def.money ?? 0, note: def.id });
  e.carrier = -1;
  ctx.world.remove(e, "secured");
  return def.money ?? 0;
}

/** One tick of a bag: carried, it rides with its carrier — who may put it down, be made to, or be heard under it. */
function stepLoot(ctx: SimContext, e: LootEntity): void {
  if (e.carrier < 0) return;
  const def = lootDef(e);
  const s = ctx.world.soldier(e.carrier);
  if (!s) return dropLoot(ctx, e, "gone");
  if (!s.alive) return dropLoot(ctx, e, "died");
  if (def.dropsOn.some((id) => statusOf(s, id) !== undefined)) return dropLoot(ctx, e, "caught");
  // Drop (G), on its press: `s.buttons` is this tick's by now (the soldiers have had their turn).
  const down = hasButton(s.buttons, BUTTON.Drop);
  const pressed = down && !e.dropHeld;
  e.dropHeld = down;
  if (pressed && !isHeld(s)) return dropLoot(ctx, e, "dropped");
  ride(e, s);
  // A respawn or a cleanse took its burden off: it is back on while the bag is.
  burden(ctx, s, def);
  // A footstep landed (the foot changed): running under the load is heard further than a step is — the bag's own
  // noise, on its own rhythm (its definition's gap: now and then, not at every step).
  if (s.foot === e.foot) return;
  e.foot = s.foot;
  const now = ctx.state.time;
  if (!movesLoudly(s) || now < e.quietUntil) return;
  e.quietUntil = now + def.noiseGap;
  makeNoise(ctx, { x: s.x, y: s.y, reach: def.noise * ctx.state.rules.stepHearing, by: s.id, source: def.id, sourceId: e.id });
}
