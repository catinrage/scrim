/**
 * Buying (sim/strike/buy.ts; content/strike-catalogue.ts; docs/plan M6.3): the catalogue, a purchase and what it does
 * to the buyer, every refusal, the refund of what was bought this round and not used, the helmet, the `buy` and
 * `refund` actions, and the bots' simple rule (sim/strike/bots.ts).
 */
import { describe, expect, test } from "bun:test";
import { BOMB_ITEM } from "../src/sim/content/strike-bomb";
import { BUTTON } from "../src/sim/command";
import { BUYS, ITEMS } from "../src/sim/content";
import { STRIKE_ECONOMY } from "../src/sim/content/strike";
import { BOTH_SIDES } from "../src/sim/content/strike-catalogue";
import { applyDamage } from "../src/sim/damage/damage";
import { PICKUP } from "../src/sim/drops";
import { held } from "../src/sim/items/inventory";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { BUY, buy, buyRefusal, buysFor, priceFor, refund } from "../src/sim/strike/buy";
import { botBuy, BUY_CALL } from "../src/sim/strike/bots";
import { STRIKE_SIDE } from "../src/sim/strike/map";
import { STRIKE_PHASE, STRIKE_PRACTICE_MODE } from "../src/sim/strike/types";
import { blow } from "./damage-fixtures";
import { addAt, cmd, of, RANGE, runTicks } from "./sim-fixtures";
import { goLive, kill, playRounds, QUICK, sides, SPOT, strike, strikeSim, ticks, until, winRound } from "./strike-fixtures";

/** A match in its freeze with one soldier a side in its buy zone, each holding `money`. */
function shop(money = 16000, options = QUICK): { sim: Sim; a: Soldier; b: Soldier } {
  const sim = strikeSim(options);
  const [[a], [b]] = sides(sim);
  a!.money = money;
  b!.money = money;
  return { sim, a: a!, b: b! };
}

/** What `s` carries, by id (a stack: with its count) — not the round's bomb: an attacker's at the dice's pick, it is no kit (tests/sim-strike-bomb*.test.ts). */
/** What `s` carries, the bomb and the flashlight on everyone's shoulder (tests/flashlight-item.test.ts) left out. */
const carries = (s: Soldier): string[] => s.items.filter((it) => it.def !== BOMB_ITEM.id && it.def !== "flashlight").map((it) => (it.count === 1 ? it.def : `${it.def}×${it.count}`));
const buys = (sim: Sim, s: Soldier, ...ids: string[]): string[] => ids.map((id) => buy(sim, strike(sim), s, id));

describe("the catalogue", () => {
  test("forty-three entries: the arsenal at its prices, each side's own, kevlar and helmet, the defuse kit's place", () => {
    expect(BUYS.all.length).toBe(43);
    const count = (cls: string): number => BUYS.all.filter((b) => b.class === cls).length;
    expect(["pistol", "smg", "rifle", "sniper", "shotgun", "heavy", "grenade", "gear"].map(count)).toEqual([9, 7, 8, 4, 4, 3, 5, 3]);
    const price = (id: string): number => BUYS.get(id).price;
    expect([price("glock-18"), price("deagle"), price("mac10"), price("p90"), price("ak47"), price("m4a4"), price("awp"), price("nova"), price("negev")]).toEqual([200, 700, 1050, 2350, 2700, 2900, 4750, 1050, 1700]);
    expect([price("he"), price("flash"), price("smoke"), price("molotov"), price("incendiary"), price("kevlar"), price("kevlar-helmet"), price("defuse-kit")]).toEqual([300, 200, 300, 400, 500, 650, 1000, 400]);
    // Every entry sells an item the content has (the defuse kit's is the bomb's: content/strike-bomb.ts).
    const missing = BUYS.all.filter((b) => b.item !== undefined && !ITEMS.has(b.item)).map((b) => b.id);
    expect(missing).toEqual([]);
    // Ours that CS2 never priced take their family's.
    expect([price("f2000"), price("m134")]).toEqual([price("m4a1s"), price("m249")]);
  });

  test("each side is sold its own: the AK the attackers', the M4s the defenders', the Molotov at each side's price", () => {
    const ids = (side: number): string[] => buysFor(side).map((b) => b.id);
    const [att, def] = [ids(STRIKE_SIDE.Attackers), ids(STRIKE_SIDE.Defenders)];
    for (const id of ["ak47", "galil", "sg553", "g3sg1", "glock-18", "tec-9", "mac10", "sawedoff", "molotov"]) expect([id, att.includes(id), def.includes(id)]).toEqual([id, true, false]);
    for (const id of ["m4a4", "m4a1s", "famas", "aug", "scar20", "usp-s", "p2000", "five-seven", "mp9", "mag7", "incendiary", "defuse-kit"]) expect([id, att.includes(id), def.includes(id)]).toEqual([id, false, true]);
    for (const id of ["awp", "deagle", "p90", "he", "flash", "smoke", "kevlar", "kevlar-helmet"]) expect([id, BUYS.get(id).side]).toEqual([id, BOTH_SIDES]);
    expect([BUYS.get("molotov").item, BUYS.get("incendiary").item]).toEqual(["molotov", "molotov"]);
  });
});

