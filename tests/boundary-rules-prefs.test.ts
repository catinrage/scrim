/**
 * Rules apart from preferences (docs/plan M3.12, defect G11), and the bots'
 * view as a rule (M3.3). The fog of war, the sound pings and friendly fire
 * are rules of the match, held by the sim: what the page remembers of them
 * (localStorage, client/config/store.ts) is only the value its local match is created
 * with; a change in the panel is an action; and the client reads the rule,
 * never its own setting.
 */
import { describe, expect, test } from "bun:test";
import { MatchRequests, rulesFrom, RULE_SETTINGS, startingSettings, type MatchLink } from "../src/client/match-settings";
import { modeRules } from "../src/sim/match-rules";
import { DEFAULT_MODE, modes } from "../src/sim/teams/modes";
import { DEFAULT_SETTINGS, type SandboxSettings } from "../src/client/settings";
import { listenerFor } from "../src/client/systems/hud";
import { DUST_YARD } from "../src/maps/dust-yard";
import type { SimAction } from "../src/sim/actions";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { DEFAULT_RULES } from "../src/sim/state";
import { SANDBOX } from "../src/sim/teams/mode-sandbox";
import { savedFields, SETTINGS_KEY, type SettingStorage } from "../src/client/config/store";
import { headlessGame } from "./game-fixtures";
import { withTestMode } from "./test-kinds";

