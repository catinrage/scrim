/**
 * Who knows what of the flags (docs/plan principle 6, D26; sim/interest/kinds.ts, event-classes.ts, sim/field-groups.ts):
 * both flags are objective markers everyone knows — home, carried and by whom, dropped and how long it has —, wherever
 * they are, as CS shows a planted bomb; the carrier's body is still known only where it is perceived (his flag's place
 * gives where he is, his body and what he holds are not sent). What happens to a flag is everyone's news.
 */
import { describe, expect, test } from "bun:test";
import { entityFieldGroup } from "../src/sim/field-groups";
import { FLAG_KIND, FLAG_STATE, type FlagEntity } from "../src/sim/ctf/types";
import { ctfSim, flagOf, kill, SPOT, stand } from "./ctf-fixtures";
import { got, inFrame, serve, type Served } from "./interest-fixtures";
import { addAt } from "./sim-fixtures";

/** The flag of team `team` as player `id`'s frame holds it. */
const flagIn = (served: Served, id: number, team: number): FlagEntity | undefined =>
  served.frame(id).state.entities.find((e) => e.kind === FLAG_KIND && e.team === team) as FlagEntity | undefined;

/**
 * Two raiders — the carrier `a` and his mate `b` — and two of the task force: `d` by its own base, far from the carrier
 * and behind the yard's block, `e` near him. Served to all four and a spectator.
 */
function scene() {
  const sim = ctfSim();
  const a = addAt(sim, 8.5, 9.5, { team: 0, name: "a" });
  const b = addAt(sim, 8.5, 2.5, { team: 0, name: "b" });
  const d = addAt(sim, 33.5, 9.5, { team: 1, name: "d", aim: Math.PI });
  const e = addAt(sim, 30.5, 2.5, { team: 1, name: "e", aim: Math.PI });
  const served = serve(sim, [a.id, b.id, d.id, e.id, -1]);
  return { sim, served, a, b, d, e, all: [a.id, b.id, d.id, e.id, -1] };
}

describe("the flag's fields' groups", () => {
  test("what it is, where it stands, who has it and its clock are plain to whoever knows of it; a held Drop is the server's", () => {
    const keys = ["def", "state", "carrier", "homeX", "homeY", "homeAngle", "since", "until", "by", "dropHeld"];
    const groups = Object.fromEntries(keys.map((k) => [k, entityFieldGroup(FLAG_KIND, k)]));
    expect(groups).toEqual({ def: "presence", state: "presence", carrier: "presence", homeX: "presence", homeY: "presence", homeAngle: "presence", since: "presence", until: "presence", by: "presence", dropHeld: "server" });
  });
});

describe("both flags, for everyone", () => {
  test("at home: every player and a spectator knows both, wherever they stand", () => {
    const { served, all } = scene();
    served.step();
    for (const id of all) for (const team of [0, 1]) expect([id, team, flagIn(served, id, team)?.state]).toEqual([id, team, FLAG_STATE.Home]);
  });

  test("carried: everyone knows where it is and who carries it — and the carrier's body only those who perceive him", () => {
    const { sim, served, a, d, all } = scene();
    stand(sim, a, SPOT.east.x, SPOT.east.y);
    served.step();
    // Out in the yard's far west, behind the block from `d` and from `e`.
    stand(sim, a, 2.5, 11.5);
    served.step();
    served.step();
    const flag = flagOf(sim, 1);
    expect(flag).toMatchObject({ state: FLAG_STATE.Carried, carrier: a.id });
    for (const id of all) {
      const known = flagIn(served, id, 1);
      expect([id, known?.state, known?.carrier, known?.x, known?.y]).toEqual([id, FLAG_STATE.Carried, a.id, a.x, a.y]);
    }
    // His side and the spectator know his body; `d`, who does not see him, does not — his flag is all it has of him.
    expect(inFrame(served.frame(d.id), a.id)?.x).toBeUndefined();
    expect(inFrame(served.frame(-1), a.id)?.x).toBe(a.x);
  });

  test("dropped: everyone knows where it lies and when it goes home; every change is everyone's news", () => {
    const { sim, served, a, all } = scene();
    stand(sim, a, SPOT.east.x, SPOT.east.y);
    served.step();
    for (const id of all) expect(got(served.frame(id), "flag").map((f) => [f.what, f.by])).toEqual([["taken", a.id]]);
    stand(sim, a, 2.5, 11.5);
    served.step();
    kill(sim, a);
    served.step();
    for (const id of all) {
      expect(got(served.frame(id), "flag").map((f) => [f.what, f.note])).toEqual([["dropped", "died"]]);
      const known = flagIn(served, id, 1);
      expect([id, known?.state, known?.x, known?.until]).toEqual([id, FLAG_STATE.Dropped, flagOf(sim, 1).x, flagOf(sim, 1).until]);
    }
  });

  test("a capture is everyone's news, and the flag is known home again", () => {
    const { sim, served, a, all } = scene();
    stand(sim, a, SPOT.east.x, SPOT.east.y);
    served.step();
    stand(sim, a, SPOT.west.x, SPOT.west.y);
    served.step();
    for (const id of all) {
      expect(got(served.frame(id), "flag").map((f) => [f.what, f.side, f.value])).toEqual([["captured", 0, 1]]);
      expect(flagIn(served, id, 1)?.state).toBe(FLAG_STATE.Home);
      expect(served.frame(id).state.mode.state).toMatchObject({ captures: [1, 0] });
    }
  });
});
