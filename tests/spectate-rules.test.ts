/**
 * The spectating rules (sim/match-rules/defs.ts, sim/perception/watch.ts): `spectate` — CS2's mp_forcecamera, its
 * numbers — and `freeCamera`. Every mode's default is what its dead did before the rules (Strike's watched their side,
 * every other mode's saw from where they fell); they read, print and step as the menu, the flags and the console have
 * them; competitive Strike cannot be loosened, whatever its rules are changed to, and its practice can; whom each value
 * lets the dead follow, in roster order.
 */
import { describe, expect, test } from "bun:test";
import "../src/client/config";
import { aliasedSetting } from "../src/client/config/defs-rules";
import { mapForMode } from "../src/maps";
import { flagOf, formatRule, offered, parseRule, ruleById, ruleDefault, ruleOfVariable, ruleParts, rulesOf, stepRule, takesOf, variableOf } from "../src/sim/match-rules";
import { freeCameraOf, NO_ASK, nextWatched, resolveWatch, SPECTATE, spectateOf, watchable, type SpectateRule } from "../src/sim/perception/watch";
import { createMatch } from "../src/sim/recipe";
import { cleanRules } from "../src/sim/rules-check";
import { Sim } from "../src/sim/sim";
import { DEFAULT_RULES } from "../src/sim/state";
import { STRIKE_MODE, STRIKE_PRACTICE_MODE } from "../src/sim/strike/types";
import { modes } from "../src/sim/teams/modes";
import { addAt, RANGE, setRules } from "./sim-fixtures";
import { QUICK, sides, strikeSim } from "./strike-fixtures";

const spectate = ruleById("spectate")!;
const freeCamera = ruleById("freeCamera")!;
const MODES = Object.keys(modes()).filter((m) => !m.startsWith("test-"));
/** Strike, Elimination and Shardfall watch their side; Wildcard's elimination circuit watches everyone; the other games keep fallen eyes. */
const BEFORE: Readonly<Record<string, SpectateRule>> = { elimination: SPECTATE.Team, strike: SPECTATE.Team, "strike-practice": SPECTATE.Team, wildcard: SPECTATE.Everyone, shardfall: SPECTATE.Team, "shardfall-demo": SPECTATE.Team };

describe("every default is today's", () => {
  test("each mode's spectator defaults: Strike follows its side, Wildcard allows free watching, others keep fallen eyes", () => {
    for (const mode of MODES) {
      const sim = createMatch({ mode, map: mapForMode(mode), bots: [], seed: 4 }).sim;
      const was = BEFORE[mode] ?? SPECTATE.None;
      const free = mode === "wildcard";
      expect({ mode, spectate: sim.rules.spectate, free: sim.rules.freeCamera, rule: spectateOf(sim.state), freeCamera: freeCameraOf(sim.state) }).toEqual({ mode, spectate: was, free, rule: was, freeCamera: free });
      if (offered(spectate, mode)) expect({ mode, d: ruleDefault(spectate, mode), f: ruleDefault(freeCamera, mode) }).toEqual({ mode, d: was, f: free });
    }
    // A bare sim, as the tests and tools make one: nobody watched.
    expect([DEFAULT_RULES.spectate, DEFAULT_RULES.freeCamera]).toEqual([SPECTATE.None, false]);
  });
});

