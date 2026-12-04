/**
 * Shardfall (examples/shardfall on the mode of sim/teams/mode-shardfall.ts): its data is whole — ten heroes in four
 * roles, each an innate and four abilities with a glyph, a shop whose every item has one — its script runs a bot
 * match end to end (heroes picked, items bought, abilities cast, rounds won) without a word of error, every hero's
 * every ability casts, and the HUD's models read what the script shows.
 */
import { describe, expect, test } from "bun:test";
import { customGameScripts } from "../src/custom-games/catalog";
import { HEROES, ROLES, SHOP_ITEMS } from "../src/sim/content/shardfall";
import { hasGlyph } from "../src/ui/shardfall/icons";
import { barModel, heroesOf, kitOf, selectModel, sfOf, shopModel } from "../src/ui/shardfall/model";
import { hostedMatch, run, type Hosted } from "./script-host-fixtures";

const SECOND = 64;
const errors = (h: Hosted) => h.reports.filter((r) => r.level !== "info").map((r) => `${r.tick} ${r.level}: ${r.text}`);
const match = (ai: boolean) =>
  hostedMatch({ mode: "shardfall", map: "meridian", seed: 7, bots: [5, 5], options: { rules: { botsAi: ai } } } as never, customGameScripts("shardfall"));
/** A match with a person in it (soldier "Ada", team 0) and four bots beside her. */
const withPerson = (mode = "shardfall", bots = [4, 5]) =>
  hostedMatch({ mode, map: "meridian", seed: 7, bots, options: { rules: { botsAi: false }, players: [{ name: "Ada", team: 0 }] } } as never, customGameScripts(mode));
const op = (h: Hosted, name: string, ...args: (string | number)[]) =>
  h.sim.dispatch({ type: "script", op: "call", id: "shardfall", name: `cmd:${name}`, args: [-1, ...args.map(String)] });

describe("the data", () => {
  test("ten heroes, every role filled, each an innate and four abilities (the last the ultimate) with glyphs", () => {
    expect(HEROES.length).toBe(10);
    expect(new Set(HEROES.map((h) => h.id)).size).toBe(10);
    for (const r of ROLES) expect({ role: r.id, n: HEROES.filter((h) => h.role === r.id).length >= 2 }).toEqual({ role: r.id, n: true });
    for (const h of HEROES) {
      expect({ hero: h.id, slots: h.abilities.map((a) => a.slot) }).toEqual({ hero: h.id, slots: ["q", "e", "f", "x"] });
      expect({ hero: h.id, innate: h.innate.name.length > 0 && h.innate.detail.length > 0 }).toEqual({ hero: h.id, innate: true });
      for (const a of h.abilities) expect({ hero: h.id, icon: a.icon, glyph: hasGlyph(a.icon) }).toEqual({ hero: h.id, icon: a.icon, glyph: true });
    }
  });

  test("every item of the shop has a glyph, a price and a tier", () => {
    for (const i of SHOP_ITEMS) expect({ id: i.id, ok: hasGlyph(i.icon) && i.price > 0 && i.tier >= 1 }).toEqual({ id: i.id, ok: true });
  });
});

describe("the script", () => {
  test("a bot match: heroes picked, items bought, abilities cast, a round won — and not a word of error", async () => {
    const h = await match(true);
    const media = new Map<string, number>();
    h.sim.events.on("scriptMedia", (e) => media.set(e.id, (media.get(e.id) ?? 0) + 1));
    run(h.sim, 120 * SECOND);
    const s = h.sim.state;
    const heroes = heroesOf(s);
    expect(heroes.size).toBe(10);
    for (const team of [0, 1]) {
      const picks = s.soldiers.filter((q) => q.team === team).map((q) => heroes.get(q.id));
      expect(new Set(picks).size).toBe(5);
    }
    expect(s.soldiers.some((q) => (kitOf(s, q.id)?.items.length ?? 0) > 0)).toBe(true);
    expect(media.size).toBeGreaterThan(5);
    expect(s.teams[0]!.score + s.teams[1]!.score).toBeGreaterThan(0);
    expect(errors(h)).toEqual([]);
  }, 120_000);

  /** A live round with player `me` as `hero`, the bots still and casting nothing. */
  const liveAs = async (hero: string) => {
    const h = await match(false);
    op(h, "sf.abilities", "0");
    const me = h.sim.state.soldiers[0]!.id;
    op(h, "sf.hero", me, hero);
    run(h.sim, SECOND / 4);
    op(h, "sf.go");
    run(h.sim, 2 * SECOND);
    return { h, me };
  };

  /** Ultimates that ask for a scene a bare round does not set: a fallen ally to raise; a point in sight 3 m off. */
  const SCENE: Readonly<Record<string, number>> = { lumen: 3, ignis: 3 };

  test.each(HEROES.map((d) => [d.id]))("%s: every ability casts, in a live round, without error", async (hero) => {
    const { h, me } = await liveAs(hero);
    expect(sfOf(h.sim.state)?.phase).toBe("live");
    const media: number[] = [];
    for (let slot = 0; slot < 4; slot++) {
      let n = 0;
      const off = h.sim.events.on("scriptMedia", () => n++);
      op(h, "sf.cast", me, slot);
      run(h.sim, SECOND);
      off();
      media.push(n);
    }
    expect({ hero, each: media.map((n, slot) => n > 0 || SCENE[hero] === slot) }).toEqual({ hero, each: [true, true, true, true] });
    expect(errors(h)).toEqual([]);
  }, 30_000);
});

