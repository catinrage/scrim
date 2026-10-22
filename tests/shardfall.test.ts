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