describe("the rules as the menu, the flags and the console have them", () => {
  test("named as CS2's: mp.spectate (mp_forcecamera) and mp.free_camera; --spectate and --free-camera", () => {
    expect([variableOf(spectate), variableOf(freeCamera), flagOf(spectate), flagOf(freeCamera), spectate.alias]).toEqual(["mp.spectate", "mp.free_camera", "spectate", "free-camera", "mp_forcecamera"]);
    expect([ruleOfVariable("mp_forcecamera")?.id, ruleOfVariable("MP.SPECTATE")?.id, ruleOfVariable("mp.free_camera")?.id, ruleOfVariable("mp_freecamera")]).toEqual(["spectate", "spectate", "freeCamera", undefined]);
    // The console's variable answers to CS's name too.
    expect([aliasedSetting("mp_forcecamera")?.id, aliasedSetting("mp.spectate"), aliasedSetting("mp_nothing")]).toEqual(["mp.spectate", undefined, undefined]);
  });

  test("printed and read by CS2's numbers or their names; stepped through them, held at the ends", () => {
    expect([0, 1, 2].map((v) => formatRule(spectate, v))).toEqual(["Everyone", "Team only", "None"]);
    expect(["0", "1", "2", "everyone", "team", "Team only", "none", "7", "-3", "x"].map((t) => parseRule(spectate, t))).toEqual([0, 1, 2, 0, 1, 1, 2, 2, 0, undefined]);
    expect(takesOf(spectate)).toBe("0 (Everyone), 1 (Team only) or 2 (None)");
    expect([stepRule(spectate, 0, 1), stepRule(spectate, 1, 1), stepRule(spectate, 2, 1), stepRule(spectate, 0, -1)]).toEqual([1, 2, 2, 0]);
    // The sim holds the rule to its numbers, as any input.
    expect([cleanRules({ spectate: 5 }), cleanRules({ spectate: 1.4 }), cleanRules({ spectate: "team" }), cleanRules({ freeCamera: 1 })]).toEqual([{ spectate: 2 }, { spectate: 1 }, {}, {}]);
  });

  test("offered where rules are — the setup, Host a game, the server — but in competitive Strike", () => {
    for (const mode of MODES) {
      const here = rulesOf(mode, true).map((d) => d.id);
      const competitive = mode === STRIKE_MODE;
      expect({ mode, spectate: here.includes("spectate"), free: here.includes("freeCamera") }).toEqual({ mode, spectate: !competitive, free: !competitive });
    }
  });
});

describe("competitive Strike's are fixed; its practice's are the host's", () => {
  test("a setup's or a server's values for them are not taken in Strike, and are in practice", () => {
    const loose = { spectate: SPECTATE.Everyone, freeCamera: true };
    expect(ruleParts(STRIKE_MODE, loose).rules).toEqual({});
    expect(ruleParts(STRIKE_PRACTICE_MODE, loose).rules).toEqual(loose);
    const practice = createMatch({ mode: STRIKE_PRACTICE_MODE, map: mapForMode(STRIKE_PRACTICE_MODE), bots: [], seed: 4, options: { rules: ruleParts(STRIKE_PRACTICE_MODE, loose).rules } }).sim;
    expect([spectateOf(practice.state), freeCameraOf(practice.state)]).toEqual([SPECTATE.Everyone, true]);
  });

  test("and whatever its rules are changed to in play, its dead watch their side alone, with no free camera", () => {
    const sim = strikeSim(QUICK);
    setRules(sim, { spectate: SPECTATE.Everyone, freeCamera: true });
    expect([sim.rules.spectate, spectateOf(sim.state), freeCameraOf(sim.state)]).toEqual([SPECTATE.Everyone, SPECTATE.Team, false]);
    const [[me, mate], [foe]] = sides(sim, 2);
    me!.alive = false;
    expect(watchable(sim.state, me!)).toEqual([mate!.id]);
    expect(resolveWatch(sim.state, me!, { follow: foe!.id, free: true })).toEqual({ follow: mate!.id, free: false });
    const practice = strikeSim(QUICK, { mode: STRIKE_PRACTICE_MODE });
    setRules(practice, { spectate: SPECTATE.Everyone, freeCamera: true });
    expect([spectateOf(practice.state), freeCameraOf(practice.state)]).toEqual([SPECTATE.Everyone, true]);
  });
});

