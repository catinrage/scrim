/**
 * Strike's plain HUD, as models and markup (no DOM): the buy list's rows (ui/buy-menu-model.ts) — what the player's
 * side is sold, group by group, each with its price for this buyer and the server's own reason it cannot be bought —
 * and what the list prints of them (ui/buy-menu.ts); the purse's buy line (ui/strike-hud.ts); the watch line
 * (ui/dead-view-line.ts). (The mode's bar: tests/ui-strike-bar.test.ts.)
 */
import { describe, expect, test } from "bun:test";
import { BUYS } from "../src/sim/content";
import { STRIKE_PRACTICE_OPTIONS } from "../src/sim/content/strike";
import { Sim } from "../src/sim/sim";
import { BUY, buy } from "../src/sim/strike/buy";
import { STRIKE_PHASE, STRIKE_PRACTICE_MODE } from "../src/sim/strike/types";
import { noteText, noteWarns, rowPrice, timeText } from "../src/ui/buy-menu";
import { BUY_GROUPS, buyList, priceText, refusalText, type BuyListModel, type BuyRow } from "../src/ui/buy-menu-model";
import { watchLine } from "../src/ui/dead-view-line";
import { buyLine } from "../src/ui/strike-hud";
import { runTicks } from "./sim-fixtures";
import { goLive, kill, QUICK, sides, SPOT, strike, STRIKE_YARD, strikeSim, ticks, until } from "./strike-fixtures";

/** The rows of the list by their entry's id. */
const rowsOf = (m: BuyListModel): Map<string, BuyRow> => new Map(m.groups.flat().map((r) => [r.id, r]));
const ids = (m: BuyListModel, group: string): string[] => m.groups[BUY_GROUPS.findIndex((g) => g.id === group)]!.map((r) => r.id);

