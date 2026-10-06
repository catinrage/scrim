/**
 * Plays the objective for a match of Strike while its bots do not (`scriptedStrike`: they play Strike with the soldier's
 * brain, not the strike brain that plays the bomb): not by touching
 * the bomb, but as a player does — the carrier is brought to a site (a `teleport` action: the way there is the bots'
 * to learn), takes the bomb in hand with key 8 and, once it is drawn, holds Fire (pressed again if the plant was broken
 * off); once it is planted a defender is brought to it and holds E, or none is, and it goes off. Used by the soak and
 * the replay of a match with a bomb in it (not a test file itself).
 */
import { idleCommand, type Command } from "../src/sim/command";
import type { GameMap } from "../src/sim/game-map";
import { inRegion, type Region } from "../src/sim/map-regions";
import type { CommandSet, Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { bombCarriers } from "../src/sim/strike/bomb-issue";
import { BOMB_STATE } from "../src/sim/strike/bomb-types";
import { sitesOf } from "../src/sim/strike/map";
import { sideOf, strikeOf } from "../src/sim/strike/state";
import { STRIKE_PHASE, type StrikeState } from "../src/sim/strike/types";
import type { GameModeDef } from "../src/sim/teams/modes";
import { STRIKE } from "../src/sim/teams/mode-strike";
import { withTestMode } from "./test-kinds";
import { cmd } from "./sim-fixtures";
import { BOMB_SLOT, bombsOf, fireCmd, inHand, useCmd } from "./strike-bomb-fixtures";

/**
 * Strike whose bots fight but leave the bomb to this script: the mode names no brain of its own for them (the strike
 * brain that plays the bomb is tests/sim-strike-bots.test.ts's and the Dust Strike soak's to hold). A test mode under
 * `id` while the calling file's tests run.
 */
export function scriptedStrike(id: string): GameModeDef<StrikeState> {
  const { brain: _bombPlay, ...plain } = STRIKE;
  return withTestMode({ ...plain, id, name: "Strike (the bomb scripted)" });
}

/** Which site the carrier goes to and whether the defenders try to defuse, by the round. */
export interface ObjectivePlan {
  readonly site: (round: number) => number;
  readonly defuse: (round: number) => boolean;
}

/** The nearest open floor to (x, y) within `within` m, inside `box` when given (null: none). */
export function openSpot(map: GameMap, x: number, y: number, within = 6, box?: Region): { x: number; y: number } | null {
  for (let r = 0; r <= within; r += 0.5) {
    for (let a = 0; a < (r === 0 ? 1 : 12); a++) {
      const px = x + Math.cos((a / 12) * Math.PI * 2) * r;
      const py = y + Math.sin((a / 12) * Math.PI * 2) * r;
      const open = map.isWalkable(Math.floor(px), Math.floor(py)) && !map.obstacles.some((o) => Math.hypot(px - o.x, py - o.y) < o.r + 0.5);
      if (open && (!box || inRegion(box, px, py))) return { x: px, y: py };
    }
  }
  return null;
}

const living = (sim: Sim, side: number): Soldier[] => sim.state.soldiers.filter((s) => s.alive && s.summon === null && sideOf(sim.state, s.team) === side);

/** This tick's commands of the objective's players (empty outside a live round); it may teleport a soldier first. */
export function objectiveCommands(sim: Sim, plan: ObjectivePlan): CommandSet {
  const out = new Map<number, Command>();
  const st = strikeOf(sim.state);
  if (!st || st.phase !== STRIKE_PHASE.Live) return out;
  const bomb = bombsOf(sim)[0];
  const map = sim.map;
  const carrier = bomb ? undefined : bombCarriers(sim).find((s) => s.alive);
  if (carrier) {
    const sites = sitesOf(map.data);
    const site = sites[plan.site(st.round) % sites.length]!;
    if (!inRegion(site, carrier.x, carrier.y)) {
      const spot = openSpot(map, site.x, site.y, 8, site);
      if (!spot) return out;
      sim.dispatch({ type: "teleport", id: carrier.id, x: spot.x, y: spot.y });
      out.set(carrier.id, idleCommand(carrier.aim));
    } else if (!inHand(carrier)) out.set(carrier.id, cmd({ aimAngle: carrier.aim, slot: BOMB_SLOT }));
    // Drawn: Fire held through the plant; broken off, let go a tick and pressed again (a held Fire is no new press).
    else if (carrier.drawTimer > 0 || (carrier.busy?.what !== "deploy" && sim.state.tick % 2 === 1)) out.set(carrier.id, idleCommand(carrier.aim));
    else out.set(carrier.id, fireCmd(carrier));
  } else if (bomb?.state === BOMB_STATE.Planted && plan.defuse(st.round)) {
    const defenders = living(sim, 1).sort((a, b) => Math.hypot(a.x - bomb.x, a.y - bomb.y) - Math.hypot(b.x - bomb.x, b.y - bomb.y));
    const d = defenders[0];
    if (!d) return out;
    if (Math.hypot(d.x - bomb.x, d.y - bomb.y) > 1) {
      const spot = openSpot(map, bomb.x + 0.8, bomb.y, 2);
      if (!spot) return out;
      sim.dispatch({ type: "teleport", id: d.id, x: spot.x, y: spot.y });
      out.set(d.id, idleCommand(d.aim));
    } else out.set(d.id, useCmd(d));
  }
  return out;
}
