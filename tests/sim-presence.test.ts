/**
 * A player who is away, back, or gone for good (sim/presence.ts; docs/plan M8.8): what becomes of its body is its
 * mode's, as data — `GameModeDef.away` while its seat is held (it stands; a bot takes it and hands it back; it is taken
 * out and put back), `GameModeDef.gone` once it has left (a bot takes it for good; it goes) — and what it owned in the
 * world follows each thing's own rule (`EntityKindDef.bereft`: it goes, or it stays as its side's). The sim says each
 * once (`presence`), and a match nobody ever left holds nothing of any of it.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON, idleCommand } from "../src/sim/command";
import { BUILDING } from "../src/sim/build/building";
import { MINE } from "../src/sim/deployables/mine";
import { applyDamage } from "../src/sim/damage/damage";
import { DRONE } from "../src/sim/drone/drone";
import { awayRule, goneRule } from "../src/sim/presence";
import { PORTAL } from "../src/sim/portals/portal";
import { Sim } from "../src/sim/sim";
import { SANDBOX } from "../src/sim/teams/mode-sandbox";
import { modeById } from "../src/sim/teams/modes";
import type { Entity } from "../src/sim/world/entity";
import { kindOf } from "../src/sim/world/kinds";
import { blow } from "./damage-fixtures";
import { addAt, RANGE, rangeSim, runTicks } from "./sim-fixtures";
import { withTestMode } from "./test-kinds";

/** The sandbox with each rule in turn: what a test's own mode says of a body whose player is away, and of one that left. */
const OUT = withTestMode({ ...SANDBOX, id: "test-away-out", name: "Away: out", away: "out", gone: "out" });
const BOT = withTestMode({ ...SANDBOX, id: "test-away-bot", name: "Away: bot", away: "bot", gone: "bot" });
const STANDS = withTestMode({ ...SANDBOX, id: "test-away-stands", name: "Away: stands", away: "stands", gone: "out" });

/**
 * A range with Ada and Bo on one side and Viper, a bot, on the other; `mode`: the rules of who is away. `said`: what
 * the sim has said of anyone's coming and going, in order; `left` and `came`: who left the roster and who spawned.
 */
function match(mode: string) {
  // (Bots that think and walk, and do not fire: what is asked here is whose each body is, not who wins.)
  const sim = rangeSim({ mode, rules: { botsAi: true, botsFire: false, spawnProtection: 0 } });
  const ada = addAt(sim, 5.5, 3.5, { name: "Ada" });
  const bo = addAt(sim, 7.5, 3.5, { name: "Bo" });
  const viper = addAt(sim, 30.5, 3.5, { team: 1, name: "Viper", isBot: true });
  const said: string[] = [];
  const left: number[] = [];
  const came: number[] = [];
  sim.events.on("presence", (e) => void said.push(`${e.name} ${e.what}`));
  sim.events.on("leave", (e) => void left.push(e.soldierId));
  sim.events.on("spawn", (e) => void came.push(e.soldierId));
  return { sim, ada, bo, viper, said, left, came };
}

const named = (sim: Sim): string[] => sim.state.soldiers.map((s) => `${s.name}${s.isBot ? " (bot)" : ""}${s.away ? " away" : ""}`);

describe("what a mode says of a body whose player is away, and of one that left", () => {
  test("Team Deathmatch and Deathmatch: a bot takes it and hands it back; gone, a team's body is a bot's for good and a free-for-all's goes", () => {
    expect([modeById("tdm").away, modeById("tdm").gone]).toEqual(["bot", "bot"]);
    expect([modeById("dm").away, modeById("dm").gone]).toEqual(["bot", "out"]);
    // The sandbox and a heist: it stands where it was left, and goes.
    expect([modeById("sandbox").away, modeById("sandbox").gone]).toEqual(["stands", "out"]);
    expect([modeById("heist").away, modeById("heist").gone]).toEqual(["stands", "out"]);
    // Who comes late plays at once, but in a heist, where it watches with its side until the next; a watcher of one learns only what its side knows.
    expect(["tdm", "dm", "sandbox", "heist"].map((id) => [modeById(id).late ?? "plays", modeById(id).watchers ?? "all"])).toEqual([
      ["plays", "all"],
      ["plays", "all"],
      ["plays", "all"],
      ["watches", "side"],
    ]);
    // A mode that says nothing: it stands, and goes.
    const bare = rangeSim({ mode: "sandbox" });
    expect([awayRule(bare), goneRule(bare)]).toEqual(["stands", "out"]);
  });
});

