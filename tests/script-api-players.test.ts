/**
 * The API's players (M10 SC3, layers 1 and 3: src/script/guest/players.ts over src/script/host/natives/soldiers.ts):
 * reading a soldier, setting what may be set, every act on one, its tuning — read where the sim reads the same of a
 * status or a body —, and the queries. Each probe runs inside the tick (a timer), as a script's code does.
 */
import { describe, expect, test } from "bun:test";
import { statusMod } from "../src/sim/damage/status";
import { hpMax } from "../src/sim/scripts/tune";
import type { Sim } from "../src/sim/sim";
import { hostedMatch, run, source } from "./script-host-fixtures";

const RECIPE = { mode: "tdm", map: "dust-yard", bots: [2, 2], seed: 0x9a1, options: { rules: { botsAi: false } } } as const;

/** Host `body` (JS using the API, with `a` and `b` the first two players and `out` a record it fills) run as a timer at the match's second tick; the record. */
async function probe(body: string, after = 2): Promise<{ out: Record<string, unknown>; sim: Sim }> {
  const code = `import * as s from "scrim"; const { players, player, world, store } = s;
    s.after(${after} / 64, () => { const all = players.all(); const a = all[0], b = all[all.length - 1]; const out = {}; ${body}; store.set("out", out); });`;
  const h = await hostedMatch(RECIPE, [source("probe", code)]);
  run(h.sim, after + 1);
  const errors = h.lines().filter((l) => l.includes(" error: "));
  if (errors.length > 0) throw new Error(errors.join("\n"));
  return { out: h.sim.state.scripts!.bags.probe!.data.out as Record<string, unknown>, sim: h.sim };
}

