/**
 * A new round of Strike (sim/strike/reset.ts): nothing round-scoped survives the round before; a survivor keeps what
 * it carries — reloaded — and its armour, whoever died gets its side's pistol and a knife; everyone is whole, at its
 * side's spawns, standing by; after the half's swap nobody keeps anything.
 */
import { describe, expect, test } from "bun:test";
import { BOMB_ITEM } from "../src/sim/content/strike-bomb";
import { AREA, startArea } from "../src/sim/areas/area";
import { BUTTON } from "../src/sim/command";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus, statusAmount } from "../src/sim/damage/status";
import { PICKUP } from "../src/sim/drops";
import { held } from "../src/sim/items/inventory";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import type { Sim } from "../src/sim/sim";
import { createBotBrain, type Soldier } from "../src/sim/state";
import { BOMB_KIND } from "../src/sim/strike/bomb-types";
import { buy } from "../src/sim/strike/buy";
import { STANDBY } from "../src/sim/strike/reset";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { kindOf } from "../src/sim/world/kinds";
import { blow } from "./damage-fixtures";
import { arm, cmd, of, runTicks } from "./sim-fixtures";
import { goLive, kill, QUICK, sides, strike, strikeSim, ticks, until, winRound } from "./strike-fixtures";

/** What `s` carries, by id (a stack: with its count) — not the round's bomb: an attacker's at the dice's pick, it is no kit (tests/sim-strike-bomb*.test.ts). */
/** What `s` carries, the bomb and the flashlight on everyone's shoulder (tests/flashlight-item.test.ts) left out. */
const carries = (s: Soldier): string[] => s.items.filter((it) => it.def !== BOMB_ITEM.id && it.def !== "flashlight").map((it) => (it.count === 1 ? it.def : `${it.def}×${it.count}`));

/** A match with two a side, rich, in the first round's freeze. */
function scene(options = QUICK): { sim: Sim; a0: Soldier; a1: Soldier; b0: Soldier; b1: Soldier } {
  const sim = strikeSim(options);
  const [[a0, a1], [b0, b1]] = sides(sim, 2);
  for (const s of sim.state.soldiers) s.money = 16000;
  return { sim, a0: a0!, a1: a1!, b0: b0!, b1: b1! };
}

describe("what the round before left in the world", () => {
  test("goes: the smoke, the grenade in flight, the dead's guns lying about — everything round-scoped", () => {
    const { sim, a0, a1, b0, b1 } = scene();
    buy(sim, strike(sim), b0, "m4a4");
    goLive(sim);
    startArea(sim, "smoke", { x: 10.5, y: 5.5, owner: a0.id, team: a0.team, item: "smoke", source: -1 });
    // b0 dies with its rifle in hand: it lies loose. a1 has an HE in the air as the round is won.
    kill(sim, b0, a0);
    arm(sim, a1, "he");
    runTicks(sim, ticks(0.5), (i) => new Map([[a1.id, cmd({ aimAngle: 0, aimDist: 14, buttons: i < ticks(0.4) ? BUTTON.Fire : 0 })]]));
    kill(sim, b1, a0);
    runTicks(sim, 1);
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Over);
    expect([sim.world.all(AREA).length, sim.world.all(PROJECTILE).length, sim.world.all(PICKUP).map((p) => p.item.def).sort()]).toEqual([1, 1, ["m4a4", "usp-s"]]);
    const log = until(sim, STRIKE_PHASE.Freeze);
    // (The new round's own bomb, handed out in its freeze, is all there is.)
    expect(sim.state.entities.filter((e) => kindOf(e).roundScoped && e.kind !== BOMB_KIND).map((e) => e.kind)).toEqual([]);
    expect([sim.world.all(AREA).length, sim.world.all(PROJECTILE).length, sim.world.all(PICKUP).length]).toEqual([0, 0, 0]);
    expect(of(log, "explode")).toEqual([]);
    expect(of(log, "smokeEnd").length).toBe(1);
    // What each team knew of the other is forgotten.
    expect(sim.state.sightings).toEqual([]);
  });
});