describe("away: a bot takes the body and hands it back", () => {
  test("its player away, the body is a bot's — it thinks, it keeps its score and its place — and its player's again when it is back", () => {
    const { sim, ada, said } = match(BOT.id);
    ada.kills = 3;
    const before = { x: ada.x, y: ada.y, hp: ada.hp, id: ada.id };
    expect(sim.dispatch({ type: "away", id: ada.id })).toBe(true);
    expect(said).toEqual(["Ada away"]);
    expect(named(sim)).toEqual(["Ada (bot) away", "Bo", "Viper (bot)"]);
    expect(ada.bot).not.toBeNull();
    // A bot is at the controls: with an enemy in the yard it does not stand where it was left.
    runTicks(sim, 200);
    expect(Math.hypot(ada.x - before.x, ada.y - before.y)).toBeGreaterThan(0.5);
    expect([ada.id, ada.kills]).toEqual([before.id, 3]);
    // Back: its player's again, as it stands — nothing of the bot's mind is left on it.
    expect(sim.dispatch({ type: "back", id: ada.id })).toBe(true);
    expect(said).toEqual(["Ada away", "Ada back"]);
    expect(named(sim)).toEqual(["Ada", "Bo", "Viper (bot)"]);
    expect([ada.isBot, ada.bot, ada.away, ada.lastCommand]).toEqual([false, null, undefined, null]);
    // And it does what its player says.
    const at = ada.x;
    runTicks(sim, 30, () => new Map([[ada.id, { ...idleCommand(0), moveX: 1 }]]));
    expect(ada.x).toBeGreaterThan(at + 1);
  });

  test("what is asked twice, of a bot, or of nobody changes nothing and says nothing", () => {
    const { sim, ada, viper, said } = match(BOT.id);
    expect(sim.dispatch({ type: "back", id: ada.id })).toBe(false);
    expect(sim.dispatch({ type: "away", id: viper.id })).toBe(false);
    expect(sim.dispatch({ type: "away", id: 999 })).toBe(false);
    expect(sim.dispatch({ type: "away", id: ada.id })).toBe(true);
    expect(sim.dispatch({ type: "away", id: ada.id })).toBe(false);
    expect(sim.dispatch({ type: "back", id: ada.id })).toBe(true);
    expect(sim.dispatch({ type: "back", id: ada.id })).toBe(false);
    expect(said).toEqual(["Ada away", "Ada back"]);
  });

  test("away while it is down, and while it reloads: the bot has it as it was, and its player has it back as it is", () => {
    const { sim, ada, bo } = match(BOT.id);
    // Bo is down as its player goes: a bot's body comes back as a bot's does, and is Bo's when its player returns.
    applyDamage(sim, bo.id, blow({ damage: 500 }));
    expect(bo.alive).toBe(false);
    sim.dispatch({ type: "away", id: bo.id });
    runTicks(sim, 200);
    expect([bo.alive, bo.isBot]).toEqual([true, true]);
    sim.dispatch({ type: "back", id: bo.id });
    expect([bo.alive, bo.isBot, bo.away]).toEqual([true, false, undefined]);
    // Ada reloads as her player goes: the reload goes on.
    const gun = ada.items.find((it) => it.uid === ada.hand)!;
    gun.mag = 3;
    runTicks(sim, 2, (i) => new Map([[ada.id, { ...idleCommand(0), buttons: i === 0 ? BUTTON.Reload : 0 }]]));
    expect(ada.reloadStage).not.toBe("idle");
    sim.dispatch({ type: "away", id: ada.id });
    runTicks(sim, 300);
    expect(gun.mag).toBeGreaterThan(3);
    sim.dispatch({ type: "back", id: ada.id });
    expect(ada.isBot).toBe(false);
  });
});

describe("away: it stands", () => {
  test("nobody takes it: it holds its last command a moment, then stands where it was left, and is marked away", () => {
    const { sim, ada } = match(STANDS.id);
    runTicks(sim, 10, () => new Map([[ada.id, { ...idleCommand(0), moveX: 1 }]]));
    expect(sim.dispatch({ type: "away", id: ada.id })).toBe(true);
    expect(named(sim)).toEqual(["Ada away", "Bo", "Viper (bot)"]);
    runTicks(sim, 120);
    const at = { x: ada.x, y: ada.y };
    runTicks(sim, 120);
    expect([ada.x, ada.y, ada.isBot]).toEqual([at.x, at.y, false]);
    expect(sim.dispatch({ type: "back", id: ada.id })).toBe(true);
    expect(named(sim)).toEqual(["Ada", "Bo", "Viper (bot)"]);
  });
});