describe("the HUD's models", () => {
  test("the pick while it is on; then the bar and the shop of the hero picked", async () => {
    const h = await match(false);
    run(h.sim, SECOND);
    const s = h.sim.state, me = s.soldiers[0]!;
    const names = new Map(s.soldiers.filter((q) => q.team === me.team).map((q) => [q.id, q.name]));
    const pick = selectModel(s, me.id, me.team, names);
    expect(pick?.roles.flatMap((r) => r.cards).length).toBe(10);
    expect(pick?.team.length).toBe(5);
    op(h, "sf.hero", me.id, "forge");
    run(h.sim, SECOND / 4);
    const bar = barModel(h.sim.state, me.id);
    expect(bar?.hero.id).toBe("forge");
    expect(bar?.tiles.map((t) => t.key)).toEqual(["Q", "E", "F", "X"]);
    const shop = shopModel(h.sim.state, me.id);
    expect(shop?.open).toBe(true);
    expect(shop?.columns.flatMap((c) => c.rows).length).toBe(SHOP_ITEMS.length);
    expect(shop?.columns.flatMap((c) => c.rows).some((r) => r.can)).toBe(true);
  });
});

/** Player `who`'s own chat command (`!word args…`), as the server runs it. */
const say = (h: Hosted, who: number, word: string, ...args: string[]) => {
  h.sim.dispatch({ type: "script", op: "call", id: "shardfall", name: `cmd:${word}`, args: [who, ...args] });
  run(h.sim, 2);
};

/** Player `who` presses the key of the script's action `name` (its command: `!act_<script>_<name>`). */
const press = (h: Hosted, who: number, name: string) => {
  const actions = h.sim.state.scripts!.bags.shardfall!.data.$actions as { name: string; command: string }[];
  say(h, who, actions.find((x) => x.name === name)!.command.slice(1));
};

describe("the keys", () => {
  test("an ability's key spends a charge; the actions are not listed in the game-actions panel", async () => {
    const h = await withPerson();
    run(h.sim, SECOND);
    const me = h.sim.state.soldiers.find((q) => !q.isBot)!;
    say(h, me.id, "hero", "sable");
    say(h, me.id, "skip");
    run(h.sim, SECOND);
    expect(sfOf(h.sim.state)?.phase).toBe("live");
    const before = kitOf(h.sim.state, me.id)!.charges[1]!;
    press(h, me.id, "ability_e");
    run(h.sim, SECOND / 4);
    expect(kitOf(h.sim.state, me.id)!.charges[1]).toBe(before - 1);
    const actions = h.sim.state.scripts!.bags.shardfall!.data.$actions as { listed?: boolean; claim?: boolean }[];
    expect(actions.every((x) => x.listed === false && x.claim === true)).toBe(true);
  });
});

describe("the pick", () => {
  test("the same hero on both sides, never twice on one", async () => {
    const h = await match(false);
    run(h.sim, SECOND);
    const s = h.sim.state, a = s.soldiers.find((q) => q.team === 0)!, b = s.soldiers.find((q) => q.team === 1)!;
    const mate = s.soldiers.find((q) => q.team === 0 && q.id !== a.id)!;
    // A hero neither side has picked yet (the bots pick through the select).
    const taken = new Set(heroesOf(s).values()), hero = HEROES.find((d) => !taken.has(d.id))!.id;
    say(h, a.id, "hero", hero);
    say(h, b.id, "hero", hero);
    say(h, mate.id, "hero", hero);
    const heroes = heroesOf(h.sim.state);
    expect([heroes.get(a.id), heroes.get(b.id)]).toEqual([hero, hero]);
    expect(heroes.get(mate.id)).not.toBe(hero);
  });

  test("a game of one person ends its pick on `!skip` once that person has a hero", async () => {
    const h = await withPerson();
    run(h.sim, SECOND);
    const me = h.sim.state.soldiers.find((q) => !q.isBot)!;
    say(h, me.id, "skip");
    run(h.sim, SECOND);
    expect(sfOf(h.sim.state)?.phase).toBe("select");
    say(h, me.id, "hero", "rook");
    run(h.sim, SECOND / 4);
    const names = new Map(h.sim.state.soldiers.filter((q) => q.team === me.team).map((q) => [q.id, q.name]));
    expect(selectModel(h.sim.state, me.id, me.team, names)?.skip).toBe(true);
    say(h, me.id, "skip");
    run(h.sim, SECOND);
    expect(sfOf(h.sim.state)?.phase).toBe("live");
    expect(errors(h)).toEqual([]);
  });
});

