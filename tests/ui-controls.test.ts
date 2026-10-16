import { describe, expect, test } from "bun:test";
import { BUTTON_ACTIONS, SLOT_ACTIONS } from "../src/client/controls";
import { KEY_BINDINGS, PAD_BINDINGS, type Action } from "../src/core/input";
import { BUTTON } from "../src/sim/command";
import { CATEGORIES } from "../src/sim/content";
import { controlsOn, isPausedLayer, layerOnBlur, nextLayer, type Layer } from "../src/ui/layers";
import { bindId, settingsOf } from "../src/client/config";
import { BINDABLE, DEFAULT_BINDINGS, RESERVED, tokenLabel, tokensOf } from "../src/core/bindings";
import { addBot, botCount, MAX_BOTS_PER_TEAM, MAX_PLAYERS, removeBot } from "../src/ui/roster";
import { scoreRows } from "../src/ui/scoreboard";
import { addAt, rangeSim } from "./sim-fixtures";

const keysFor = (action: Action): string[] => Object.entries(KEY_BINDINGS).filter(([, a]) => a.includes(action)).map(([k]) => k);
const padFor = (action: Action): number[] => PAD_BINDINGS.filter(([, a]) => a === action).map(([b]) => b);

describe("bindings (PLAN §4 Controls)", () => {
  test("every key in the controls table does what the plan says", () => {
    const table: [string, Action][] = [
      ["KeyW", "up"],
      ["KeyA", "left"],
      ["KeyS", "down"],
      ["KeyD", "right"],
      ["KeyR", "reload"],
      ["Digit1", "slot1"],
      ["Digit2", "slot2"],
      ["Digit3", "slot3"],
      ["Digit4", "slot4"],
      ["Digit5", "slot5"],
      ["Digit6", "slot6"],
      ["Digit7", "slot7"],
      ["KeyQ", "last"],
      ["ShiftLeft", "walk"],
      ["KeyE", "use"],
      ["KeyG", "drop"],
      ["KeyF", "flashlight"],
      ["Tab", "scoreboard"],
      ["KeyP", "radar"],
      ["KeyM", "teamMenu"],
      ["F1", "panel"],
      ["Escape", "pause"],
      ["Space", "respawn"],
      ["KeyV", "gadget"],
      ["KeyX", "mask"],
      ["KeyN", "nightVision"],
      ["KeyT", "armGear"],
      ["KeyB", "buy"],
    ];
    for (const [key, action] of table) expect({ key, has: KEY_BINDINGS[key]?.includes(action) ?? false }).toEqual({ key, has: true });
    // The team menu on CS's M, the radar's zoom on the P it left: each key does that alone.
    expect([KEY_BINDINGS.KeyM, KEY_BINDINGS.KeyP]).toEqual([["teamMenu"], ["radar"]]);
  });

  test("every gameplay action reaches a command: buttons, slots, and the mouse's fire / alt / wheel", () => {
    const buttons = new Map(BUTTON_ACTIONS.map(([a, bit]) => [a, bit]));
    expect(buttons.get("fire")).toBe(BUTTON.Fire);
    expect(buttons.get("alt")).toBe(BUTTON.Alt);
    expect(buttons.get("next")).toBe(BUTTON.Next);
    expect(buttons.get("prev")).toBe(BUTTON.Prev);
    expect(buttons.get("respawn")).toBe(BUTTON.Respawn);
    expect(SLOT_ACTIONS.map(([a, s]) => `${a}:${s}`)).toEqual(["slot1:0", "slot2:1", "slot3:2", "slot4:3", "slot5:4", "slot6:5", "slot7:6", "slot8:8"]);
    // Each key selects the category that names it (sim/content/categories.ts); the worn one has none.
    for (const c of CATEGORIES.all.filter((x) => !x.worn)) expect(SLOT_ACTIONS.find(([, i]) => i === c.index)?.[0]).toBe(`slot${c.key}` as Action);
    for (const [action] of BUTTON_ACTIONS) {
      if (action === "fire" || action === "alt" || action === "next" || action === "prev") continue;
      expect({ action, keys: keysFor(action).length > 0 || padFor(action).length > 0 }).toEqual({ action, keys: true });
    }
  });

  test("a gamepad plays (triggers fire and throw) and works the menus (start, d-pad, A, B; left / right move sliders)", () => {
    expect(padFor("fire")).toEqual([7]);
    expect(padFor("alt")).toEqual([6]);
    expect(padFor("pause")).toEqual([9]);
    expect(padFor("scoreboard")).toEqual([8]);
    expect(padFor("menuUp")).toEqual([12]);
    expect(padFor("menuDown")).toEqual([13]);
    expect(padFor("menuAccept")).toEqual([0]);
    expect(padFor("menuBack")).toEqual([1]);
    expect(padFor("menuLeft")).toEqual([14]);
    expect(padFor("menuRight")).toEqual([15]);
  });

  test("the menu keys never move the player (they are not command buttons)", () => {
    const commandActions = new Set<Action>([...BUTTON_ACTIONS.map(([a]) => a), ...SLOT_ACTIONS.map(([a]) => a)]);
    for (const a of ["pause", "panel", "scoreboard", "radar", "menuUp", "menuDown", "menuAccept", "menuBack", "menuLeft", "menuRight"] as Action[]) expect(commandActions.has(a)).toBe(false);
  });

  test("the settings' Controls tab lists every action a player may bind, with the keys the plan names", () => {
    const rows = settingsOf("controls").filter((d) => d.type === "key");
    expect(rows.map((d) => d.id)).toEqual(BINDABLE.map(bindId));
    const caps = new Set(BINDABLE.flatMap((a) => tokensOf(DEFAULT_BINDINGS[a]).map(tokenLabel)));
    for (const key of ["W", "R", "1", "4", "Q", "Shift", "E", "G", "F", "Tab", "M", "F1", "Space", "LMB", "RMB"]) expect({ key, listed: caps.has(key) }).toEqual({ key, listed: true });
    // (The backquote is the console's, on every screen: no action takes it.)
    expect([caps.has("`"), RESERVED.has("Backquote")]).toEqual([false, true]);
    for (const d of rows) expect({ id: d.id, named: d.label.length > 0 && d.help.length > 0 }).toEqual({ id: d.id, named: true });
  });
});

