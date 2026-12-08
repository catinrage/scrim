/**
 * Summoned soldiers (`Soldier.summon`: sim/summons/types.ts `Summon`): a soldier raised in the middle of a match, on
 * its master's side, for a while.
 *
 * - **Raised** (`raise`): made as any soldier is, in the body and with the kit its `SummonDef` names, where it is
 *   told to stand — inside the tick that raises it (it takes its first turn the next) —, a bot, with no spawn
 *   protection; a `spawn` says it is there. It stands up over its first `rise` seconds (its hands not ready, its
 *   brain still). One master has at most `max` of an item's at once: one more, and the oldest falls.
 * - **Not a player**: it is in no score (its death scores for nobody and is nobody's assist; it never respawns: its
 *   remains lie `bones` seconds and it is gone from the roster — `leave`), no mode counts it or brings it back (a
 *   new match dismisses it: `dismissSummons`), a reset does not re-add it, and nobody takes control of it.
 * - **What it kills is its master's** (sim/summons/bond.ts `creditOf`): the kill, its score and its assist go to whoever raised it, with
 *   the item it was raised with (the kill feed's icon); the blow itself stays its own (a `hit` names it).
 * - **Its life** (`stepSummons`, once a tick after the soldiers have moved): counted down while it stands; at 0 —
 *   or when its master leaves the match — it falls (`collapse`: a death nobody dealt).
 */
import { isPrediction, type SimContext } from "../context";
import { killSoldier } from "../death";
import type { ItemId } from "../items/types";
import { letGoOfAll } from "../items/lies";
import { leaveSeat } from "../seats/seats";
import { createSoldier, type Soldier } from "../state";
import { TICK_DT } from "../types";
import { entityKinds } from "../world/kind-registry";
import { summonsOf } from "./bond";
import type { SummonDef } from "./types";
import type { KnownSoldier } from "../known";

/**
 * `master` raises what `def` names with `item`, standing at (x, y) and facing `angle`: the new soldier — or null in
 * a prediction, which adds nobody (sim/predict.ts: the server's to do).
 */
export function raise(ctx: SimContext, master: Readonly<KnownSoldier>, item: ItemId, def: SummonDef, x: number, y: number, angle: number): Soldier | null {
  if (isPrediction(ctx)) return null;
  const st = ctx.state;
  // Room for it: the oldest of its master's falls first.
  const mine = summonsOf(st, master.id, item);
  for (let i = 0; i <= mine.length - Math.max(1, def.max); i++) collapse(ctx, mine[i]!);
  const s = createSoldier(st.nextId++, { name: def.name, team: master.team, isBot: true, x, y, aim: angle, primary: null, actor: def.actor }, st, def.kit.map((id) => ({ item: id })));
  s.summon = { master: master.id, item, left: def.life, age: 0, rise: def.rise, bones: def.bones };
  // Its hands are ready once it stands.
  s.drawTimer = def.rise;
  st.soldiers.push(s);
  ctx.world.touch(s);
  ctx.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: s.aim });
  return s;
}

/** A summon's time is up, or it is let go: it falls where it stands — a death nobody dealt. */
export function collapse(ctx: SimContext, s: Soldier): void {
  if (!s.alive || !s.summon) return;
  s.summon.left = 0;
  killSoldier(ctx, s, { attackerId: -1, source: "world", damage: 0, angle: s.aim, x: s.x, y: s.y, z: 1, type: "crush", penetration: 0, byId: -1, fromAbove: false });
}

/**
 * Soldier `id` goes from the roster (a player removed; a summon whose remains have lain their time): out of any seat,
 * what it owned as each thing's rule says (`bereave`: its portals closed, what it planted gone), `leave`. False if
 * there is none.
 */
export function strike(ctx: SimContext, id: number): boolean {
  const list = ctx.state.soldiers;
  const i = list.findIndex((s) => s.id === id);
  if (i < 0) return false;
  leaveSeat(ctx, list[i]!, "gone");
  // What lies as a thing of its own (the bomb) stays where it stood (sim/items/lies.ts).
  letGoOfAll(ctx, list[i]!, "gone");
  list.splice(i, 1);
  ctx.world.forgetSoldier(id);
  bereave(ctx, id);
  ctx.emit("leave", { soldierId: id });
  return true;
}

/**
 * Soldier `owner` has left the match for good: what it owned in the world follows each thing's own rule
 * (`EntityKindDef.bereft`: it goes, the kind's own way when it has one; or it stays, nobody's own and its side's
 * still) — in the order the kinds were made, then the things'.
 */
export function bereave(ctx: SimContext, owner: number): void {
  if (owner < 0) return;
  for (const kind of Object.values(entityKinds())) {
    const rule = kind.bereft;
    if (rule === undefined) continue;
    for (const e of [...ctx.world.all(kind)]) {
      if (e.owner !== owner) continue;
      if (rule === "side") e.owner = -1;
      else if (rule === "goes") ctx.world.remove(e, "left");
      else rule(ctx, e);
    }
  }
}

/** One tick of the summons, once the soldiers have moved: their lives run down, the fallen ones' remains go. */
export function stepSummons(ctx: SimContext): void {
  const list = ctx.state.soldiers;
  let gone = false;
  // (Indexed, to the roster's length as the pass began: a collapse changes nobody's place in it.)
  for (let i = 0, n = list.length; i < n; i++) {
    const s = list[i]!;
    const bond = s.summon;
    if (!bond) continue;
    if (!s.alive) {
      bond.bones -= TICK_DT;
      if (bond.bones <= 0) gone = true;
      continue;
    }
    bond.age += TICK_DT;
    bond.left -= TICK_DT;
    // Its time is up, or the one that raised it has left the match.
    if (bond.left <= 0 || !list.some((o) => o.id === bond.master)) collapse(ctx, s);
  }
  if (!gone) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i]!;
    if (s.summon && !s.alive && s.summon.bones <= 0) strike(ctx, s.id);
  }
}

/** Every summon goes from the roster at once, standing or fallen (a new match, a reset: nobody brings them back). */
export function dismissSummons(ctx: SimContext): void {
  const list = ctx.state.soldiers;
  for (let i = list.length - 1; i >= 0; i--) if (list[i]!.summon) strike(ctx, list[i]!.id);
}