describe("whom each value lets the dead follow", () => {
  /** A deathmatch's three, or a team game's two a side: the first is the one down. */
  function scene(mode: string, rules: { spectate: number; freeCamera?: boolean }) {
    const sim = new Sim(RANGE, { mode, rules: { botsAi: false, ...rules } });
    const team = mode === "dm" ? [0, 0, 0, 0] : [0, 0, 1, 1];
    const [me, mate, foe, far] = team.map((t, i) => addAt(sim, 4.5 + i * 3, 4.5, { team: t, name: `s${i}` }));
    me!.alive = false;
    return { sim, me: me!, mate: mate!, foe: foe!, far: far! };
  }

  test("Everyone: any living player, either side, in roster order; Team only: the living team mates; None: nobody", () => {
    const every = scene("tdm", { spectate: SPECTATE.Everyone });
    expect(watchable(every.sim.state, every.me)).toEqual([every.mate.id, every.foe.id, every.far.id]);
    const team = scene("tdm", { spectate: SPECTATE.Team });
    expect(watchable(team.sim.state, team.me)).toEqual([team.mate.id]);
    team.mate.alive = false;
    expect([watchable(team.sim.state, team.me), resolveWatch(team.sim.state, team.me, NO_ASK)]).toEqual([[], { follow: -1, free: false }]);
    const none = scene("tdm", { spectate: SPECTATE.None, freeCamera: true });
    expect([watchable(none.sim.state, none.me), freeCameraOf(none.sim.state), resolveWatch(none.sim.state, none.me, { follow: none.mate.id, free: true })]).toEqual([[], false, { follow: -1, free: false }]);
  });

  test("a free-for-all's Team only is the player alone: nobody to follow; its Everyone is everyone else", () => {
    const team = scene("dm", { spectate: SPECTATE.Team, freeCamera: true });
    expect([watchable(team.sim.state, team.me), resolveWatch(team.sim.state, team.me, NO_ASK)]).toEqual([[], { follow: -1, free: false }]);
    expect(resolveWatch(team.sim.state, team.me, { follow: -1, free: true })).toEqual({ follow: -1, free: true });
    const every = scene("dm", { spectate: SPECTATE.Everyone });
    expect(watchable(every.sim.state, every.me)).toEqual([every.mate.id, every.foe.id, every.far.id]);
  });

  test("asked for one it may follow: that one; for one it may not, or one gone, the next after it, else the first; the free camera where the rule gives one", () => {
    const { sim, me, mate, foe, far } = scene("tdm", { spectate: SPECTATE.Everyone, freeCamera: true });
    expect(resolveWatch(sim.state, me, { follow: foe.id, free: false })).toEqual({ follow: foe.id, free: false });
    foe.alive = false;
    expect(resolveWatch(sim.state, me, { follow: foe.id, free: false })).toEqual({ follow: far.id, free: false });
    expect(resolveWatch(sim.state, me, { follow: 999, free: false })).toEqual({ follow: mate.id, free: false });
    expect(resolveWatch(sim.state, me, { follow: me.id, free: false })).toEqual({ follow: mate.id, free: false });
    expect(resolveWatch(sim.state, me, { follow: mate.id, free: true })).toEqual({ follow: -1, free: true });
    setRules(sim, { freeCamera: false });
    expect(resolveWatch(sim.state, me, { follow: mate.id, free: true })).toEqual({ follow: mate.id, free: false });
    // Under Team only an enemy is never followed, whatever is asked.
    setRules(sim, { spectate: SPECTATE.Team });
    expect(resolveWatch(sim.state, me, { follow: far.id, free: false })).toEqual({ follow: mate.id, free: false });
  });

  test("the next and the one before step round the ends; one that falls gives way to the next after it", () => {
    expect([nextWatched([], 4, 0), nextWatched([2, 5, 7], -1, 0), nextWatched([2, 5, 7], -1, 1)]).toEqual([-1, 2, 2]);
    expect([nextWatched([2, 5, 7], 5, 1), nextWatched([2, 5, 7], 5, -1), nextWatched([2, 5, 7], 7, 1), nextWatched([2, 5, 7], 2, -1)]).toEqual([7, 2, 2, 7]);
    expect([nextWatched([2, 7], 5, 1), nextWatched([2, 5], 7, -1)]).toEqual([7, 2]);
  });
});

describe("spectators: mp.allow_spectators (CS's mp_allowspectators)", () => {
  test("off by default in competitive Strike (FoW protection), on in every other mode, and offered in every one", () => {
    const allow = ruleById("allowSpectators")!;
    expect([variableOf(allow), flagOf(allow), allow.alias, ruleOfVariable("mp_allowspectators")?.id, DEFAULT_RULES.allowSpectators]).toEqual(["mp.allow_spectators", "allow-spectators", "mp_allowspectators", "allowSpectators", true]);
    for (const mode of MODES) expect({ mode, offered: rulesOf(mode, true).some((d) => d.id === "allowSpectators"), on: ruleDefault(allow, mode) }).toEqual({ mode, offered: true, on: mode !== STRIKE_MODE });
    // (A switch, held as one: a number is no answer.)
    expect([cleanRules({ allowSpectators: false }), cleanRules({ allowSpectators: 0 }), [true, false].map((v) => formatRule(allow, v))]).toEqual([{ allowSpectators: false }, {}, ["On", "Off"]]);
  });
});
