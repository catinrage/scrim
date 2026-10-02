/**
 * A setting that is a line of text (client/config: the player's name, on the settings' Game tab): what the registry
 * holds of what is typed, how the settings page's model takes it, and how the join screen starts from it
 * (client/join/recent.ts `cleanName`; ui/shell/model.ts: the name is read as it is now).
 */
import { describe, expect, test } from "bun:test";
import { parseSetting, SETTING_TABS, SETTINGS, settingValue, type SettingValue } from "../src/client/config";
import { cleanName, DEFAULT_NAME, NAME_SETTING } from "../src/client/join/recent";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { PLAYER_NAME_MAX } from "../src/net/protocol";
import { focusOf, initialSettings, reduce, type SettingsData, type SettingsEffect } from "../src/ui/settings/model";
import { resetIds, rowsOf } from "../src/ui/settings/rows";
import { joinName, initialState, shellData } from "../src/ui/shell/model";

const name = SETTINGS.get(NAME_SETTING);

describe("the player's name is a setting", () => {
  test("a line of text on the Game tab, the usual name until it is set, as long as a server takes", () => {
    expect([name.type, name.tab, name.default, name.maxLength, name.apply, name.field]).toEqual(["text", "game", "Player", PLAYER_NAME_MAX, "field", "playerName"]);
    expect(DEFAULT_SETTINGS.playerName).toBe(DEFAULT_NAME);
    expect(rowsOf("game", { desktop: false })[0]).toEqual({ kind: "text", def: name });
  });

  test("it holds what is typed — a space at its end too — without what no line holds, and no more than it may", () => {
    expect(settingValue(name, "Ada ")).toBe("Ada ");
    expect(settingValue(name, "A\u0000d\na\t")).toBe("Ada");
    expect(settingValue(name, "x".repeat(60))).toBe("x".repeat(PLAYER_NAME_MAX));
    expect(settingValue(name, "")).toBe("");
    expect([settingValue(name, 7), settingValue(name, null), settingValue(name, true)]).toEqual([undefined, undefined, undefined]);
    expect(parseSetting(name, "  Grace Hopper ")).toBe("Grace Hopper");
  });

  test("a name as a server takes it: one space between words, none at the ends, the usual one when nothing is left", () => {
    expect(cleanName("  Ada   Lovelace ")).toBe("Ada Lovelace");
    expect(cleanName("   ")).toBe(DEFAULT_NAME);
    expect(cleanName("")).toBe(DEFAULT_NAME);
    expect(cleanName(undefined)).toBe(DEFAULT_NAME);
    expect(cleanName("y".repeat(80))).toBe("y".repeat(PLAYER_NAME_MAX));
  });
});

describe("the settings page's line", () => {
  const game = SETTING_TABS.findIndex((t) => t.id === "game");
  const rows = SETTING_TABS.map((t) => rowsOf(t.id, { desktop: false }));
  const page = (): { data: SettingsData; values: Map<string, SettingValue> } => {
    const values = new Map<string, SettingValue>();
    return { values, data: { tabs: SETTING_TABS, rows: (tab) => rows[tab]!, get: (id) => values.get(id) ?? SETTINGS.get(id).default, bindings: () => ({}) as never } };
  };
  const onLine = { ...initialSettings(SETTING_TABS.length), tab: game, focus: SETTING_TABS.map((_, t) => (t === game ? 0 : 0)) };
  const sets = (effects: readonly SettingsEffect[]): SettingsEffect[] => effects.filter((e) => e.type === "set");

  test("what is typed is set as it is typed; the same text again sets nothing", () => {
    // Arrange
    const p = page();

    // Act
    const typed = reduce(onLine, { type: "type", row: 0, text: "Ada" }, p.data);
    p.values.set(NAME_SETTING, "Ada");
    const again = reduce(typed.state, { type: "type", row: 0, text: "Ada" }, p.data);

    // Assert
    expect(sets(typed.effects)).toEqual([{ type: "set", id: NAME_SETTING, value: "Ada" }]);
    expect(again.effects).toEqual([]);
    expect(focusOf(typed.state)).toBe(0);
  });

  test("left and right are the caret's, not a step; typing on a row that is no line does nothing", () => {
    const p = page();
    expect(sets(reduce(onLine, { type: "nav", action: "right" }, p.data).effects)).toEqual([]);
    expect(sets(reduce(onLine, { type: "nav", action: "left" }, p.data).effects)).toEqual([]);
    expect(reduce(onLine, { type: "type", row: 1, text: "x" }, p.data).effects).toEqual([]);
  });

  test("the tab's reset puts the name back too", () => {
    expect(resetIds(rows[game]!)).toContain(NAME_SETTING);
  });
});

describe("the join screen's name", () => {
  test("is the name as it is when it is asked for, not as it was when the menu opened", () => {
    // Arrange: a memory whose name is read each time (the setting, changed on the settings page over the menu).
    let now = "Ada";
    const data = shellData(true, undefined, {
      recent: [],
      get name() {
        return now;
      },
    });

    // Act + Assert
    expect(joinName(initialState(), data)).toBe("Ada");
    now = "Grace";
    expect(joinName(initialState(), data)).toBe("Grace");
  });
});