describe("the buy list's rows", () => {
  test("what the buyer's side is sold, in the list's groups and the catalogue's order — every entry in one group, none in two", () => {
    const sim = strikeSim();
    const [[a], [b]] = sides(sim);
    const raid = buyList(sim, strike(sim), a!);
    const force = buyList(sim, strike(sim), b!);
    expect(BUY_GROUPS.map((g) => g.name)).toEqual(["Pistols", "SMGs", "Rifles", "Heavy", "Grenades", "Gear"]);
    expect(ids(raid, "pistols")).toEqual(["glock-18", "p250", "tec-9", "cz75-auto", "r8-revolver", "deagle"]);
    expect(ids(force, "pistols")).toEqual(["usp-s", "p2000", "p250", "five-seven", "cz75-auto", "r8-revolver", "deagle"]);
    expect(ids(raid, "rifles")).toEqual(["galil", "ak47", "f2000", "sg553", "ssg08", "awp", "g3sg1"]);
    expect(ids(force, "rifles")).toEqual(["famas", "m4a4", "m4a1s", "f2000", "aug", "ssg08", "awp", "scar20"]);
    expect(ids(raid, "heavy")).toEqual(["nova", "sawedoff", "xm1014", "negev", "m249", "m134"]);
    expect(ids(raid, "grenades")).toEqual(["flash", "smoke", "he", "molotov"]);
    expect(ids(force, "grenades")).toEqual(["flash", "smoke", "he", "incendiary"]);
    expect([ids(raid, "gear"), ids(force, "gear")]).toEqual([["kevlar", "kevlar-helmet"], ["kevlar", "kevlar-helmet", "defuse-kit"]]);
    // Everything the catalogue sells a side is in its list, once.
    for (const [side, list] of [[0, raid], [1, force]] as const) {
      const sold = BUYS.all.filter((d) => d.side === -1 || d.side === side).map((d) => d.id);
      expect(list.groups.flat().map((r) => r.id).sort()).toEqual([...sold].sort());
    }
  });

  test("each row: its price and the server's reason it cannot be bought now — money, room", () => {
    const sim = strikeSim();
    const [[a], [b]] = sides(sim);
    const st = strike(sim);
    const mine = rowsOf(buyList(sim, st, a!));
    expect([buyList(sim, st, a!).money, buyList(sim, st, a!).free, buyList(sim, st, a!).shut]).toEqual([800, false, ""]);
    // $800: a pistol and kevlar are within reach, a rifle and the helmet are not; the Glock is in its hand already.
    expect(mine.get("p250")).toEqual({ id: "p250", name: "P250", price: 300, refused: "", bought: 0 });
    expect([mine.get("kevlar")!.refused, mine.get("kevlar-helmet")!.refused, mine.get("ak47")!.refused]).toEqual(["", BUY.Money, BUY.Money]);
    expect(mine.get("glock-18")!.refused).toBe(BUY.Room);
    expect([mine.get("ak47")!.price, mine.get("kevlar-helmet")!.price, mine.get("flash")!.price]).toEqual([2700, 1000, 200]);
    // The defenders' kit is the bomb's (content/strike-bomb.ts): a defender with $800 may have it, an attacker has no row for it.
    expect(rowsOf(buyList(sim, st, b!)).get("defuse-kit")).toMatchObject({ price: 400, refused: "" });
    expect(rowsOf(buyList(sim, st, a!)).has("defuse-kit")).toBe(false);
    // The row says what the server would: every row's reason is the purchase's own answer.
    a!.money = 5000;
    for (const row of buyList(sim, st, a!).groups.flat()) {
      const probe = strikeSim();
      const [[p]] = sides(probe);
      p!.money = 5000;
      expect({ id: row.id, refused: row.refused }).toEqual({ id: row.id, refused: buy(probe, strike(probe), p!, row.id) });
    }
  });

  test("what was bought this round is counted, and changes what the rest costs: the helmet alone over whole kevlar", () => {
    const sim = strikeSim();
    const [[a]] = sides(sim);
    a!.money = 4100;
    const st = strike(sim);
    for (const id of ["kevlar", "flash", "flash", "ak47"]) expect(buy(sim, st, a!, id)).toBe("");
    const rows = rowsOf(buyList(sim, st, a!));
    expect([rows.get("kevlar")!.bought, rows.get("flash")!.bought, rows.get("ak47")!.bought, rows.get("smoke")!.bought]).toEqual([1, 2, 1, 0]);
    // Whole kevlar: no more of it; the helmet for its own price. Two flashbangs are the belt's limit; the rifle is carried.
    expect([rows.get("kevlar")!.refused, rows.get("flash")!.refused, rows.get("ak47")!.refused]).toEqual([BUY.Room, BUY.Room, BUY.Room]);
    expect(rows.get("kevlar-helmet")).toMatchObject({ price: 350, refused: "" });
    expect(buyList(sim, st, a!).money).toBe(4100 - 650 - 400 - 2700);
    // … and not a dollar less.
    a!.money = 349;
    expect(rowsOf(buyList(sim, st, a!)).get("kevlar-helmet")).toMatchObject({ price: 350, refused: BUY.Money });
  });

  test("the whole list is shut, with its reason, outside the buy zone, after buy time, for the dead and when the match is over", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 1 });
    const [[a], [b]] = sides(sim);
    const shut = (): string => buyList(sim, strike(sim), a!).shut;
    expect([shut(), buyList(sim, strike(sim), a!).left]).toEqual(["", 3]);
    // Out in the open: no buy zone.
    [a!.x, a!.y] = [SPOT.mid.x, SPOT.mid.y];
    expect(shut()).toBe(BUY.Zone);
    expect(buyList(sim, strike(sim), a!).groups.flat().every((r) => r.refused === BUY.Zone)).toBe(true);
    [a!.x, a!.y] = [SPOT.west.x, SPOT.west.y];
    // Live, and past the two seconds of buying.
    goLive(sim);
    expect(shut()).toBe("");
    runTicks(sim, ticks(2.1));
    expect([shut(), buyList(sim, strike(sim), a!).left]).toEqual([BUY.Time, 0]);
    // Down.
    kill(sim, a!, b!);
    expect(shut()).toBe(BUY.Dead);
    // The round is the defenders', and with it the match (first to one).
    runTicks(sim, 1);
    until(sim, STRIKE_PHASE.End);
    expect(shut()).toBe(BUY.Over);
  });

  test("practice: nothing costs anything, anywhere, all round", () => {
    const sim = new Sim(STRIKE_YARD, { seed: 5, mode: STRIKE_PRACTICE_MODE, rules: { botsAi: false } });
    const [[a]] = sides(sim);
    [a!.x, a!.y] = [SPOT.mid.x, SPOT.mid.y];
    a!.money = 0;
    goLive(sim);
    runTicks(sim, ticks(30));
    const list = buyList(sim, strike(sim), a!);
    expect([list.free, list.shut, list.left]).toEqual([true, "", Number.POSITIVE_INFINITY]);
    expect(list.groups.flat().filter((r) => r.refused !== "").map((r) => [r.id, r.refused])).toEqual([["glock-18", BUY.Room]]);
    expect(list.groups.flat().every((r) => r.price === 0)).toBe(true);
    expect(strike(sim).freeMoney).toBe(STRIKE_PRACTICE_OPTIONS.freeMoney);
  });
});

