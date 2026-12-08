/**
 * What the HUD says of the bomb (docs/plan M6.4: "the bomb's state in Strike's HUD"; pure, tested): from what the local
 * player knows of it, one line: who of its side carries it, where it lies and how far, planted and for how long its fuse
 * has still to run, defused. And the hint: the bomb in hand — Fire held to plant it here, or why not —, or by what E
 * would act on (ui/game-ui.ts `pickupHint`): pick it up, defuse it.
 */
import { BOMBS } from "../sim/content";
import type { Known, KnownEntity, OwnSoldier } from "../sim/known";
import { BOMB } from "../sim/strike/bomb";
import { deploySpot } from "../sim/items/deploy";
import { heldDef } from "../sim/items/inventory";
import { bombCarried, bombOfItem, defuseTime, plantRefusal, PLANT_REFUSED } from "../sim/strike/bomb-read";
import { BOMB_STATE, type BombEntity } from "../sim/strike/bomb-types";
import { strikeOf } from "../sim/strike/state";
import { STRIKE_PHASE } from "../sim/strike/types";
import { friendly } from "../sim/teams/teams";
import type { SimView } from "../sim/view";

/** How the line is toned (css/strike.css): what is carried or lies, a fuse running, the last of it, safe. */
export type BombTone = "carry" | "drop" | "planted" | "urgent" | "safe";

export interface BombLine {
  readonly text: string;
  readonly tone: BombTone;
}

/** The last this many seconds of the fuse are urgent. */
export const BOMB_URGENT = 10;

/** The bomb the local player knows of, if it knows of one (the world holds the rest back from it: sim/interest/kinds.ts). */
export const knownBomb = (sim: SimView): Known<BombEntity> | undefined => sim.world.all(BOMB)[0];

/** "14 m" (under a metre: "here"). */
const metres = (m: number): string => (m < 1 ? "here" : `${Math.round(m)} m`);

/** The line for the bomb as `viewer` knows it at sim time `now`, or null: it has nothing to say (no bomb known; a match that is over). */
export function bombLine(sim: SimView, viewer: Readonly<Pick<OwnSoldier, "id" | "team" | "x" | "y">> | undefined, now: number): BombLine | null {
  const st = strikeOf(sim.state);
  const e = knownBomb(sim);
  if (!st || st.phase === STRIKE_PHASE.End) return null;
  switch (e?.state) {
    case undefined: {
      // Planted out of a defender's sight: CS announces that the bomb is planted without revealing the site or timer.
      if (st.phase === STRIKE_PHASE.Live && st.objective.what === "planted") return { text: "Bomb planted", tone: "planted" };
      // Carried (its item on a body: what is carried shows to whoever knows the body) — told to its own side alone.
      const carrier = sim.state.soldiers.find((s) => bombCarried(s) !== undefined);
      if (!carrier) return null;
      if (viewer && carrier.id === viewer.id) return { text: "You carry the bomb", tone: "carry" };
      if (viewer && !friendly(sim.state, viewer, carrier)) return null;
      return { text: `${carrier.name} carries the bomb`, tone: "carry" };
    }
    case BOMB_STATE.Dropped:
      return { text: viewer ? `Bomb dropped · ${metres(Math.hypot(e.x - viewer.x, e.y - viewer.y))}` : "Bomb dropped", tone: "drop" };
    case BOMB_STATE.Planted: {
      // As in CS, players never see an exact fuse countdown (they read it from the beep tempo); spectators do.
      if (viewer) {
        const text = `Bomb planted · ${e.site}${e.defuser >= 0 ? " · being defused" : ""}`;
        return { text, tone: "planted" };
      }
      const left = Math.max(0, e.until - now);
      const text = `Bomb planted · ${e.site} · ${left.toFixed(1)} s${e.defuser >= 0 ? " · being defused" : ""}`;
      return { text, tone: left <= BOMB_URGENT ? "urgent" : "planted" };
    }
    default:
      return { text: "Bomb defused", tone: "safe" };
  }
}

/** What the hint says of a plant that may not be made here (sim/strike/bomb-read.ts PLANT_REFUSED). */
const REFUSED: Readonly<Record<string, string>> = {
  [PLANT_REFUSED.Site]: "Plant the bomb in a site",
  [PLANT_REFUSED.Round]: "The round is not on",
  [PLANT_REFUSED.Side]: "Only an attacker plants it",
};

/**
 * The hint for `s`: the bomb in hand — hold Fire to plant it here (and how long), or why not —; else by what E would act
 * on (`near`): pick it up, defuse it. "" for anything else, or while its hands are busy (the dial says).
 */
export function bombHint(sim: SimView, s: Readonly<OwnSoldier>, near: KnownEntity | null): string {
  if (s.busy) return "";
  const inHand = heldDef(s);
  const plant = inHand.fire?.kind === "deploy" && bombOfItem(inHand.id) ? inHand.fire : null;
  if (plant) {
    const at = deploySpot(sim, s, plant);
    const why = at ? plantRefusal(sim, s, at) : PLANT_REFUSED.Site;
    return why === null ? `Hold [LMB] Plant the bomb · ${plant.time} s` : (REFUSED[why] ?? "");
  }
  if (near?.kind !== BOMB.id) return "";
  const e = near as Known<BombEntity>;
  const def = BOMBS.get(e.def);
  if (e.state === BOMB_STATE.Dropped) return "[E] Pick up the bomb";
  if (e.state === BOMB_STATE.Planted) {
    const time = defuseTime(s, e);
    return `Hold [E] Defuse the bomb · ${time} s${time < def.defuse.time ? " · kit" : ""}`;
  }
  return "";
}