describe("who lived, who died", () => {
  test("a survivor keeps what it carries, every round back in its guns, its armour as the round left it and its helmet; it is whole again", () => {
    const { sim, a0, a1, b0, b1 } = scene({ ...QUICK, buyTime: 0 });
    for (const id of ["ak47", "kevlar-helmet", "flash", "flash", "smoke"]) expect(buy(sim, strike(sim), a0, id)).toBe("");
    goLive(sim);
    // It fires a few rounds, throws its smoke, and takes a blow.
    runTicks(sim, ticks(1), (i) => new Map([[a0.id, cmd({ aimAngle: Math.PI / 2, buttons: i > 5 && i < 30 ? BUTTON.Fire : 0 })]]));
    const rifle = a0.items.find((it) => it.def === "ak47")!;
    expect(rifle.mag).toBeLessThan(30);
    a0.items.find((it) => it.def === "smoke")!.count = 0;
    applyDamage(sim, a0.id, blow({ damage: 30, attackerId: b0.id }));
    applyStatus(sim, a0, "bleeding", 1, { source: "knife", by: b0.id });
    expect([a0.hp, a0.armour, statusAmount(a0, "bleeding")]).toEqual([85, 85, 1]);
    a0.crouch = 1;
    const uid = rifle.uid;
    kill(sim, a1, b0);
    winRound(sim, 0);
    until(sim, STRIKE_PHASE.Freeze);
    expect(carries(a0)).toEqual(["ak47", "glock-18", "knife", "flash×2"]);
    const kept = a0.items.find((it) => it.def === "ak47")!;
    expect([kept.uid, kept.mag, kept.reserve, held(a0)?.def]).toEqual([uid, 30, 90, "ak47"]);
    expect([a0.hp, a0.armour, a0.helmet, a0.alive, a0.crouch, statusAmount(a0, "bleeding"), statusAmount(a0, STANDBY)]).toEqual([100, 85, true, true, 0, 0, 1]);
    expect([a0.reloadStage, a0.fireCooldown, a0.spread, a0.recoil, a0.grenadeHold, a0.bought]).toEqual(["idle", 0, 0, 0, 0, []]);
    // Its side's spawn: the point it had.
    expect([a0.x, a0.y]).toEqual([2.5, 2.5]);
    // Whoever died: its side's pistol and a knife, no armour, alive.
    for (const s of [a1, b0, b1]) expect([s.alive, s.hp, s.armour, s.helmet]).toEqual([true, 100, 0, false]);
    expect([carries(a1), carries(b0), carries(b1)]).toEqual([
      ["glock-18", "knife"],
      ["usp-s", "knife"],
      ["usp-s", "knife"],
    ]);
  });

  test("a gun taken off the floor is the survivor's to keep; what the dead had bought is gone with them", () => {
    const { sim, a0, b0, b1 } = scene();
    buy(sim, strike(sim), b0, "awp");
    buy(sim, strike(sim), b1, "kevlar-helmet");
    buy(sim, strike(sim), b1, "he");
    goLive(sim);
    // b0 falls where a0 stands: its AWP comes down by it, and a0 walks over it.
    b0.x = a0.x + 1;
    b0.y = a0.y;
    kill(sim, b0, a0);
    kill(sim, b1, a0);
    runTicks(sim, ticks(1));
    const awp = sim.world.all(PICKUP).find((p) => p.item.def === "awp")!;
    a0.x = awp.x;
    a0.y = awp.y;
    runTicks(sim, 2);
    expect(carries(a0)).toEqual(["awp", "glock-18", "knife"]);
    until(sim, STRIKE_PHASE.Freeze);
    expect(carries(a0)).toEqual(["awp", "glock-18", "knife"]);
    expect([carries(b1), b1.armour, b1.helmet, b1.bought]).toEqual([["usp-s", "knife"], 0, false, []]);
  });

  test("after the half's swap nobody keeps anything: its new side's pistol, no armour, the start money", () => {
    const { sim, a0, b0 } = scene({ ...QUICK, scoreLimit: 2 });
    buy(sim, strike(sim), a0, "ak47");
    buy(sim, strike(sim), a0, "kevlar-helmet");
    goLive(sim);
    kill(sim, b0, a0);
    winRound(sim, 0);
    until(sim, STRIKE_PHASE.Freeze);
    expect(strike(sim).half).toBe(2);
    expect([carries(a0), a0.armour, a0.helmet, a0.money, a0.alive]).toEqual([["usp-s", "knife"], 0, false, 800, true]);
    expect([carries(b0), b0.money]).toEqual([["glock-18", "knife"], 800]);
  });

  test("the bots think afresh; everyone alive at a round's start is there, each on a spot of its own", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 0.5 }, { rules: { botsAi: true } });
    sides(sim, 5, true);
    for (let round = 0; round < 3; round++) {
      until(sim, STRIKE_PHASE.Live);
      runTicks(sim, ticks(2));
      winRound(sim, round % 2);
      until(sim, STRIKE_PHASE.Freeze);
      const all = sim.state.soldiers;
      expect(all.map((s) => s.alive)).toEqual(all.map(() => true));
      expect(new Set(all.map((s) => `${s.x},${s.y}`)).size).toBe(10);
      for (const s of all) expect([s.x === (s.team === 0 ? 2.5 : 31.5), s.bot]).toEqual([true, createBotBrain()]);
    }
  });
});