describe("a purchase", () => {
  test("a rifle: paid for, in its slot and in hand, written down; the next one takes its place and the first lies at the buyer's feet", () => {
    const { sim, a } = shop(6000);
    const news: unknown[] = [];
    sim.events.on("money", (e) => void news.push(e));
    expect(buy(sim, strike(sim), a, "ak47")).toBe(BUY.Done);
    expect([a.money, carries(a), held(a)?.def]).toEqual([3300, ["ak47", "glock-18", "knife"], "ak47"]);
    expect(a.bought).toEqual([{ buy: "ak47", price: 2700, uid: held(a)!.uid, armour: 0, helmet: false }]);
    expect(news).toEqual([{ soldierId: a.id, amount: -2700, money: 3300, why: "bought", item: "ak47" }]);
    expect(buy(sim, strike(sim), a, "sg553")).toBe(BUY.Done);
    expect([a.money, carries(a), held(a)?.def]).toEqual([300, ["sg553", "glock-18", "knife"], "sg553"]);
    const lying = sim.world.all(PICKUP);
    expect(lying.map((p) => [p.item.def, p.owner])).toEqual([["ak47", a.id]]);
  });

  test("a pistol takes the pistol's place; grenades go on the belt: two flashbangs, one of each other kind, four in all", () => {
    const { sim, a } = shop();
    expect(buys(sim, a, "deagle")).toEqual([BUY.Done]);
    expect([carries(a), held(a)?.def]).toEqual([["deagle", "knife"], "deagle"]);
    expect(buys(sim, a, "flash", "flash", "flash")).toEqual([BUY.Done, BUY.Done, BUY.Room]);
    expect(buys(sim, a, "smoke", "smoke", "he")).toEqual([BUY.Done, BUY.Room, BUY.Done]);
    expect(carries(a)).toEqual(["deagle", "knife", "flash×2", "smoke", "he"]);
    // Four in all: the fifth has no room, whatever it is.
    expect(STRIKE_ECONOMY.grenades).toBe(4);
    expect(buys(sim, a, "molotov")).toEqual([BUY.Room]);
    // A grenade bought does not take the hands off the gun.
    expect(held(a)?.def).toBe("deagle");
    expect(a.money).toBe(16000 - 700 - 200 - 200 - 300 - 300);
  });

  test("kevlar, and the helmet: the two together 1,000; the helmet alone 350 over kevlar that is whole", () => {
    const { sim, a, b } = shop();
    expect(buys(sim, a, "kevlar", "kevlar")).toEqual([BUY.Done, BUY.Room]);
    expect([a.armour, a.helmet, a.money, priceFor(BUYS.get("kevlar-helmet"), a)]).toEqual([100, false, 16000 - 650, 350]);
    expect(buys(sim, a, "kevlar-helmet", "kevlar-helmet")).toEqual([BUY.Done, BUY.Room]);
    expect([a.armour, a.helmet, a.money]).toEqual([100, true, 16000 - 1000]);
    expect(buys(sim, b, "kevlar-helmet")).toEqual([BUY.Done]);
    expect([b.armour, b.helmet, b.money]).toEqual([100, true, 15000]);
    // Kevlar worn down under a helmet: kevlar alone mends it, the helmet stays.
    b.armour = 40;
    expect(buys(sim, b, "kevlar")).toEqual([BUY.Done]);
    expect([b.armour, b.helmet, b.money]).toEqual([100, true, 15000 - 650]);
  });
});

