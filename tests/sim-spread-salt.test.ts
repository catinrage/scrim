/**
 * The spread's salt (docs/plan M8: the lead's decision for the hardening; sim/random.ts `spreadJitter`): a round's
 * scatter was a hash of who fired and how many rounds it had fired — what a client can count. A server with dice of its
 * own keys its match with words only it knows: the scatter is that key's, a client sent its share has none of it, and
 * the match, recorded, still plays back to its hashes. A match without a key (its player's own page, the golden
 * master) scatters as it always did.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { usualKeys } from "../src/server/latency";
import { MatchServer } from "../src/server/match-server";
import { BUTTON, idleCommand } from "../src/sim/command";
import { interestFilter, stateFor } from "../src/sim/interest";
import { createKnowledge } from "../src/sim/interest/knowledge";
import { playerView } from "../src/sim/perception/player";
import { cleanSalt, freshSalt, SALT_WORDS, shotJitter, spreadJitter } from "../src/sim/random";
import type { MatchRecipe } from "../src/sim/recipe";
import { playReplay } from "../src/sim/replay";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { RANGE } from "./sim-fixtures";

const RECIPE: MatchRecipe = { mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 21 };

describe("the scatter's key", () => {
  test("with none, a round's jitter is what it always was; with one, another — the same for the same key, another for another", () => {
    const key = freshSalt(usualKeys());
    const other = freshSalt(() => 7);
    let same = 0;
    for (let i = 0; i < 200; i++) {
      expect(spreadJitter(undefined, 3, i, 2)).toBe(shotJitter(3, i, 2));
      const a = spreadJitter(key, 3, i, 2);
      expect(a).toBeGreaterThanOrEqual(-1);
      expect(a).toBeLessThan(1);
      expect(spreadJitter(key, 3, i, 2)).toBe(a);
      if (Math.abs(a - shotJitter(3, i, 2)) < 1e-9 || Math.abs(a - spreadJitter(other, 3, i, 2)) < 1e-9) same++;
    }
    expect(same).toBe(0);
  });

  test("keyed, it spreads evenly: no half of the cone is favoured", () => {
    const key = freshSalt(usualKeys());
    let low = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) if (spreadJitter(key, 9, i, 1) < 0) low++;
    expect(Math.abs(low / n - 0.5)).toBeLessThan(0.03);
  });

  test("a salt is SALT_WORDS whole words; anything else is none", () => {
    expect(cleanSalt([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
    for (const bad of [[1, 2, 3], [1, 2, 3, -1], [1, 2, 3, 2 ** 32], [1, 2, 3, 0.5], "1234", null, {}]) expect(cleanSalt(bad)).toBeNull();
    expect(freshSalt(usualKeys())).toHaveLength(SALT_WORDS);
  });
});

describe("a server with dice", () => {
  test("keys its match: the key is in its state and its record, kept through a restart — and no client is sent it", () => {
    const filter = interestFilter();
    const server = new MatchServer(RECIPE, { random: usualKeys(), record: { ...RECIPE, map: DUST_YARD.id }, filter, left: filter.left, known: true });
    const key = server.sim.state.salt;
    expect(cleanSalt(key)).not.toBeNull();
    server.restart();
    expect(server.sim.state.salt).toEqual(key);
    // What a player is sent: nothing of it.
    const me = server.players[0] ?? server.sim.state.soldiers[0]!.id;
    const share = stateFor(server.sim, playerView(server.sim, me), createKnowledge(server.sim)).state;
    expect(cleanSalt(share.salt)).toBeNull();
    // Without dice of its own: no key (a match in its player's page).
    expect(new MatchServer(RECIPE).sim.state.salt).toBeUndefined();
  });

  test("its match, recorded with rounds fired, plays back to its hashes", () => {
    const server = new MatchServer({ ...RECIPE, options: { rules: { botsAi: true } } }, { random: usualKeys(), record: { ...RECIPE, map: DUST_YARD.id, options: { rules: { botsAi: true } } } });
    for (let i = 0; i < 64 * 8; i++) server.advance(TICK_DT);
    const replay = server.replay()!;
    expect(cleanSalt(replay.recipe.salt)).toEqual(server.sim.state.salt!);
    const back = playReplay(JSON.parse(JSON.stringify(replay)), () => DUST_YARD);
    expect(back.ok).toBe(true);
    expect(back.final).toBe(replay.final);
  });

  test("the same rounds land elsewhere under another key: a client that counts the rounds cannot place them", () => {
    const fire = (salt?: number[]) => {
      const sim = new Sim(RANGE, { seed: 4, mode: "sandbox", rules: { botsAi: false }, ...(salt ? { salt } : {}) });
      const s = sim.addSoldier({ name: "a", team: 0, x: 4.5, y: 4.5, primary: "carbine" });
      const angles: number[] = [];
      sim.events.on("bullet", (e) => void angles.push(Math.atan2(e.y1 - e.y0, e.x1 - e.x0)));
      for (let i = 0; i < 40; i++) sim.step(new Map([[s.id, { ...idleCommand(0), buttons: i % 4 === 0 ? BUTTON.Fire : 0 }]]));
      return angles;
    };
    const plain = fire();
    const keyed = fire(freshSalt(usualKeys()));
    expect(plain.length).toBeGreaterThan(3);
    expect(keyed).toHaveLength(plain.length);
    expect(keyed).not.toEqual(plain);
    expect(fire()).toEqual(plain);
  });
});