const store = (prefs: object): SettingStorage => {
  const data = new Map<string, string>([[SETTINGS_KEY, JSON.stringify(prefs)]]);
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

describe("fog of war, sound pings and friendly fire are rules of the match", () => {
  test("they are in the sim's rules, on, on and off by default, and among the settings that are rules", () => {
    expect(DEFAULT_RULES).toMatchObject({ fogOfWar: true, soundPings: true, friendlyFire: false });
    expect(RULE_SETTINGS).toContain("fogOfWar");
    expect(RULE_SETTINGS).toContain("soundPings");
    expect(RULE_SETTINGS).toContain("friendlyFire");
    expect(rulesFrom({ ...DEFAULT_SETTINGS, fogOfWar: false, soundPings: false, friendlyFire: true })).toMatchObject({ fogOfWar: false, soundPings: false, friendlyFire: true });
    // What follows from the hour and the weather, and the bots' view, are not the settings' to name.
    for (const k of ["dark", "gloom", "botFlashlights", "windX", "visibility", "botViewHalfWidth", "botViewHalfHeight"]) expect(Object.keys(rulesFrom(DEFAULT_SETTINGS))).not.toContain(k);
  });

  test("a saved preference is what the local match is created with: no rule is pushed after", () => {
    const { game } = headlessGame({ map: DUST_YARD, prefs: { fogOfWar: false, soundPings: false, noReloads: true, moonlight: 0.4, weather: "rain", weatherIntensity: 0.5, windStrength: 3.5 } });
    expect(game.sim.rules).toMatchObject({ fogOfWar: false, soundPings: false, noReloads: true });
    expect(game.sim.state.env).toMatchObject({ moonlight: 0.4 });
    expect(game.sim.state.env!.mix.rain).toBe(0.5);
    // The match was made that way: all its log holds is who joined.
    expect(game.authority.actionLog.map((l) => l.action.type)).toEqual(["addSoldier", "addSoldier"]);
    expect(game.settings).toMatchObject({ fogOfWar: false, soundPings: false, noReloads: true, moonlight: 0.4, weather: "rain" });
  });

  test("the page's own settings go over what it remembers; a backdrop remembers nothing", () => {
    const { game } = headlessGame({ map: DUST_YARD, prefs: { fogOfWar: false, noReloads: true }, settings: { noReloads: false } });
    expect(game.sim.rules).toMatchObject({ fogOfWar: false, noReloads: false });
    expect(startingSettings("sandbox", { soundPings: false, viewHeight: 20 }, { viewHeight: 12 })).toMatchObject({ soundPings: false, viewHeight: 12, fogOfWar: true });
    expect(savedFields(null)).toEqual({});
    // (What is not remembered — a sandbox rule — is not read back even when storage holds it.)
    expect(savedFields(store({ "rules.fog": false, "audio.master": 7, "rules.god": true }))).toEqual({ fogOfWar: false, volumeMaster: 1 });
  });

  test("the shot harness's ?manual page reads no preferences", () => {
    const g = globalThis as { location?: unknown };
    const had = Object.hasOwn(g, "location");
    const before = g.location;
    g.location = { search: "?manual&map=dust-yard" };
    try {
      expect(savedFields(store({ "rules.fog": false }))).toEqual({});
      g.location = { search: "?map=dust-yard" };
      expect(savedFields(store({ "rules.fog": false }))).toEqual({ fogOfWar: false });
    } finally {
      if (had) g.location = before;
      else delete g.location;
    }
  });

  test("a change in the panel is an action, and the client reads the rule: the fog and the pings follow the sim, not the setting", () => {
    const { game } = headlessGame({ map: DUST_YARD });
    const ear = listenerFor(game);
    game.advance(1 / 60, false);
    expect(game.visibility.enabled).toBe(true);
    expect(ear.soundPings).toBe(true);
    game.settings.fogOfWar = false;
    game.settings.soundPings = false;
    game.applySettings();
    expect(game.authority.actionLog.at(-1)).toMatchObject({ action: { type: "setRules", rules: { fogOfWar: false, soundPings: false } } });
    game.advance(1 / 60, false);
    expect(game.visibility.enabled).toBe(false);
    expect(ear.soundPings).toBe(false);
    // The rule changed by another hand (a server, a script): the client shows it whatever its own setting says.
    game.dispatch({ type: "setRules", rules: { fogOfWar: true, soundPings: true } });
    game.advance(1 / 60, false);
    expect(game.settings.fogOfWar).toBe(false);
    expect(game.visibility.enabled).toBe(true);
    expect(ear.soundPings).toBe(true);
  });
});

describe("ammunition is counted in every game but the sandbox", () => {
  test("each game's own rules count it (Wildcard's games keep their reserves); the sandbox's default does not", () => {
    const infinite = Object.values(modes()).filter((m) => !m.id.startsWith("test-") && modeRules(m).infiniteAmmo).map((m) => m.id);
    // (Base war: nobody restocks its turrets, and its units carry what they fire.)
    expect(infinite).toEqual([DEFAULT_MODE, "wildcard", "basewar"]);
  });

  test("the sandbox panel's cheats, saved, start the sandbox and no other game; a game's own rule still wins", () => {
    const saved = { godMode: true, infiniteAmmo: true, noReloads: true };
    expect(startingSettings(DEFAULT_MODE, saved)).toMatchObject(saved);
    for (const id of ["tdm", "dm", "ctf", "beacon", "elimination", "strike", "heist", "tutorial"]) expect(startingSettings(id, saved)).toMatchObject({ godMode: false, infiniteAmmo: false, noReloads: false });
    expect(startingSettings("wildcard", saved)).toMatchObject({ godMode: false, infiniteAmmo: true, noReloads: false });
    // (The page's own address still goes over it all.)
    expect(startingSettings("tdm", saved, { infiniteAmmo: true }).infiniteAmmo).toBe(true);
  });
});

describe("the settings ask; the sim holds", () => {
  const link = (sim: Sim, sent: SimAction[]): MatchLink => ({
    rules: () => sim.rules,
    env: () => sim.state.env,
    dispatch: (a) => {
      sent.push(a);
      return sim.dispatch(a);
    },
  });

  test("a setting written is asked for once; applySettings puts back a rule changed behind the panel's back", () => {
    const sim = new Sim(parseMap(DUST_YARD), { seed: 1, env: { hour: DEFAULT_SETTINGS.timeOfDay } });
    const settings: SandboxSettings = { ...DEFAULT_SETTINGS };
    const sent: SimAction[] = [];
    const requests = new MatchRequests(settings, link(sim, sent));
    for (let i = 0; i < 10; i++) requests.follow();
    requests.apply();
    expect(sent).toEqual([]);
    settings.godMode = true;
    for (let i = 0; i < 10; i++) requests.follow();
    expect(sent).toEqual([{ type: "setRules", rules: { godMode: true } }]);
    // A rule written straight into the sim (a scenario) stays until the panel speaks: then the panel is the word.
    sim.dispatch({ type: "setRules", rules: { infiniteAmmo: false } });
    requests.follow();
    expect(sim.rules.infiniteAmmo).toBe(false);
    requests.apply();
    expect(sim.rules.infiniteAmmo).toBe(true);
    expect(sent.at(-1)).toEqual({ type: "setRules", rules: { infiniteAmmo: true } });
  });

  test("the hour and the moon are asked for when the settings change, and read back as the sim holds them", () => {
    const sim = new Sim(parseMap(DUST_YARD), { seed: 1, env: { hour: 18 } });
    const settings: SandboxSettings = { ...DEFAULT_SETTINGS, timeOfDay: 18 };
    const sent: SimAction[] = [];
    const requests = new MatchRequests(settings, link(sim, sent));
    settings.timeOfDay = 24;
    settings.moonlight = 0.5;
    requests.follow();
    expect(sent).toEqual([{ type: "setTimeOfDay", hour: 24, moonlight: 0.5 }]);
    // The sim wraps the hour; the panel's 24 stays as the player set it.
    expect(sim.state.env).toMatchObject({ hour: 0, moonlight: 0.5 });
    expect(settings.timeOfDay).toBe(24);
    // Another's action: the settings show the sim's hour from the next frame, and do not ask for it again.
    sim.dispatch({ type: "setTimeOfDay", hour: 9, moonlight: 1 });
    requests.follow();
    expect([settings.timeOfDay, settings.moonlight]).toEqual([9, 1]);
    requests.follow();
    expect(sent).toHaveLength(1);
  });

  test("the bots' view is the match's rule: the camera's zoom changes nothing in the sim (M3.3)", () => {
    const { game } = headlessGame({ map: DUST_YARD, settings: { viewHeight: 24 } });
    const hash = game.sim.stateHash();
    game.settings.viewHeight = 10;
    game.applySettings();
    expect(game.camera.baseViewHeight).toBe(10);
    expect(game.sim.stateHash()).toBe(hash);
    expect([game.sim.rules.botViewHalfWidth, game.sim.rules.botViewHalfHeight]).toEqual([DEFAULT_RULES.botViewHalfWidth, DEFAULT_RULES.botViewHalfHeight]);
    // A match's host may set it: it is a rule.
    game.dispatch({ type: "setRules", rules: { botViewHalfWidth: 20, botViewHalfHeight: 11 } });
    expect(game.sim.rules.botViewHalfHeight).toBe(11);
  });
});

describe("a mode's own hour reaches the page", () => {
  const NIGHT = withTestMode({ ...SANDBOX, id: "test-night-match", name: "Night", env: { hour: 1, moonlight: 0.2, weather: { weather: "mist" } } });

  test("the settings start from it (over what the page remembers), the match is made in it, and the page's own go over it", () => {
    const { game } = headlessGame({ map: DUST_YARD, mode: NIGHT.id, bots: [0, 1], prefs: { moonlight: 1, weather: "clear" } });
    expect(game.settings).toMatchObject({ timeOfDay: 1, moonlight: 0.2, weather: "mist", windStrength: 0.8 });
    expect(game.sim.state.env).toMatchObject({ hour: 1, moonlight: 0.2 });
    expect(game.sim.rules.dark).toBe(1);
    expect(game.sim.state.env!.mix.mist).toBeGreaterThan(0);
    for (let i = 0; i < 30; i++) game.advance(1 / 60, false);
    expect(game.authority.actionLog.every((l) => l.action.type === "addSoldier")).toBe(true);
    const noon = headlessGame({ map: DUST_YARD, mode: NIGHT.id, bots: [0, 1], settings: { timeOfDay: 12 } }).game;
    expect(noon.sim.state.env).toMatchObject({ hour: 12, moonlight: 0.2 });
  });
});