describe("what is refused", () => {
  test("the other side's, what is not there, no room, no money", () => {
    const { sim, a, b } = shop(1000);
    expect(buys(sim, b, "ak47", "molotov")).toEqual([BUY.Side, BUY.Side]);
    expect(buys(sim, a, "m4a4", "defuse-kit", "incendiary")).toEqual([BUY.Side, BUY.Side, BUY.Side]);
    expect(buys(sim, b, "no-such-thing", "toString")).toEqual([BUY.None, BUY.None]);
    expect(buys(sim, a, "glock-18", "ak47", "p250")).toEqual([BUY.Room, BUY.Money, BUY.Done]);
    expect([a.money, carries(a)]).toEqual([700, ["p250", "knife"]]);
    // Nothing was taken for what was refused.
    expect([b.money, carries(b), b.bought]).toEqual([1000, ["usp-s", "knife"], []]);
  });

  test("outside its buy zone — the other side's is none of its —, and once buy time is over", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 1, buyTime: 2 });
    const out = addAt(sim, SPOT.mid.x, SPOT.mid.y, { team: 0 });
    const lost = addAt(sim, SPOT.east.x, SPOT.east.y, { team: 0 });
    const home = addAt(sim, SPOT.west.x, SPOT.west.y, { team: 0 });
    home.money = 5000;
    addAt(sim, 30.5, 3.5, { team: 1 });
    expect([buys(sim, out, "kevlar"), buys(sim, lost, "kevlar"), buys(sim, home, "kevlar")]).toEqual([[BUY.Zone], [BUY.Zone], [BUY.Done]]);
    // The freeze, and two seconds of the round: then no more.
    goLive(sim);
    expect(strike(sim).buyUntil).toBe(3);
    runTicks(sim, ticks(2) - 1);
    expect(buys(sim, home, "p250")).toEqual([BUY.Done]);
    runTicks(sim, 1);
    expect(buys(sim, home, "flash")).toEqual([BUY.Time]);
    expect(buyRefusal(sim, strike(sim), home, BUYS.get("flash"))).toBe(BUY.Time);
    // The next round's freeze opens it again.
    winRound(sim, 0);
    until(sim, STRIKE_PHASE.Freeze);
    expect(buys(sim, home, "flash")).toEqual([BUY.Done]);
  });

  test("the dead buy nothing; nor does anyone once the match is over", () => {
    const { sim, a, b } = shop(16000, { ...QUICK, scoreLimit: 1 });
    goLive(sim);
    kill(sim, a, b);
    expect(buys(sim, a, "kevlar")).toEqual([BUY.Dead]);
    runTicks(sim, 1);
    until(sim, STRIKE_PHASE.End);
    expect(buys(sim, b, "kevlar")).toEqual([BUY.Over]);
    expect(refund(sim, strike(sim), b, "kevlar")).toBe(BUY.Over);
  });
});

