/**
 * Bots and Phase 6's kit (sim/bot-kit.ts): out of a fight a bleeding bot
 * wraps a bandage and a hurt one opens its medkit, a bot near a friend short
 * of rounds puts its ammo box down; in gas it pulls its mask on (and off again
 * once none is near); at night it wears its goggles down with its flashlight
 * off. In a fight it fights. Carrying none of it, a bot thinks as before.
 */
import { describe, expect, test } from "bun:test";
import { AREAS } from "../src/sim/content";
import { SMOKE_AREA } from "../src/sim/content/areas";
import { applyStatus, statusAmount, statusOf } from "../src/sim/damage/status";
import { held } from "../src/sim/items/inventory";
import { isReloading } from "../src/sim/items/reload";
import { wornIn } from "../src/sim/items/toggle";
import type { AreaDef } from "../src/sim/areas/types";
import { spawnArea } from "../src/sim/areas/area";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { SUPPLY } from "../src/sim/supply/supply";
import { TICK_DT } from "../src/sim/types";
import { addAt, of, rangeSim, runTicks, slotItem, SLOT } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const from = { source: "world", by: -1 };

/** A test gas cloud: `gassed` on the bodies inside it (what P5's gas will be; the bots read its definition). */
const GAS: AreaDef = { id: "test-bot-gas", radius: 3, duration: 20, swell: 0, fade: 0, pool: false, max: 4, apply: { status: "gassed", dose: 1, every: 0.5, z0: 0, z1: 2, who: "all" } };
withTestDefs(AREAS, GAS);

/** A range with the bots thinking, and a bot at (x, 4.5) of team 1 carrying `kit` (no enemy anywhere near). */
function botWith(kit: readonly string[], x = 20.5, rules: Partial<Sim["rules"]> = {}): { sim: Sim; bot: Soldier } {
  const sim = rangeSim({ rules: { botsAi: true, ...rules } });
  const bot = addAt(sim, x, 4.5, { team: 1, isBot: true, name: "medic" });
  for (const id of kit) sim.give(bot.id, id);
  // Its gun back in hand (a give raises what it gives), ready.
  bot.hand = slotItem(bot, SLOT.primary)!.uid;
  bot.drawTimer = 0;
  return { sim, bot };
}

describe("bots use their kit out of a fight", () => {
  test("bleeding, it raises a bandage, stands still and holds Fire through the wrap; then its gun again", () => {
    const { sim, bot } = botWith(["bandage", "medkit"]);
    applyStatus(sim, bot, "bleeding", 2, from);
    const log = runTicks(sim, ticks(3.5));
    expect(of(log, "use")).toEqual([expect.objectContaining({ soldierId: bot.id, item: "bandage" })]);
    expect(statusOf(bot, "bleeding")).toBeUndefined();
    // Not the medkit: the cheaper cure first, the health still high.
    expect(bot.items.find((it) => it.def === "medkit")!.count).toBe(1);
    runTicks(sim, ticks(1));
    expect(held(bot)!.def).toBe("carbine");
  });

  test("hurt (55 hp or less), it opens its medkit and heals", () => {
    const { sim, bot } = botWith(["medkit"]);
    bot.hp = 35;
    const log = runTicks(sim, ticks(5));
    expect(of(log, "use")).toEqual([expect.objectContaining({ item: "medkit" })]);
    runTicks(sim, ticks(6.5));
    expect(bot.hp).toBe(85);
  });

  test("with an enemy in sight it fights instead", () => {
    const { sim, bot } = botWith(["bandage"]);
    addAt(sim, 30.5, 4.5, { team: 0, name: "foe", aim: Math.PI });
    applyStatus(sim, bot, "bleeding", 1, from);
    const log = runTicks(sim, ticks(1.5));
    expect(of(log, "use")).toHaveLength(0);
    expect(of(log, "shot").some((e) => e.soldierId === bot.id)).toBe(true);
  });

  test("near a friend short of rounds, it puts its ammo box down, and the friend is topped up from it", () => {
    const { sim, bot } = botWith(["ammo-box"]);
    const friend = addAt(sim, 22.5, 4.5, { team: 1, name: "friend" });
    slotItem(friend, SLOT.primary)!.reserve = 0;
    const log = runTicks(sim, ticks(3));
    const [box] = sim.world.all(SUPPLY);
    expect(of(log, "deploy")).toEqual([expect.objectContaining({ soldierId: bot.id, item: "ammo-box", kind: "supply" })]);
    expect(box).toBeDefined();
    // The friend walks over to it.
    runTicks(sim, ticks(2), () => new Map([[friend.id, { moveX: Math.sign(box!.x - friend.x), moveY: 0, aimAngle: 0, aimDist: 4, buttons: 0, slot: -1 }]]));
    expect(slotItem(friend, SLOT.primary)!.reserve).toBe(90);
  });

  test("no friend short of rounds, it keeps its box", () => {
    const { sim, bot } = botWith(["ammo-box"]);
    addAt(sim, 22.5, 4.5, { team: 1, name: "friend" });
    expect(of(runTicks(sim, ticks(3)), "deploy")).toHaveLength(0);
    expect(bot.items.find((it) => it.def === "ammo-box")!.count).toBe(1);
  });
});