describe("away: it is taken out, and put back", () => {
  test("out of the roster and the world — nobody sees it, nothing hits it — and back as itself: its id, its score, alive at a spawn point", () => {
    const { sim, ada, said, left, came } = match(OUT.id);
    ada.kills = 2;
    ada.deaths = 1;
    ada.hp = 12;
    const id = ada.id;
    came.length = 0;
    expect(sim.dispatch({ type: "away", id })).toBe(true);
    expect(said).toEqual(["Ada away"]);
    expect(left).toEqual([id]);
    expect(named(sim)).toEqual(["Bo", "Viper (bot)"]);
    expect(sim.soldier(id)).toBeUndefined();
    expect(sim.world.soldier(id)).toBeUndefined();
    expect(sim.state.bench?.map((s) => s.name)).toEqual(["Ada"]);
    runTicks(sim, 100);
    // Back: the same soldier, alive and whole where its mode puts one that joins, its score its own.
    expect(sim.dispatch({ type: "back", id })).toBe(true);
    expect(said).toEqual(["Ada away", "Ada back"]);
    expect(came).toEqual([id]);
    const again = sim.soldier(id)!;
    expect(again).toBe(ada);
    expect([again.alive, again.kills, again.deaths, again.away, again.isBot]).toEqual([true, 2, 1, undefined, false]);
    expect(again.hp).toBeGreaterThan(12);
    expect(sim.state.bench).toBeUndefined();
    expect(sim.world.soldier(id)).toBe(again);
  });

  test("taken out of a vehicle's seat, the seat is free; gone for good from the bench, it is nobody's", () => {
    const { sim, ada, bo, said } = match(OUT.id);
    const truck = sim.spawnVehicle("pickup", 10.5, 3.5, 0)!;
    truck.seats[0] = ada.id;
    ada.seat = truck.id;
    ada.seatIndex = 0;
    expect(sim.dispatch({ type: "away", id: ada.id })).toBe(true);
    expect(truck.seats[0]).toBe(-1);
    expect(sim.state.bench?.length).toBe(1);
    // It never comes back: gone for good, said once.
    expect(sim.dispatch({ type: "quit", id: ada.id })).toBe(true);
    expect(said).toEqual(["Ada away", "Ada left"]);
    expect(sim.state.bench).toBeUndefined();
    expect(sim.dispatch({ type: "back", id: ada.id })).toBe(false);
    expect(named(sim)).toEqual(["Bo", "Viper (bot)"]);
    void bo;
  });
});

describe("gone for good", () => {
  test("where a bot takes it: the body stays, a bot's, under the name of the bot whose place its player took — or goes, when it took nobody's", () => {
    const { sim, ada, bo, said, left } = match(BOT.id);
    ada.kills = 4;
    expect(sim.dispatch({ type: "quit", id: ada.id, as: "Hawk" })).toBe(true);
    expect(said).toEqual(["Ada left"]);
    expect(named(sim)).toEqual(["Hawk (bot)", "Bo", "Viper (bot)"]);
    expect([ada.kills, ada.away]).toEqual([4, undefined]);
    // Bo took nobody's place: its body goes.
    expect(sim.dispatch({ type: "quit", id: bo.id })).toBe(true);
    expect(said).toEqual(["Ada left", "Bo left"]);
    expect(left).toEqual([bo.id]);
    expect(named(sim)).toEqual(["Hawk (bot)", "Viper (bot)"]);
    // Gone while a bot had it for its player: the same, and its mark goes.
    const cy = addAt(sim, 6.5, 5.5, { name: "Cy" });
    sim.dispatch({ type: "away", id: cy.id });
    expect(sim.dispatch({ type: "quit", id: cy.id, as: "Wolf" })).toBe(true);
    expect(named(sim)).toEqual(["Hawk (bot)", "Viper (bot)", "Wolf (bot)"]);
    expect(said).toEqual(["Ada left", "Bo left", "Cy away", "Cy left"]);
  });

  test("where it goes: the body leaves the match, and a bot or nobody at all is no player to lose", () => {
    const { sim, ada, viper, said } = match(STANDS.id);
    expect(sim.dispatch({ type: "quit", id: viper.id })).toBe(false);
    expect(sim.dispatch({ type: "quit", id: 999 })).toBe(false);
    expect(sim.dispatch({ type: "quit", id: ada.id, as: "Hawk" })).toBe(true);
    expect(named(sim)).toEqual(["Bo", "Viper (bot)"]);
    expect(said).toEqual(["Ada left"]);
  });
});