describe("a refund", () => {
  test("a gun bought this round and not fired goes back for what it cost; the hands take the best that is left", () => {
    const { sim, a } = shop(5000);
    buys(sim, a, "ak47");
    expect(refund(sim, strike(sim), a, "ak47")).toBe(BUY.Done);
    expect([a.money, carries(a), held(a)?.def, a.bought]).toEqual([5000, ["glock-18", "knife"], "glock-18", []]);
    // What was never bought, and what is no entry at all.
    expect([refund(sim, strike(sim), a, "ak47"), refund(sim, strike(sim), a, "glock-18"), refund(sim, strike(sim), a, "nothing")]).toEqual([BUY.Unbought, BUY.Unbought, BUY.None]);
  });

  test("a gun that has fired, a grenade thrown, armour a blow has touched: used — nothing comes back", () => {
    const { sim, a, b } = shop(16000, { ...QUICK, freezeTime: 1, buyTime: 30 });
    buys(sim, a, "ak47", "kevlar", "flash", "flash", "he");
    goLive(sim);
    // One round out of the rifle.
    runTicks(sim, 30, (i) => new Map([[a.id, cmd({ buttons: i > 20 && i < 23 ? BUTTON.Fire : 0 })]]));
    expect(held(a)?.mag).toBeLessThan(30);
    expect(refund(sim, strike(sim), a, "ak47")).toBe(BUY.Used);
    // One of the two flashbangs is given back; with the other thrown there is none to give.
    expect(refund(sim, strike(sim), a, "flash")).toBe(BUY.Done);
    expect(carries(a)).toEqual(["ak47", "glock-18", "knife", "flash", "he"]);
    a.items.find((it) => it.def === "flash")!.count = 0;
    expect(refund(sim, strike(sim), a, "flash")).toBe(BUY.Used);
    expect(refund(sim, strike(sim), a, "he")).toBe(BUY.Done);
    // A blow on the kevlar.
    applyDamage(sim, a.id, blow({ damage: 20, attackerId: b.id }));
    expect([a.armour, refund(sim, strike(sim), a, "kevlar")]).toEqual([90, BUY.Used]);
    expect(a.money).toBe(16000 - 2700 - 650 - 200);
  });

  test("armour goes back as it came: the helmet first, then the kevlar under it; and only while buying lasts, in the buy zone", () => {
    const { sim, a } = shop(2000, { ...QUICK, freezeTime: 1, buyTime: 1 });
    a.armour = 30;
    buys(sim, a, "kevlar", "kevlar-helmet");
    expect([a.armour, a.helmet, a.money]).toEqual([100, true, 1000]);
    // The kevlar has a helmet bought over it: that one first.
    expect(refund(sim, strike(sim), a, "kevlar")).toBe(BUY.Used);
    expect(refund(sim, strike(sim), a, "kevlar-helmet")).toBe(BUY.Done);
    expect([a.armour, a.helmet, a.money]).toEqual([100, false, 1350]);
    expect(refund(sim, strike(sim), a, "kevlar")).toBe(BUY.Done);
    expect([a.armour, a.helmet, a.money, a.bought]).toEqual([30, false, 2000, []]);
    buys(sim, a, "p250");
    // Out of the zone; then out of time.
    a.x = SPOT.mid.x;
    a.y = SPOT.mid.y;
    expect(refund(sim, strike(sim), a, "p250")).toBe(BUY.Zone);
    a.x = SPOT.west.x;
    a.y = SPOT.west.y;
    runTicks(sim, ticks(2));
    expect(refund(sim, strike(sim), a, "p250")).toBe(BUY.Time);
  });

  test("what was bought in the round before is no longer to give back", () => {
    const { sim, a } = shop(9000);
    buys(sim, a, "ak47");
    playRounds(sim, 1, () => 0);
    expect([strike(sim).round, a.bought, carries(a)]).toEqual([2, [], ["ak47", "glock-18", "knife"]]);
    expect(refund(sim, strike(sim), a, "ak47")).toBe(BUY.Unbought);
  });
});

describe("the actions", () => {
  test("`buy` and `refund` are judged by the mode's shop, answered in a word, and logged", () => {
    const { sim, a, b } = shop(4000);
    expect(sim.dispatch({ type: "buy", id: a.id, item: "ak47" })).toBe(BUY.Done);
    expect(sim.dispatch({ type: "buy", id: b.id, item: "ak47" })).toBe(BUY.Side);
    expect(sim.dispatch({ type: "refund", id: a.id, item: "ak47" })).toBe(BUY.Done);
    expect(sim.dispatch({ type: "refund", id: a.id, item: "ak47" })).toBe(BUY.Unbought);
    expect([a.money, sim.dispatch({ type: "buy", id: 999, item: "ak47" })]).toEqual([4000, "nobody"]);
    // Malformed: refused before the sim sees it.
    expect(sim.dispatch({ type: "buy", id: a.id, item: 7 as unknown as string })).toBe("refused");
    expect(sim.dispatch({ type: "refund", id: -1, item: "ak47" })).toBe("refused");
    expect(sim.actionLog.filter((l) => l.action.type === "buy" || l.action.type === "refund").map((l) => l.action.type)).toEqual(["buy", "buy", "refund", "refund", "buy"]);
    // With a tick's commands, as a replay hands them in.
    sim.step(new Map(), [{ type: "buy", id: a.id, item: "kevlar" }]);
    expect([a.armour, a.money]).toEqual([100, 3350]);
  });

  test("a mode that sells nothing answers so", () => {
    const sim = new Sim(RANGE, { mode: "tdm" });
    const s = addAt(sim, 5.5, 3.5);
    expect([sim.dispatch({ type: "buy", id: s.id, item: "ak47" }), sim.dispatch({ type: "refund", id: s.id, item: "ak47" }), s.money]).toEqual(["mode", "mode", 0]);
  });
});

