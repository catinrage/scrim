/**
 * Where body armour is had (content/armour.ts `notIn`; sim/items/offered.ts): in the sandbox's Give list under an
 * Armour family, by a `give`, and wherever a piece lies to be picked up — never in Strike, competitive or practice
 * (the list leaves them out there, the console does not know them, the sim and the server refuse a `give`). One slot:
 * a second piece takes the first one's place, and the first drops. Dropped and taken up again, a piece is as it was —
 * nothing in it wears out.
 */
import { describe, expect, test } from "bun:test";
import { mayAct, type MatchOf } from "../src/server/policy";
import { BUTTON, DROP_GEAR_ANY } from "../src/sim/command";
import { lampOff } from "./armour-fixtures";
import { CATEGORIES, ITEMS } from "../src/sim/content";
import { ARMOUR_ITEMS } from "../src/sim/content/armour";
import type { PickupEntity } from "../src/sim/drops";
import { itemOffered } from "../src/sim/items/offered";
import { Sim } from "../src/sim/sim";
import { DEFAULT_RULES } from "../src/sim/state";
import { STRIKE_MODE, STRIKE_PRACTICE_MODE } from "../src/sim/strike/types";
import { giveFamilies } from "../src/ui/give-picker";
import { addAt, cmd, of, rangeSim, runTicks } from "./sim-fixtures";
import { STRIKE_YARD } from "./strike-fixtures";
import { loose } from "./world-fixtures";

const IDS = ["vest-light", "plate-carrier", "heavy-armour", "juggernaut", "stealth-suit", "ghillie-suit", "eod-suit", "riot-gear", "thorns-vest", "exo-suit", "blast-vest"];

describe("the pieces", () => {
  test("eleven, in their own worn slot (one at a time), never held, let go of by the hands alone, none of them Strike's", () => {
    expect(ARMOUR_ITEMS.map((d) => d.id)).toEqual(IDS);
    expect(CATEGORIES.get("armour")).toMatchObject({ key: "", capacity: 1, worn: true });
    for (const d of ARMOUR_ITEMS) {
      expect({ id: d.id, category: d.category, armour: d.armour !== undefined, droppable: d.droppable, notIn: d.notIn }).toEqual({ id: d.id, category: "armour", armour: true, droppable: "hand", notIn: [STRIKE_MODE, STRIKE_PRACTICE_MODE] });
      expect([itemOffered(d.id, "sandbox"), itemOffered(d.id, STRIKE_MODE), itemOffered(d.id, STRIKE_PRACTICE_MODE)]).toEqual([true, false, false]);
    }
    expect(itemOffered("scattergun", STRIKE_PRACTICE_MODE)).toBe(true);
  });
});

describe("the Give list", () => {
  test("an Armour family with every piece; in Strike's practice, none of them and no family", () => {
    const armour = giveFamilies().find((f) => f.label === "Armour");
    expect(armour?.items.map((i) => i.id)).toEqual(IDS);
    expect(giveFamilies(ITEMS.all, "sandbox").find((f) => f.label === "Armour")?.items).toHaveLength(11);
    const practice = giveFamilies(ITEMS.all, STRIKE_PRACTICE_MODE);
    expect(practice.find((f) => f.label === "Armour")).toBeUndefined();
    expect(practice.flatMap((f) => f.items).some((i) => IDS.includes(i.id))).toBe(false);
    expect(practice.flatMap((f) => f.items).some((i) => i.id === "scattergun")).toBe(true);
  });
});

describe("giving one", () => {
  test("in Strike's practice the sim refuses it (its tools on), and the server refuses it before; in the sandbox both give it", () => {
    const sim = new Sim(STRIKE_YARD, { seed: 5, mode: STRIKE_PRACTICE_MODE, rules: { botsAi: false } });
    const s = addAt(sim, 3.5, 2.5);
    expect(sim.give(s.id, "plate-carrier")).toBe(false);
    expect(s.items.some((it) => it.def === "plate-carrier")).toBe(false);
    expect(sim.give(s.id, "scattergun")).toBe(true);
    const match = (mode: string): MatchOf => ({ mode: { id: mode, state: null }, rules: { ...DEFAULT_RULES, tools: true } }) as unknown as MatchOf;
    const ask = { type: "give", id: 0, item: "plate-carrier" } as const;
    for (const who of [{ operator: true, soldier: 0 }, { operator: false, soldier: 0 }]) {
      expect(mayAct(who, ask, match(STRIKE_PRACTICE_MODE), { playing: false, cheats: true })).toBe(false);
      expect(mayAct(who, { ...ask, item: "scattergun" }, match(STRIKE_PRACTICE_MODE), { playing: false, cheats: true })).toBe(true);
      expect(mayAct(who, ask, match("sandbox"), { playing: false, cheats: true })).toBe(true);
    }
  });

  test("a second piece takes the first one's place: the first lies where it stood", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    sim.give(s.id, "juggernaut");
    sim.give(s.id, "exo-suit");
    expect(s.items.filter((it) => ITEMS.get(it.def).armour).map((it) => it.def)).toEqual(["exo-suit"]);
    expect(loose(sim).map((d) => d.item.def)).toEqual(["juggernaut"]);
  });
});

describe("dropped and taken up again", () => {
  test("the drop-gear key lets it go; E takes it up, worn again, the very piece", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    const other = addAt(sim, 14.5, 4.5, { aim: Math.PI });
    sim.give(s.id, "riot-gear");
    const uid = s.items.find((it) => it.def === "riot-gear")!.uid;
    lampOff(sim, s);
    runTicks(sim, 1, () => new Map([[s.id, cmd({ dropGear: DROP_GEAR_ANY })]]));
    expect(s.items.some((it) => it.def === "riot-gear")).toBe(false);
    runTicks(sim, 120);
    const [d] = loose(sim) as PickupEntity[];
    expect(d!.item).toMatchObject({ def: "riot-gear", uid });
    other.x = d!.x + 0.4;
    other.y = d!.y;
    const log = runTicks(sim, 2, (k) => new Map([[other.id, cmd({ aimAngle: Math.PI, buttons: k === 0 ? BUTTON.Use : 0 })]]));
    expect(of(log, "armour")).toMatchObject([{ soldierId: other.id, item: "riot-gear", on: true }]);
    expect(other.items.find((it) => it.def === "riot-gear")?.uid).toBe(uid);
    // Worn by its new owner, it does what it does: melee 70 % off.
    expect(ITEMS.get("riot-gear").armour!.reduction.melee).toBe(0.7);
  });
});