describe("menu layers", () => {
  test("Esc pauses, backs out of settings, and resumes; F1 toggles the panel from anywhere", () => {
    const run = (keys: ("pause" | "panel" | "back")[]): Layer => keys.reduce<Layer>((l, k) => nextLayer(l, k), "none");
    expect(run(["pause"])).toBe("pause");
    expect(run(["pause", "pause"])).toBe("none");
    expect(nextLayer("settings", "pause")).toBe("pause");
    expect(nextLayer("settings", "back")).toBe("pause");
    expect(nextLayer("pause", "back")).toBe("none");
    expect(run(["panel"])).toBe("panel");
    expect(run(["panel", "panel"])).toBe("none");
    expect(run(["panel", "pause"])).toBe("none");
    expect(run(["pause", "panel"])).toBe("panel");
    expect(nextLayer("none", "back")).toBe("none");
  });

  test("only the pause menu (and its settings) stops the clock; every layer holds the player's commands", () => {
    expect((["none", "pause", "settings", "panel", "pick", "results"] as Layer[]).map(isPausedLayer)).toEqual([false, true, true, false, false, false]);
    expect((["none", "pause", "settings", "panel", "pick", "results"] as Layer[]).map(controlsOn)).toEqual([true, false, false, false, false, false]);
  });

  test("leaving a window that fills the screen pauses a match played alone; a framed window, or a match on a server, stays as it is", () => {
    // Arrange
    const layers: Layer[] = ["none", "pause", "settings", "panel", "pick", "results"];
    const after = (remote: boolean, filled: boolean): Layer[] => layers.map((l) => layerOnBlur(l, { remote, filled }));

    // Act + Assert: alone, the screen filled (fullscreen, borderless) — play, the panel and the picker go to the
    // pause menu, so nobody is shot while away; the rest stays.
    expect(after(false, true)).toEqual(["pause", "pause", "settings", "pause", "pause", "results"]);
    // In a framed window the match is still in sight beside whatever took the focus: nothing changes.
    expect(after(false, false)).toEqual(layers);
    // On a server elsewhere a pause stops nothing, and would only hide the match: nothing changes, whatever the window.
    expect(after(true, true)).toEqual(layers);
    expect(after(true, false)).toEqual(layers);
  });

  test("a match's end with its way on: Esc pauses over it, F1 opens the panel, B leaves it where it is", () => {
    expect(nextLayer("results", "pause")).toBe("pause");
    expect(nextLayer("results", "panel")).toBe("panel");
    expect(nextLayer("results", "back")).toBe("results");
    // Resume from the pause menu goes back to play (the results come up again while the match is still over).
    expect(nextLayer(nextLayer("results", "pause"), "pause")).toBe("none");
  });
});

