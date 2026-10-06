/**
 * The match rules on a server (server/rule-flags.ts, server/config.ts): a flag each (`--friendly-fire=1`), the
 * configuration file's "rules" by id, `--help` listing them all; a rule the mode does not offer, or a value none of
 * the rule's, is an error. A game hosted from the desktop app passes its rules to its server as those flags
 * (desktop/host.ts `hostArgs`), and the server's match plays with them.
 */
import { describe, expect, test } from "bun:test";
import { hostArgs } from "../desktop/host";
import { configOf, parseArgs, USAGE } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { cleanHostSetup, type HostSetup } from "../src/client/desktop-api";
import { flagOf, MATCH_RULES } from "../src/sim/match-rules";

const config = (argv: string[], file?: unknown) => {
  const args = parseArgs(argv);
  expect(args.errors).toEqual([]);
  return configOf(file, args.values);
};

describe("a rule a flag", () => {
  test("a switch with a value, alone, or with a word after it; a number", () => {
    const { config: c, errors } = config(["--friendly-fire=1", "--regen", "--offscreen-damage", "off", "--regen-delay", "4", "--damage-scale=1.5", "--time-limit=5"]);
    expect(errors).toEqual([]);
    expect(c.rules).toEqual({ friendlyFire: true, regen: true, offscreenDamage: false, regenDelay: 4, damageScale: 1.5 });
    expect(c.modeOptions).toEqual({ timeLimit: 300 });
    expect(c.matchRules).toEqual({ friendlyFire: true, regen: true, offscreenDamage: false, regenDelay: 4, damageScale: 1.5, timeLimit: 5 });
  });

  test("Strike's round knobs in Strike; not in a deathmatch; and no fog to lift in competitive Strike", () => {
    expect(config(["--mode=strike", "--freeze-time=10", "--start-money=1600"]).config.modeOptions).toEqual({ freezeTime: 10, startMoney: 1600 });
    expect(config(["--mode=tdm", "--freeze-time=10"]).errors).toEqual(['--freeze-time: Team Deathmatch has no rule "Freeze time"']);
    expect(config(["--mode=strike", "--fog-of-war=0"]).errors).toEqual(['--fog-of-war: Strike has no rule "Fog of war"']);
    expect(config(["--mode=strike-practice", "--fog-of-war=0"]).config.rules.fogOfWar).toBe(false);
  });

  test("a value that is none of the rule's is said; one past its bounds is held to them", () => {
    expect(config(["--regen=maybe"]).errors).toEqual([`--regen: "maybe" is not a rule's value (Health regenerates: on or off)`]);
    expect(config(["--regen-rate=5000"]).config.rules.regenRate).toBe(100);
  });

  test("the file's rules by id, beside another field of the sim's rules; the command line over them", () => {
    const { config: c, errors } = config(["--regen-cap=0.5"], { rules: { friendlyFire: true, regenCap: 0.75, timeLimit: 15, botsCrouch: false } });
    expect(errors).toEqual([]);
    expect(c.rules).toEqual({ friendlyFire: true, regenCap: 0.5, botsCrouch: false });
    expect(c.modeOptions).toEqual({ timeLimit: 900 });
    expect(configOf({ rules: { friendlyFire: "yes please" } }).errors.length).toBe(1);
  });

  test("--help lists every rule's flag", () => {
    for (const d of MATCH_RULES.all) expect(USAGE).toContain(`--${flagOf(d)}=`);
  });
});

describe("a hosted game passes its rules to its server", () => {
  const SETUP: HostSetup = { mode: "tdm", map: "dust-yard", bots: [2, 3], difficulty: "normal", hour: 12, weather: "clear", maxPlayers: 8, port: 4477, name: "Ada's game", rules: { "friendly-fire": true, regen: true, "regen-delay": 3, "time-limit": 5 } };

  test("held to its shape: a flag's name and a switch or a number, nothing else", () => {
    expect(cleanHostSetup(SETUP)).toEqual(SETUP);
    expect(cleanHostSetup({ ...SETUP, rules: { "--port": 1 } })).toBeNull();
    expect(cleanHostSetup({ ...SETUP, rules: { regen: "1 --admin-token=x" } })).toBeNull();
  });

  test("as the server's flags, which its match plays with", () => {
    const argv = hostArgs(SETUP);
    expect(argv).toContain("--friendly-fire=1");
    expect(argv).toContain("--regen-delay=3");
    const { config: c, errors } = config(argv);
    expect(errors).toEqual([]);
    const dedicated = new Dedicated(c, { log: () => {} });
    const sim = dedicated.match.sim;
    expect([sim.rules.friendlyFire, sim.rules.regen, sim.rules.regenDelay, sim.modeOptions.timeLimit]).toEqual([true, true, 3, 300]);
  });
});
