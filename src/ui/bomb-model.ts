/**
 * What the HUD says of the bomb (docs/plan M6.4: "the bomb's state in Strike's HUD"; pure, tested): from what the local
 * player knows of it — carried: its side's —, one line: who carries it, where it lies and how far, planted and for how
 * long its fuse has still to run, defused. And the hint by it, when E would act on it (ui/game-ui.ts `pickupHint`).
 */
import { BOMBS } from "../sim/content";
import type { Known, KnownEntity, OwnSoldier } from "../sim/known";
import { BOMB } from "../sim/strike/bomb";
import { defuseTime, plantable } from "../sim/strike/bomb-read";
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
  if (!st || !e || st.phase === STRIKE_PHASE.End) return null;
  switch (e.state) {
    case BOMB_STATE.Carried: {
      if (viewer && e.carrier === viewer.id) return { text: "You carry the bomb", tone: "carry" };
      // (An enemy who sees the carrier sees it on his back, and the HUD says nothing of it: who carries it is his side's to be told.)
      if (viewer && !friendly(sim.state, viewer, { id: e.owner, team: e.team })) return null;
      const name = sim.state.soldiers.find((s) => s.id === e.carrier)?.name;
      return { text: name ? `${name} carries the bomb` : "The bomb is carried", tone: "carry" };
    }
    case BOMB_STATE.Dropped:
      return { text: viewer ? `Bomb dropped · ${metres(Math.hypot(e.x - viewer.x, e.y - viewer.y))}` : "Bomb dropped", tone: "drop" };
    case BOMB_STATE.Planted: {
      const left = Math.max(0, e.until - now);
      const text = `Bomb planted · ${e.site} · ${left.toFixed(1)} s${e.defuser >= 0 ? " · being defused" : ""}`;
      return { text, tone: left <= BOMB_URGENT ? "urgent" : "planted" };
    }
    default:
      return { text: "Bomb defused", tone: "safe" };
  }
}

/** The hint for `s` by what E would act on (`near`): plant it, defuse it, pick it up — "" for anything else, or while its hands are busy (the dial says). */
export function bombHint(sim: SimView, s: Readonly<OwnSoldier>, near: KnownEntity | null): string {
  if (s.busy || near?.kind !== BOMB.id) return "";
  const e = near as Known<BombEntity>;
  const def = BOMBS.get(e.def);
  if (e.state === BOMB_STATE.Dropped) return "[E] Pick up the bomb";
  if (e.state === BOMB_STATE.Planted) {
    const time = defuseTime(s, e);
    return `Hold [E] Defuse the bomb · ${time} s${time < def.defuse.time ? " · kit" : ""}`;
  }
  return plantable(sim, s, e) ? `Hold [E] Plant the bomb · ${def.plantTime} s` : "";
}