describe("a player", () => {
  test("reads as the sim has it", async () => {
    const { out, sim } = await probe(`out.ids = all.map((p) => p.id); const p = a;
      Object.assign(out, { name: p.name, team: p.team, isBot: p.isBot, alive: p.alive, hp: p.hp, hpMax: p.hpMax, x: p.x, y: p.y, held: p.held, exists: p.exists, gone: s.player(9999) });`);
    const s = sim.state.soldiers[0]!;
    expect(out.ids).toEqual(sim.state.soldiers.map((x) => x.id));
    expect(out).toMatchObject({ name: s.name, team: s.team, isBot: true, alive: true, hp: s.hp, hpMax: hpMax(s), exists: true, gone: null });
    expect(typeof out.held).toBe("string");
  });

  test("its values are set: hp (held to its most; 0 kills it), armour, money, kills, aim", async () => {
    const { out, sim } = await probe(`a.hp = 40; out.hp = a.hp; a.hp = 1e6; out.top = a.hp; a.armour = 55; a.money = 1234; a.kills = 7; a.aim = 1.25; b.hp = 0; out.bAlive = b.alive;`);
    const [s, t] = [sim.state.soldiers[0]!, sim.state.soldiers.at(-1)!];
    expect(out).toEqual({ hp: 40, top: hpMax(s), bAlive: false });
    expect([s.armour, s.money, s.kills, s.aim]).toEqual([55, 1234, 7, 1.25]);
    expect(t.alive).toBe(false);
  });

  test("every act: heal, damage, kill and respawn, teleport, give, take, strip, refill, ammo, freeze, status, resize, team, skin", async () => {
    const { out, sim } = await probe(`
      a.protection = 0; b.protection = 0; a.hp = 50; out.healed = a.heal(20); out.hurt = a.damage(10);
      out.killed = b.kill(a.id); out.bDead = !b.alive; out.respawned = b.respawn(); out.bBack = b.alive;
      out.tp = a.teleport(10.5, 8.5); out.at = [a.x, a.y];
      out.gave = a.give("deagle"); out.has = a.has("deagle"); out.held = a.held;
      out.took = a.take("deagle"); out.hasAfter = a.has("deagle");
      a.strip(["knife"]); out.kit = a.items().map((i) => i.item);
      a.give("ak47"); out.ammo = a.ammo("ak47", 3, 9); out.loaded = a.items().find((i) => i.item === "ak47");
      b.protection = 0; b.freeze(2); out.burning = b.status("burning", 1, 1);
      out.resized = a.resize(0.6); out.radius = a.radius;
      out.moved = b.setTeam(a.team); out.bTeam = b.team; a.skin = 1; out.skin = a.skin;
      out.nope = [a.give("no-such-item"), a.take("no-such-item"), a.setTeam(99)];`);
    expect(out).toMatchObject({ healed: 20, hurt: 10, killed: true, bDead: true, respawned: true, bBack: true, tp: true, at: [10.5, 8.5], gave: true, has: true, held: "deagle", took: true, hasAfter: false, kit: ["knife"], ammo: true, burning: true, resized: true, radius: 0.6, moved: true, skin: 1, nope: [false, false, false] });
    expect((out.loaded as { mag: number; reserve: number }).mag).toBe(3);
    expect((out.loaded as { mag: number; reserve: number }).reserve).toBe(9);
    const b = sim.state.soldiers.at(-1)!;
    expect(b.team).toBe(sim.state.soldiers[0]!.team);
    expect(b.status.map((i) => i.id).sort()).toEqual(["burning", "standby"]);
    // Frozen: its top speed is none.
    expect(statusMod(b, "speed")).toBe(0);
  });

  test("its tuning is read where the sim reads a status's mods and a body's hit points; damage dealt and taken scale blows; hidden is cloaked", async () => {
    const { out, sim } = await probe(`
      out.tuned = a.tune({ speed: 2, fireRate: 3, reload: 2, accuracy: 0.5, hpMax: 250, dealt: 2, hide: 4, stealth: 0.8 });
      a.protection = 0; b.protection = 0; b.tune({ taken: 0.5 }); a.heal(1000); out.hp = a.hp;
      b.hp = 100; out.dealt = b.damage(20, a.id, "fire");
      out.tuning = a.tuning(); a.tune({ fireRate: null }); out.after = a.tuning().fireRate === undefined;
      out.bad = (() => { try { a.tune({ flying: 1 }); return "taken"; } catch (e) { return String(e.message); } })();`);
    expect(out).toMatchObject({ tuned: true, hp: 250, after: true });
    expect(out.dealt).toBe(20);
    expect(out.bad).toContain(`no "flying"`);
    const a = sim.state.soldiers[0]!;
    expect(a.tune).toEqual({ speed: 2, reload: 2, accuracy: 0.5, hp: 250, dealt: 2, cloak: 4, stealth: 0.8 });
    expect([statusMod(a, "speed"), statusMod(a, "reload"), statusMod(a, "accuracy"), hpMax(a)]).toEqual([2, 2, 0.5, 250]);
    run(sim, 1);
    expect([a.cloak, a.stealth]).toEqual([4, 0.8]);
  });
});

describe("the players", () => {
  test("queries: all, alive, of a team, near (nearest first), named, count; and who sees whom", async () => {
    const { out, sim } = await probe(`
      out.alive = players.alive().length; b.kill(); out.aliveAfter = players.alive().length; out.aliveTeam = players.alive(a.team).map((p) => p.id);
      out.team = players.ofTeam(a.team).map((p) => p.id); out.bots = players.count({ bots: true });
      a.teleport(5, 5); out.near = players.near(5, 5, 0.5).map((p) => p.id);
      out.named = players.named(a.name.toUpperCase())?.id; out.nobody = players.named("nobody");
      out.sees = all[1].sees(a);`);
    const st = sim.state.soldiers;
    const team = st[0]!.team;
    expect(out).toMatchObject({ alive: 4, aliveAfter: 3, bots: 4, near: [st[0]!.id], named: st[0]!.id, nobody: null });
    expect(out.team).toEqual(st.filter((s) => s.team === team).map((s) => s.id));
    expect(out.aliveTeam).toEqual(st.filter((s) => s.team === team && s.alive).map((s) => s.id));
    expect(typeof out.sees).toBe("boolean");
  });
});
