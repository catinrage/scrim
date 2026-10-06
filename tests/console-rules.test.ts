/**
 * The match rules as the console's variables (client/config/defs-rules.ts: `mp.*`, from the registry): set in play
 * as a `setRules` action — a logged input the match's replay plays again —, printed with their mode's default; a
 * mode's knob is fixed when the match starts, and a rule the mode does not offer is none of its (Strike: no fog to lift).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { sessionConsole } from "./console-fixtures";
import { endSessions } from "./session-fixtures";

afterEach(endSessions);

const truth = (c: ReturnType<typeof sessionConsole>) => c.game().authority;
const frames = (c: ReturnType<typeof sessionConsole>, n = 2): void => {
  for (let i = 0; i < n; i++) c.game().advance(1 / 30, false);
};

describe("mp.* in a match the player runs", () => {
  test("a rule that changes in play: set as an action, printed back, logged", () => {
    const c = sessionConsole({ map: mapById("dust-yard"), mode: "tdm" });
    expect(c.run("mp.regen on")).toEqual(["row mp.regen | On"]);
    expect(c.run("mp.regen_delay 4")).toEqual(["row mp.regen_delay | 4 sec"]);
    expect(c.run("mp.offscreen_damage off")).toEqual(["row mp.offscreen_damage | Off"]);
    frames(c);
    const sim = truth(c);
    expect([sim.rules.regen, sim.rules.regenDelay, sim.rules.offscreenDamage]).toEqual([true, 4, false]);
    expect(sim.actionLog.filter((l) => l.action.type === "setRules").length).toBeGreaterThanOrEqual(3);
    // Alone, it says what it is, its mode's default, what it takes.
    expect(c.run("mp.regen_delay")[0]).toBe("row mp.regen_delay | 4 sec (4)  ·  default 5 sec  ·  0.5 sec to 60 sec  ·  a rule of the match");
  });

  test("one that is a setting too goes through it: friendly fire's switch and the panel's agree", () => {
    const c = sessionConsole({ map: mapById("dust-yard"), mode: "tdm" });
    expect(c.run("mp.friendly_fire on")).toEqual(["row mp.friendly_fire | On"]);
    frames(c);
    expect([truth(c).rules.friendlyFire, c.game().settings.friendlyFire, c.settings.get("rules.friendly_fire")]).toEqual([true, true, true]);
  });

  test("a mode's knob is the match's from its start; its default is the mode's own", () => {
    const c = sessionConsole({ map: mapById("dust-yard"), mode: "dm" });
    expect(c.run("mp.time_limit 5")).toEqual(["error mp.time_limit is fixed when a match starts: the setup's Rules, Host a game or the server's --time-limit set it."]);
    expect(c.run("mp.respawn_delay")[0]).toStartWith("row mp.respawn_delay | 2 sec (2)  ·  default 2 sec");
    expect(c.run("mp.freeze_time 3")).toEqual(["error mp.freeze_time is not a rule of Deathmatch."]);
  });
});

describe("mp.* where the mode has limits", () => {
  test("competitive Strike: no fog to lift, while friendly fire is the operator's to set", () => {
    const c = sessionConsole({ map: mapById("dust-strike"), mode: "strike", bots: [0, 1] });
    expect(c.run("mp.fog_of_war off")).toEqual(["error mp.fog_of_war is not a rule of Strike."]);
    expect(c.run("mp.friendly_fire on")).toEqual(["row mp.friendly_fire | On"]);
    expect(c.run("mp.spawn_protection")[0]).toStartWith("row mp.spawn_protection | None (0)  ·  default None");
  });
});