describe("practice", () => {
  test("nothing costs anything, anywhere, at any time of the round", () => {
    const sim = strikeSim({}, { mode: STRIKE_PRACTICE_MODE });
    const me = addAt(sim, SPOT.mid.x, SPOT.mid.y, { team: 0 });
    addAt(sim, 30.5, 3.5, { team: 1 });
    goLive(sim);
    runTicks(sim, ticks(30));
    expect(buys(sim, me, "awp", "kevlar-helmet", "he")).toEqual([BUY.Done, BUY.Done, BUY.Done]);
    expect([me.money, carries(me), me.armour, me.helmet]).toEqual([16000, ["awp", "glock-18", "knife", "he"], 100, true]);
    expect(refund(sim, strike(sim), me, "awp")).toBe(BUY.Done);
    expect(me.money).toBe(16000);
    // The sides' own stay their own.
    expect(buys(sim, me, "m4a4")).toEqual([BUY.Side]);
  });
});

describe("the bots' buying brain", () => {
  const bot = (team: number, money: number, call?: (typeof BUY_CALL)[keyof typeof BUY_CALL]): { sim: Sim; s: Soldier } => {
    const sim = strikeSim();
    const s = addAt(sim, team === 0 ? 3.5 : 30.5, 3.5, { team, isBot: true });
    s.money = money;
    botBuy(sim, strike(sim), s, call);
    return { sim, s };
  };
  const got = (team: number, money: number, call?: (typeof BUY_CALL)[keyof typeof BUY_CALL]): [string[], number, boolean, number] => {
    const { s } = bot(team, money, call);
    return [carries(s), s.armour, s.helmet, s.money];
  };

  test("buys by economy call: pistol, eco (saving), force, and full (rifle + helmet + kit + utility)", () => {
    // Pistol round ($800): kevlar for solo bot.
    expect(got(0, 800, BUY_CALL.Pistol)).toEqual([["glock-18", "knife"], 100, false, 150]);
    // Eco round with low bank: saves completely.
    expect(got(0, 1800, BUY_CALL.Eco)).toEqual([["glock-18", "knife"], 0, false, 1800]);
    // Force buy with mid bank: buys rifle/SMG + armour instead of saving.
    const [forceItems, forceArmour] = got(0, 2800, BUY_CALL.Force);
    expect(forceArmour).toBe(100);
    expect(forceItems.some((id) => id === "galil" || id === "mac10" || id === "ump45")).toBe(true);
    // Full buy: attackers take AK-47 + kevlar+helmet + utility; defenders take M4A1-S + kevlar+helmet + defuse kit + utility.
    const [attItems, attArmour, attHelmet] = got(0, 5000, BUY_CALL.Full);
    expect([attItems.includes("ak47"), attArmour, attHelmet]).toEqual([true, 100, true]);
    expect(attItems.some((id) => id === "smoke" || id === "flash" || id === "he")).toBe(true);
    const [defItems, defArmour, defHelmet] = got(1, 5500, BUY_CALL.Full);
    expect([defItems.includes("m4a1s"), defItems.includes("defuse-kit"), defArmour, defHelmet]).toEqual([true, true, 100, true]);
  });

  test("one that carries a primary keeps it, mends armour and buys utility; one outside its buy zone buys nothing", () => {
    const sim = strikeSim();
    const s = addAt(sim, 3.5, 3.5, { team: 0, isBot: true });
    s.money = 9000;
    buys(sim, s, "ak47");
    s.armour = 55;
    botBuy(sim, strike(sim), s, BUY_CALL.Full);
    expect([carries(s).includes("ak47"), s.armour, s.helmet]).toEqual([true, 100, true]);
    const out = addAt(sim, SPOT.mid.x, SPOT.mid.y, { team: 0, isBot: true });
    out.money = 9000;
    botBuy(sim, strike(sim), out, BUY_CALL.Full);
    expect([carries(out), out.money]).toEqual([["glock-18", "knife"], 9000]);
  });

  test("in a match every bot buys once a round, a moment into the freeze", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 4 });
    const [[a], [b]] = sides(sim, 1, true);
    a!.money = 3700;
    runTicks(sim, ticks(1) - 1);
    expect([strike(sim).botsBought, a!.money]).toEqual([0, 3700]);
    const log = runTicks(sim, 1);
    expect([strike(sim).botsBought, carries(a!), a!.armour, a!.helmet, a!.money, b!.armour, b!.money]).toEqual([1, ["ak47", "glock-18", "knife"], 100, true, 0, 100, 150]);
    expect(of(log, "money").map((e) => [e.soldierId, e.item])).toEqual([
      [a!.id, "kevlar-helmet"],
      [a!.id, "ak47"],
      [b!.id, "kevlar"],
    ]);
    // Not again this round.
    a!.money = 16000;
    runTicks(sim, ticks(2));
    expect(a!.money).toBe(16000);
  });
});
