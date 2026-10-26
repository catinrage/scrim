/**
 * What the commander's bars say (base war), worked out from the match as the port reads it: the purse, the side's
 * strength and age, the build bar's cards (what each costs, whether it can be paid), the lanes' rows, and the card
 * of what is picked — a building's tier, its unit, its lane and its two branches a tier up (their price, the age they
 * wait on), the HQ's age to buy — or a unit's: what it is, how hurt, its lane, whether it can be taken. Pure: the HUD draws it (ui/commander/hud.ts), the tests read it.
 */
import type { BuildingDef } from "../../sim/build/types";
import { UNITS } from "../../sim/content";
import { spawnerWork, takeable, type CmdBuilding, type CmdState, type CmdUnit, type Stance } from "./port";

export const LANE_NAMES: readonly string[] = ["Top", "Mid", "Bottom"];
export const STANCE_NAMES: Readonly<Record<Stance, string>> = { attack: "Attack", hold: "Hold", fallback: "Fall back" };
export const AGE_NAMES: readonly string[] = ["", "I", "II", "III"];
/** What a refusal's word means on the toast. */
export const WHY: Readonly<Record<string, string>> = {
  money: "Not enough money",
  room: "No room there",
  cap: "At the unit cap",
  age: "Needs a higher age",
  tier: "No tier above",
  max: "Already at the last age",
  ground: "Build on your own ground",
  lane: "No such lane",
  kind: "Only units on foot can be taken",
  unit: "That unit is gone",
  dead: "You are down",
  riding: "Already in a unit",
  bot: "A bot cannot take units",
};

export interface BuildCard {
  readonly def: BuildingDef;
  /** Its key (1–9, 0), its price, and whether the wallet pays it now. */
  readonly key: string;
  readonly price: number;
  readonly afford: boolean;
  /** "spawner" (it sends units) or "turret". */
  readonly kind: "spawner" | "turret";
  /** The age it waits on, when the side is not there yet (0: none). */
  readonly needsAge: number;
}

export interface BranchCard {
  readonly def: BuildingDef;
  readonly index: number;
  readonly price: number;
  readonly afford: boolean;
  /** The age it waits on, when the side is not there yet (0: none). */
  readonly needsAge: number;
}

export interface PickedCard {
  readonly building: CmdBuilding;
  /** The player's side's (it may give it orders), or the enemy's (inspected only). */
  readonly own: boolean;
  readonly tier: number;
  readonly unit: string | null;
  readonly every: number;
  readonly left: number;
  readonly lane: number;
  readonly branches: readonly BranchCard[];
  /** The HQ's: the next age (0: the last), its price and what is in. */
  readonly age: { readonly next: number; readonly cost: number; readonly toward: number } | null;
}

/** A unit picked: its own side's (it may be taken), what it is, its squad's headcount, its lane's name. */
export interface UnitCard {
  readonly unit: CmdUnit;
  readonly name: string;
  readonly own: boolean;
  readonly takeable: boolean;
  readonly squad: number;
  readonly lane: string;
}

export interface HudModel {
  readonly wallet: number;
  readonly units: number;
  readonly cap: number;
  readonly age: number;
  readonly shield: boolean;
  readonly enemyShield: boolean;
  readonly cards: readonly BuildCard[];
  readonly lanes: readonly { readonly index: number; readonly name: string; readonly stance: Stance }[];
  readonly picked: PickedCard | null;
  /** The unit picked (none while a building is). */
  readonly unit: UnitCard | null;
  readonly winner: number;
}

const KEYS = "1234567890";

/** The bars' model: `pickedId` the building picked (null: none), `find` a def by id (a branch a tier up), `unitId` the unit picked. */
export function hudModel(st: CmdState, pickedId: number | null, find: (id: string) => BuildingDef | undefined, unitId: number | null = null): HudModel {
  const side = st.sides[st.side];
  const enemy = st.sides.find((_, i) => i !== st.side);
  const cards: BuildCard[] = st.menu.map((def, i) => ({
    def,
    key: KEYS[i] ?? "",
    price: def.price,
    afford: st.wallet >= def.price,
    kind: spawnerWork(def) ? "spawner" : "turret",
    needsAge: (spawnerWork(def)?.age ?? 1) > (side?.age ?? 1) ? spawnerWork(def)!.age : 0,
  }));
  const lanes = st.lanes.filter((l) => l.team === st.side).sort((a, b) => a.index - b.index).map((l) => ({ index: l.index, name: LANE_NAMES[l.index] ?? `Lane ${l.index + 1}`, stance: l.stance }));
  const b = pickedId === null ? undefined : st.buildings.find((x) => x.id === pickedId);
  let picked: PickedCard | null = null;
  if (b) {
    const own = b.team === st.side;
    const age = st.sides[b.team]?.age ?? 1;
    const work = spawnerWork(b.def);
    const branches: BranchCard[] = [];
    for (const [index, id] of (work?.branches ?? []).entries()) {
      const def = find(id);
      if (!def) continue;
      const needs = spawnerWork(def)?.age ?? (work?.tier ?? 1) + 1;
      branches.push({ def, index, price: def.price, afford: st.wallet >= def.price, needsAge: needs > age ? needs : 0 });
    }
    const s = st.sides[b.team];
    picked = {
      building: b,
      own,
      tier: work?.tier ?? 0,
      unit: work?.unit ?? null,
      every: work?.every ?? 0,
      left: b.spawner?.left ?? 0,
      lane: b.spawner?.lane ?? -1,
      branches,
      age: b.hq && s ? { next: s.ageCost > 0 ? s.age + 1 : 0, cost: s.ageCost, toward: s.toward } : null,
    };
  }
  return {
    wallet: st.wallet,
    units: side?.units ?? 0,
    cap: st.cap,
    age: side?.age ?? 1,
    shield: side?.shield ?? false,
    enemyShield: enemy?.shield ?? false,
    cards,
    lanes,
    picked,
    unit: picked ? null : unitCard(st, unitId),
    winner: st.winner,
  };
}

/** Unit `id`'s card (null: none, or gone). */
function unitCard(st: CmdState, id: number | null): UnitCard | null {
  const u = id === null ? undefined : st.units.find((x) => x.id === id);
  if (!u) return null;
  const own = u.team === st.side;
  let squad = 0;
  for (const x of st.units) if (x.squad === u.squad) squad++;
  return { unit: u, name: UNITS.find(u.def)?.name ?? u.def, own, takeable: own && takeable(u.def), squad, lane: u.lane >= 0 ? (LANE_NAMES[u.lane] ?? `Lane ${u.lane + 1}`) : "" };
}