describe("scoreboard rows", () => {
  test("teams side by side, best first (kills, then fewer deaths, then name), totals, the local row marked", () => {
    const sim = rangeSim();
    const me = addAt(sim, 3, 3, { name: "Player" });
    const a = addAt(sim, 4, 3, { name: "Hawk", isBot: true });
    const v = addAt(sim, 30, 3, { team: 1, name: "Viper", isBot: true });
    const c = addAt(sim, 31, 3, { team: 1, name: "Cobra", isBot: true });
    me.kills = 2;
    me.deaths = 1;
    a.kills = 2;
    a.deaths = 0;
    v.kills = 1;
    c.kills = 1;
    c.alive = false;
    const [raiders, force] = scoreRows(sim.state, me.id);
    expect(raiders!.rows.map((r) => r.name)).toEqual(["Hawk", "Player"]);
    expect(raiders!.kills).toBe(4);
    expect(raiders!.rows.find((r) => r.local)?.name).toBe("Player");
    expect(force!.name).toBe("Task Force");
    expect(force!.rows.map((r) => [r.name, r.alive, r.bot])).toEqual([
      ["Cobra", false, true],
      ["Viper", true, true],
    ]);
  });
});

describe("sandbox roster", () => {
  test("bots are added per team with the game's names and guns, up to the cap, and removed newest first", () => {
    const sim = rangeSim();
    const me = addAt(sim, 3, 3, { name: "Player" });
    const id = addBot(sim, 1);
    expect(sim.soldier(id)).toMatchObject({ name: "Viper", team: 1, isBot: true });
    expect(sim.soldier(addBot(sim, 1))?.name).toBe("Cobra");
    expect(sim.soldier(addBot(sim, 0))).toMatchObject({ name: "Hawk", team: 0 });
    expect([botCount(sim, 0), botCount(sim, 1)]).toEqual([1, 2]);
    expect(removeBot(sim, 1)).not.toBe(id);
    expect(botCount(sim, 1)).toBe(1);
    // Up to a full match (64: the player, Viper's side's one, and the rest Hawk's side's), then no more.
    while (addBot(sim, 0) >= 0);
    expect([botCount(sim, 0), sim.state.soldiers.length, botCount(sim, 0) <= MAX_BOTS_PER_TEAM]).toEqual([MAX_PLAYERS - 2, MAX_PLAYERS, true]);
    expect(addBot(sim, 0)).toBe(-1);
    while (removeBot(sim, 0) >= 0);
    expect(botCount(sim, 0)).toBe(0);
    expect(sim.soldier(me.id)).toBeDefined();
    expect(removeBot(sim, 0)).toBe(-1);
  });

  test("a removed name is free again", () => {
    const sim = rangeSim();
    const v = addBot(sim, 1);
    removeBot(sim, 1);
    expect(sim.soldier(addBot(sim, 1))?.name).toBe("Viper");
    expect(v).toBeGreaterThan(0);
  });
});
