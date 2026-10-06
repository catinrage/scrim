/**
 * A night bot's mind (sim/nightfall/bots/types.ts `NightfallMind`): made as it first thinks in a night, and made again
 * when the night is a new one or the bot has turned; its rank among its side's bots; the switches that put a lamp out
 * or back. What it reads is what its side may know: its own memory, its side's sightings (the radar), its side's
 * places, the lamps where it stands (sim/nightfall/bots/brain.ts).
 */
import * as smath from "../../../core/smath";
import type { BotBrain } from "../../bot-brain";
import { SWITCHES } from "../../content";
import type { SimContext } from "../../context";
import { LAMP, lampsOn } from "../../lamps/lamps";
import { SWITCH, switchOn } from "../../lamps/switch";
import type { SwitchEntity } from "../../lamps/types";
import type { Soldier } from "../../state";
import type { NightfallState } from "../types";
import { createNightfallMind, NIGHT_BOTS, type NightfallMind } from "./types";

/** Bot `s`'s mind for this night, made afresh for a new night or a new side. */
export function mindOf(st: Readonly<NightfallState>, s: Readonly<Soldier>, b: BotBrain): NightfallMind {
  const m = b.nightfall;
  if (m && m.night === st.night && m.side === s.team) return m;
  b.nightfall = createNightfallMind(st.night, s.team);
  return b.nightfall;
}

/** Bot `s`'s rank among the living bots of its side (by id: 0 the first). */
export function rankOf(ctx: SimContext, s: Readonly<Soldier>): number {
  let rank = 0;
  const side = s.team;
  for (const o of ctx.state.soldiers) if (o.isBot && o.alive && o.summon === null && o.team === side && o.id < s.id) rank++;
  return rank;
}

/** It is time to think again (and the next time is set). */
export function thinkNow(ctx: SimContext, m: NightfallMind): boolean {
  if (ctx.state.time < m.rethink) return false;
  m.rethink = ctx.state.time + NIGHT_BOTS.rethink;
  return true;
}

/** The bit of a lamp a switch of definition `def` drives. */
const bitOf = (def: string): number => (SWITCHES.get(def).drives === "power" ? LAMP.Cut : LAMP.Off);

/**
 * The switch nearest `s` that puts lamp `i` back: on its circuit, off, and its bit is what keeps the lamp dark (null:
 * none does) — within NIGHT_BOTS.fixFar.
 */
export function switchToLight(ctx: SimContext, s: Readonly<Soldier>, i: number): SwitchEntity | null {
  const bits = ctx.state.lamps[i] ?? 0;
  let best: SwitchEntity | null = null;
  let bestD: number = NIGHT_BOTS.fixFar;
  for (const e of ctx.world.all(SWITCH)) {
    if ((bits & bitOf(e.def)) === 0 || switchOn(ctx, e) || !lampsOn(ctx.map, e.circuit).includes(i)) continue;
    const d = smath.hypot(e.x - s.x, e.y - s.y);
    if (d < bestD) {
      best = e;
      bestD = d;
    }
  }
  return best;
}

/** A switch that puts lamp `i` out: on its circuit and on (null: none) — a fuse box first, the nearest to `s`. */
export function switchToDark(ctx: SimContext, s: Readonly<Soldier>, i: number): SwitchEntity | null {
  let best: SwitchEntity | null = null;
  let bestD = Infinity;
  for (const e of ctx.world.all(SWITCH)) {
    if (!switchOn(ctx, e) || !lampsOn(ctx.map, e.circuit).includes(i)) continue;
    // (A fuse box cuts a building's power, and is slower to put right: it is worth the walk.)
    const d = smath.hypot(e.x - s.x, e.y - s.y) * (bitOf(e.def) === LAMP.Cut ? 0.5 : 1);
    if (d < bestD) {
      best = e;
      bestD = d;
    }
  }
  return best;
}

/** Where a bot stands to work switch `e`: in front of it, out from its wall. */
export const atSwitch = (e: Readonly<SwitchEntity>): { x: number; y: number } => ({ x: e.x + smath.cos(e.angle) * NIGHT_BOTS.atSwitch, y: e.y + smath.sin(e.angle) * NIGHT_BOTS.atSwitch });