describe("the list's print", () => {
  const row = (over: Partial<BuyRow> = {}): BuyRow => ({ id: "ak47", name: "AK-47", price: 2700, refused: "", bought: 0, ...over });
  const model = (over: Partial<BuyListModel> = {}): BuyListModel => ({ groups: [], money: 800, free: false, left: 12, shut: "", ...over });

  test("a price is dollars with its thousands marked; nothing where money does not count; a dash for what is not to be had", () => {
    expect([priceText(0), priceText(200), priceText(2700), priceText(16000), priceText(-5), priceText(1049.6)]).toEqual(["$0", "$200", "$2,700", "$16,000", "$0", "$1,050"]);
    expect([rowPrice(row(), false), rowPrice(row(), true), rowPrice(row({ refused: BUY.None }), false), rowPrice(row({ refused: BUY.None }), true)]).toEqual(["$2,700", "", "—", "—"]);
    // What is left of buy time stands beside the money — nothing where it does not run out, or has.
    expect([timeText(32.2), timeText(5), timeText(0), timeText(Number.POSITIVE_INFINITY)]).toEqual(["0:33 left", "0:05 left", "", ""]);
  });

  test("every refusal the server can give has its words; done has none", () => {
    const words = Object.fromEntries(Object.values(BUY).map((r) => [r, refusalText(r)]));
    expect(words).toEqual({
      "": "",
      mode: "",
      over: "The match is over",
      dead: "Down",
      none: "Not available",
      side: "",
      time: "Buy time is over",
      zone: "Outside the buy zone",
      room: "Carried already",
      money: "Not enough money",
      unbought: "Not bought this round",
      used: "Used: nothing to give back",
    });
  });

  test("the note line: the server's last answer first, then why the list is shut, then what the row in focus says of itself", () => {
    expect(noteText(model(), row(), "")).toBe("");
    expect(noteText(model(), row({ refused: BUY.Money }), "")).toBe("Not enough money");
    expect(noteText(model(), row({ bought: 1 }), "")).toBe("Bought this round");
    // Carried because it was just bought: that is all there is to say; another reason is said beside it.
    expect(noteText(model(), row({ bought: 1, refused: BUY.Room }), "")).toBe("Bought this round");
    expect(noteText(model(), row({ bought: 1, refused: BUY.Money }), "")).toBe("Bought this round · Not enough money");
    expect([noteWarns(model(), row(), ""), noteWarns(model(), row({ bought: 1, refused: BUY.Room }), ""), noteWarns(model(), row({ refused: BUY.Room }), ""), noteWarns(model(), row({ bought: 1, refused: BUY.Money }), "")]).toEqual([false, false, true, true]);
    expect([noteWarns(model({ shut: BUY.Time }), row(), ""), noteWarns(model(), row(), "Refused"), noteWarns(model(), undefined, "")]).toEqual([true, true, false]);
    expect(noteText(model({ shut: BUY.Zone }), row({ refused: BUY.Zone }), "")).toBe("Outside the buy zone");
    expect(noteText(model({ shut: BUY.Time }), row({ refused: BUY.Time }), "Used: nothing to give back")).toBe("Used: nothing to give back");
    expect(noteText(model(), undefined, "")).toBe("");
  });
});

describe("the purse and the watch line", () => {
  test("the buy line: the key and what is left of buy time, only while the player may buy", () => {
    expect(buyLine({ buy: false, left: 12 })).toBe("");
    expect(buyLine({ buy: true, left: 12.2 })).toBe("<kbd>B</kbd> Buy · 0:13");
    expect(buyLine({ buy: true, left: Number.POSITIVE_INFINITY })).toBe("<kbd>B</kbd> Buy");
    // The key follows the bindings.
    expect(buyLine({ buy: true, left: 5 }, new Map([["B", "F4"]]))).toBe('<kbd data-key="B">F4</kbd> Buy · 0:05');
  });

  test("the watch line: whom, in its team's colour; the buttons only where there is another to go to", () => {
    expect(watchLine({ name: "Hawk", color: "#c66", more: true })).toBe('Watching <b class="dead-view-name" style="--team:#c66">Hawk</b><kbd>LMB</kbd> Next · <kbd>RMB</kbd> Previous');
    expect(watchLine({ name: "<Hawk>", color: null, more: false })).toBe('Watching <b class="dead-view-name">&lt;Hawk&gt;</b>');
  });
});