describe("the demo", () => {
  const demoMatch = () => withPerson("shardfall-demo", [0, 0]);

  test("live once its person has a hero; bots called and sent away; the switches; the round never over", async () => {
    const h = await demoMatch();
    run(h.sim, SECOND);
    const me = h.sim.state.soldiers.find((q) => !q.isBot)!;
    expect(sfOf(h.sim.state)?.phase).toBe("select");
    say(h, me.id, "hero", "vex");
    run(h.sim, 2 * SECOND);
    expect(sfOf(h.sim.state)?.phase).toBe("live");
    say(h, me.id, "demo", "enemy", "forge");
    say(h, me.id, "demo", "enemy");
    say(h, me.id, "demo", "ally", "lumen");
    run(h.sim, SECOND);
    const foes = () => h.sim.state.soldiers.filter((q) => q.team !== me.team);
    expect(foes().length).toBe(2);
    expect(heroesOf(h.sim.state).get(foes()[0]!.id)).toBe("forge");
    for (const flag of ["nocd", "gold", "god"]) say(h, me.id, "demo", flag);
    run(h.sim, SECOND);
    expect(sfOf(h.sim.state)?.demo).toEqual({ nocd: true, gold: true, god: true, idle: false });
    expect(kitOf(h.sim.state, me.id)?.gold).toBeGreaterThan(50000);
    // No cooldowns: a cast leaves every charge where it was.
    say(h, me.id, "hero", "ignis");
    const before = kitOf(h.sim.state, me.id)!.charges.slice();
    press(h, me.id, "ability_e");
    run(h.sim, SECOND / 2);
    run(h.sim, SECOND / 4);
    say(h, me.id, "demo", "clear", "enemy");
    run(h.sim, SECOND);
    expect(foes().length).toBe(0);
    // The enemy side wiped: the round goes on.
    run(h.sim, 5 * SECOND);
    expect(sfOf(h.sim.state)?.phase).toBe("live");
    expect(heroesOf(h.sim.state).get(me.id)).toBe("ignis");
    expect(kitOf(h.sim.state, me.id)!.charges).toEqual(before);
    say(h, me.id, "demo", "shard");
    run(h.sim, 5 * SECOND);
    expect(sfOf(h.sim.state)?.shard?.s).toBe("down");
    expect(errors(h)).toEqual([]);
  }, 30_000);
});

describe("snapshot and reload determinism", () => {
  test("a mid-combat snapshot loaded into a fresh match reproduces the same hashes tick for tick", async () => {
    const a = await match(true);
    // Run past select + well into live combat, stopping between quarter-second step ticks.
    run(a.sim, 32 * SECOND + 7);
    const snap = a.sim.snapshot();
    const b = await match(true);
    b.sim.loadState(snap);
    expect(b.sim.stateHash()).toBe(a.sim.stateHash());
    for (let s = 0; s < 16; s++) {
      run(a.sim, SECOND);
      run(b.sim, SECOND);
      expect(b.sim.stateHash()).toBe(a.sim.stateHash());
    }
    expect(errors(a)).toEqual([]);
    expect(errors(b)).toEqual([]);
  }, 120_000);

  test("Forge temporary walls and Nyx eclipse survive snapshot+load and expire at the exact same tick", async () => {
    const setup = async () => {
      const h = await match(false);
      op(h, "sf.abilities", "0");
      const [p0, p1] = h.sim.state.soldiers;
      op(h, "sf.hero", p0!.id, "forge");
      op(h, "sf.hero", p1!.id, "nyx");
      run(h.sim, SECOND / 4);
      op(h, "sf.go");
      run(h.sim, SECOND);
      return { h, forge: p0!.id, nyx: p1!.id };
    };
    const a = await setup();
    const tilesBefore = a.h.sim.state.tiles.length;
    const hourBefore = a.h.sim.state.env?.hour;
    op(a.h, "sf.cast", a.forge, 0); // Forge Q: Barricade (20 s wall)
    op(a.h, "sf.cast", a.nyx, 3); // Nyx X: Eclipse (12 s night)
    run(a.h.sim, SECOND + 5);
    const solidCount = (sim: import("../src/sim/sim").Sim) => sim.state.tiles.filter((t) => t.solid !== 0).length;
    expect(solidCount(a.h.sim)).toBeGreaterThan(tilesBefore);
    expect(a.h.sim.state.env?.hour).toBeGreaterThan(20);
    const snap = a.h.sim.snapshot();

    const b = await setup();
    b.h.sim.loadState(snap);
    expect(b.h.sim.stateHash()).toBe(a.h.sim.stateHash());
    // Step 22 s so both Eclipse (12 s) and Barricade (20 s) expire.
    for (let s = 0; s < 22; s++) {
      run(a.h.sim, SECOND);
      run(b.h.sim, SECOND);
      expect(b.h.sim.stateHash()).toBe(a.h.sim.stateHash());
    }
    expect(solidCount(b.h.sim)).toBe(tilesBefore);
    expect(b.h.sim.state.env?.hour).toBe(hourBefore);
    expect(errors(a.h)).toEqual([]);
    expect(errors(b.h)).toEqual([]);
  }, 60_000);
});
