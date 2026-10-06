/**
 * Who sees what of a match of Beacon (docs/plan principle 6, D26; sim/field-groups.ts, sim/interest/): where the light
 * burns, where it goes next, the scores and who holds the ring are everyone's — the mode's state whole in every frame,
 * every lantern known wherever it stands, the `beacon` news told to all. Bodies are another matter: an enemy is drawn
 * only where seen, and at dusk the beacon's light is what shows one from afar — by the one dark rule
 * (sim/dark-sight.ts reads the lantern as a lamp): standing in the ring it is lit and seen past the dusk's dozen
 * metres; a step out of the light, at the same distance, it is lost.
 */
import { describe, expect, test } from "bun:test";
import { BEACON_KIND } from "../src/sim/beacon/types";
import { darkSightRange } from "../src/sim/dark-sight";
import { got, inFrame, serve } from "./interest-fixtures";
import { addAt } from "./sim-fixtures";
import { beacon, beaconSim, litSpot, put, untilLit } from "./beacon-fixtures";

/** A lit match: the light burning, me (team 1) east of it, a mate far off; a foe in the ring, a foe in the dusk. */
function scene() {
  const sim = beaconSim();
  untilLit(sim);
  const at = litSpot(sim);
  const me = addAt(sim, at.x + 13, at.y, { team: 1, name: "me", aim: Math.PI });
  const mate = addAt(sim, 55.5, 26.5, { team: 1, name: "mate" });
  const lit = addAt(sim, at.x, at.y, { team: 0, name: "lit" });
  const dark = addAt(sim, at.x + 1, at.y - 6.5, { team: 0, name: "dark" });
  const served = serve(sim, [me.id, lit.id, -1]);
  served.step();
  return { sim, served, at, me, mate, lit, dark };
}

describe("the light is everyone's", () => {
  test("the mode's state, whole, in every player's frame: the spot, the next, the ring, the scores", () => {
    const { sim, served, me, lit } = scene();
    served.run(64 * 2);
    const st = beacon(sim);
    expect([st.ring, st.holder]).toEqual(["held", 0]);
    for (const id of [me.id, lit.id, -1]) {
      const f = served.frame(id);
      expect(f.state.mode.state).toEqual(sim.state.mode.state);
      expect(f.state.teams.map((t) => t.score)).toEqual(sim.state.teams.map((t) => t.score));
    }
  });

  test("every lantern is known to everyone, wherever it stands; the one that burns is said to be lit", () => {
    const { sim, served, me } = scene();
    const f = served.frame(me.id);
    const known = f.state.entities.filter((e) => e.kind === BEACON_KIND);
    expect(known.map((e) => (e as unknown as { spot: number }).spot).sort()).toEqual([0, 1, 2, 3, 4]);
    const burning = known.filter((e) => (e as unknown as { state: string }).state === "lit").map((e) => (e as unknown as { spot: number }).spot);
    expect(burning).toEqual([beacon(sim).spot]);
  });

  test("the light's news is told to all: the next spot announced, the light out, lit again — on both sides and to a watcher", () => {
    const { sim, served, me, lit } = scene();
    const st = beacon(sim);
    const heard = new Map<number, string[]>([[me.id, []], [lit.id, []], [-1, []]]);
    const until = st.movesAt + st.gap + 0.1;
    while (sim.state.time < until) {
      served.step();
      for (const [id, list] of heard) list.push(...got(served.frame(id), "beacon").map((e) => `${e.what}:${e.spot}:${e.next}`));
    }
    const said = heard.get(-1)!.filter((w) => !w.startsWith("taken") && !w.startsWith("empty") && !w.startsWith("contested"));
    expect(said.map((w) => w.split(":")[0])).toEqual(["warn", "out", "lit"]);
    for (const id of [me.id, lit.id]) expect(heard.get(id)!.filter((w) => said.includes(w))).toEqual(said);
  });
});

describe("bodies are drawn where seen, and the light shows them", () => {
  test("at dusk a foe standing in the ring is lit and known from past the dark's reach; one in the dusk at the same distance is not", () => {
    const { sim, served, me, lit, dark } = scene();
    served.run(4);
    const range = darkSightRange(sim.state.rules);
    expect(range).toBeGreaterThan(8);
    expect(range).toBeLessThan(13);
    expect([lit.lit, dark.lit]).toEqual([true, false]);
    expect(Math.hypot(lit.x - me.x, lit.y - me.y)).toBeGreaterThan(range);
    expect(Math.hypot(dark.x - me.x, dark.y - me.y)).toBeGreaterThan(range);
    const f = served.frame(me.id);
    expect(inFrame(f, lit.id)?.x).toBe(lit.x);
    expect(inFrame(f, dark.id)?.x ?? null).not.toBe(dark.x);
  });

  test("the light goes out: the one who stood in it is lost in the dusk too", () => {
    const { sim, served, me, lit } = scene();
    const st = beacon(sim);
    served.run(Math.round((st.movesAt - sim.state.time) * 64) + 4);
    expect(st.spot).toBe(-1);
    expect(lit.lit).toBe(false);
    expect(inFrame(served.frame(me.id), lit.id)?.x ?? null).not.toBe(lit.x);
  });

  test("a step out of the pool, into its fading edge and past it, the light no longer shows a body as lit", () => {
    const { sim, served, at, lit } = scene();
    put(lit, at.x + 2.9, at.y);
    served.run(2);
    expect(lit.lit).toBe(true);
    put(lit, at.x + 3.4, at.y);
    served.run(2);
    expect(lit.lit).toBe(false);
    expect(lit.exposure).toBeGreaterThan(0.5);
    put(lit, at.x + 6, at.y);
    served.run(2);
    expect(lit.exposure).toBeLessThan(0.9);
    expect(sim.state.rules.gloom).toBeGreaterThan(0.3);
  });
});