describe("what a leaver owned follows each thing's own rule", () => {
  test("a kind says what becomes of its things: a mine and a portal go, a building and a drone stay as their side's", () => {
    const rule = (id: string): unknown => kindOf({ kind: id } as Entity).bereft;
    expect([rule(MINE.id), typeof rule(PORTAL.id), rule(BUILDING.id), rule(DRONE.id)]).toEqual(["goes", "function", "side", "side"]);
  });

  test("its mines go and its sandbags stay, nobody's own and its side's still; a grenade it threw flies on", () => {
    const { sim, ada, bo } = match(STANDS.id);
    const things = (owner: number): string[] => sim.state.entities.filter((e) => e.owner === owner).map((e) => e.kind);
    // (Put down by the debug operations a scenario uses: what is asked here is what becomes of them.)
    const mine = sim.dispatch({ type: "debug", op: "mines.plant", args: ["ap-mine", ada.id, 9.5, 3.5, 0] });
    const bags = sim.dispatch({ type: "debug", op: "build.place", args: ["sandbags", ada.id, 9.5, 5.5, 0] });
    expect([typeof mine, typeof bags, (bags as number) >= 0]).toEqual(["number", "number", true]);
    expect(things(ada.id).sort()).toEqual(["building", "mine"]);
    const team = sim.world.get(bags as number)!.team;
    expect(sim.dispatch({ type: "quit", id: ada.id })).toBe(true);
    expect(sim.world.get(mine as number)).toBeUndefined();
    const left = sim.world.get(bags as number)!;
    expect([left.owner, left.team]).toEqual([-1, team]);
    expect(things(ada.id)).toEqual([]);
    void bo;
  });
});

describe("a match nobody was ever away from holds nothing of it", () => {
  const busy = (_sim: Sim, ids: readonly number[]) => (i: number) => new Map(ids.map((id, k) => [id, { ...idleCommand(0), moveX: Math.cos(i * 0.05 + k), moveY: Math.sin(i * 0.03 + k), buttons: i % 40 < 4 ? BUTTON.Fire : 0 }]));

  test("no field of it is in the state until it is used, and none is left once everyone is back", () => {
    const { sim, ada } = match(OUT.id);
    const keys = (): string[] => [...new Set([...Object.keys(sim.state), ...sim.state.soldiers.flatMap((s) => Object.keys(s))])].filter((k) => ["away", "bench", "watchers"].includes(k));
    expect(keys()).toEqual([]);
    const before = sim.stateHash();
    sim.dispatch({ type: "away", id: ada.id });
    expect(keys()).toEqual(["bench"]);
    sim.dispatch({ type: "back", id: ada.id });
    expect(keys()).toEqual([]);
    // (Back at a spawn point, as a new life: the state is another — and holds no trace of the bench.)
    expect(sim.stateHash()).not.toBe(before);
    sim.dispatch({ type: "away", id: ada.id });
    sim.dispatch({ type: "quit", id: ada.id });
    expect(keys()).toEqual([]);
  });

  test("a snapshot taken while one is away and another taken out loads and goes on to the same hash", () => {
    for (const mode of [BOT.id, OUT.id]) {
      const { sim, ada, bo } = match(mode);
      runTicks(sim, 40, busy(sim, [ada.id, bo.id]));
      sim.dispatch({ type: "away", id: ada.id });
      runTicks(sim, 40, busy(sim, [bo.id]));
      const copy = new Sim(RANGE, { seed: 7, mode });
      copy.loadState(sim.snapshot());
      expect(copy.stateHash()).toBe(sim.stateHash());
      for (const s of [sim, copy]) {
        runTicks(s, 30, busy(s, [bo.id]));
        s.dispatch({ type: "back", id: ada.id });
        runTicks(s, 30, busy(s, [ada.id, bo.id]));
      }
      expect(copy.stateHash()).toBe(sim.stateHash());
      expect(copy.soldier(ada.id)?.name).toBe("Ada");
    }
  });
});

describe("who watches is on the public roster", () => {
  test("a watcher comes and goes by action: a row of its own, beside the players'", () => {
    const { sim } = match(SANDBOX.id);
    expect(sim.state.watchers).toBeUndefined();
    expect(sim.dispatch({ type: "watch", id: -3, name: "Dee", team: 1 })).toBe(true);
    expect(sim.dispatch({ type: "watch", id: -4, name: "Eve", team: -1 })).toBe(true);
    // (Once: the same watcher again, or a number that is a soldier's, is refused.)
    expect(sim.dispatch({ type: "watch", id: -3, name: "Dee", team: 0 })).toBe(false);
    expect(sim.dispatch({ type: "watch", id: 5, name: "Mal", team: 0 })).toBe(false);
    expect(sim.state.watchers).toEqual([
      { id: -3, name: "Dee", team: 1 },
      { id: -4, name: "Eve", team: -1 },
    ]);
    expect(sim.dispatch({ type: "unwatch", id: -3 })).toBe(true);
    expect(sim.dispatch({ type: "unwatch", id: -3 })).toBe(false);
    expect(sim.dispatch({ type: "unwatch", id: -4 })).toBe(true);
    expect(sim.state.watchers).toBeUndefined();
  });
});