describe("bots wear their kit", () => {
  test("gassed in a cloud, it pulls its mask on (the gas no longer takes); with the cloud gone, it takes it off", () => {
    const { sim, bot } = botWith(["gas-mask"]);
    // A cloud over the whole range: wherever it patrols, it is in the gas.
    const cloud = spawnArea(sim, GAS, { x: bot.x, y: bot.y, owner: -1, team: -1, item: "world", source: -1 }, { radius: 40 });
    applyStatus(sim, bot, "gassed", 1, from);
    runTicks(sim, ticks(1.5));
    expect(wornIn(bot, 0)!.on).toBe(true);
    expect(applyStatus(sim, bot, "gassed", 1, from)).toBeNull();
    // Still in the cloud, the gas faded: it keeps the mask on.
    runTicks(sim, ticks(4));
    expect(statusAmount(bot, "gassed")).toBe(0);
    expect(wornIn(bot, 0)!.on).toBe(true);
    sim.world.remove(cloud, "removed");
    runTicks(sim, ticks(1.5));
    expect(wornIn(bot, 0)!.on).toBe(false);
  });

  test("a smoke cloud (nothing a mask blocks) does not put the mask on", () => {
    const { sim, bot } = botWith(["gas-mask"]);
    spawnArea(sim, SMOKE_AREA, { x: bot.x, y: bot.y, owner: -1, team: -1, item: "smoke", source: -1 });
    runTicks(sim, ticks(1.5));
    expect(wornIn(bot, 0)!.on).toBe(false);
  });

  /**
   * A bot with `kit` fighting a foe 10 m east of it (spared: god mode), its magazine down to two rounds; run until
   * it is reloading.
   */
  function reloadingInAFight(kit: readonly string[]) {
    const { sim, bot } = botWith(kit, 20.5, { godMode: true });
    const foe = addAt(sim, 30.5, 4.5, { team: 0, name: "foe", aim: Math.PI });
    const still = () => new Map([[foe.id, { moveX: 0, moveY: 0, aimAngle: Math.PI, aimDist: 4, buttons: 0, slot: -1 }]]);
    slotItem(bot, SLOT.primary)!.mag = 2;
    let waited = 0;
    while (!isReloading(bot) && waited++ < ticks(4)) runTicks(sim, 1, still);
    expect(isReloading(bot)).toBe(true);
    return { sim, bot, foe, still };
  }
  /** The reload's events of a log: whether it was broken off, and whether it ended with the magazine in. */
  const reloadOf = (log: ReturnType<typeof runTicks>, id: number) => of(log, "reload").filter((e) => e.soldierId === id).map((e) => e.stage);

  test("B6: in a fight its goggles wait — smoke about does not break off its reload, nor take its hands while its foe is in sight", () => {
    const { sim, bot, foe, still } = reloadingInAFight(["thermal"]);
    // Smoke lands 12 m behind it: thermal goggles are for that, and out of a fight they come down at once.
    spawnArea(sim, SMOKE_AREA, { x: 8.5, y: 4.5, owner: -1, team: -1, item: "smoke", source: -1 });
    const log = runTicks(sim, ticks(4), still);
    expect(of(log, "toggle")).toEqual([]);
    expect(of(log, "busy")).toEqual([]);
    expect(reloadOf(log, bot.id)).not.toContain("cancel");
    expect(slotItem(bot, SLOT.primary)!.mag).toBeGreaterThan(2);
    expect(of(log, "shot").some((e) => e.soldierId === bot.id)).toBe(true);
    expect(wornIn(bot, 1)!.on).toBe(false);
    // The foe gone from its sight (far down the range): now they come down.
    foe.x = 47.5;
    runTicks(sim, ticks(2), still);
    expect(wornIn(bot, 1)!.on).toBe(true);
  });

  test("B6: gassed in a fight, it finishes its reload, then pulls its mask on (what protects it does not wait for the fight to end)", () => {
    const { sim, bot, still } = reloadingInAFight(["gas-mask"]);
    spawnArea(sim, GAS, { x: bot.x, y: bot.y, owner: -1, team: -1, item: "world", source: -1 }, { radius: 40 });
    applyStatus(sim, bot, "gassed", 1, from);
    const log = runTicks(sim, ticks(5), still);
    expect(reloadOf(log, bot.id)).not.toContain("cancel");
    // Its hands went to the mask only once the magazine was in.
    const done = of(log, "reload").find((e) => e.soldierId === bot.id && e.stage === "done");
    const masking = of(log, "busy").find((e) => e.soldierId === bot.id && e.state === "start");
    expect([done !== undefined, masking !== undefined]).toEqual([true, true]);
    expect(masking!.at).toBeGreaterThanOrEqual(done!.at);
    expect(of(log, "toggle").some((e) => e.soldierId === bot.id && e.on)).toBe(true);
    expect(wornIn(bot, 0)!.on).toBe(true);
  });

  test("at night its goggles come down and its flashlight stays off; by day they go up and nothing lights", () => {
    const { sim, bot } = botWith(["night-vision"], 20.5, { botFlashlights: true });
    runTicks(sim, ticks(1));
    expect(wornIn(bot, 1)!.on).toBe(true);
    expect(bot.flashlight).toBe(false);
    // A bot without goggles lights its way at night, as ever.
    const other = addAt(sim, 30.5, 2.5, { team: 1, isBot: true, name: "lamp" });
    runTicks(sim, ticks(0.5));
    expect(other.flashlight).toBe(true);
    sim.rules = { ...sim.rules, botFlashlights: false };
    runTicks(sim, ticks(1));
    expect(wornIn(bot, 1)!.on).toBe(false);
    expect(bot.flashlight).toBe(false);
  });
});
