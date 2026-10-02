/**
 * The player's kit (team skins, client/rig/skins.ts, worn per team look: client/looks/team-looks.ts): picked for each team on
 * the settings page's Game tab (a row a team, the kit in it shown as a top-down
 * figure: ui/kit-figure.ts, ui/settings/figures.ts), remembered with the
 * preferences, and worn at once — the game dresses the player in its pick
 * (Sim.setSkin), through restarts; the sandbox's bots are still dealt theirs.
 */
import { describe, expect, test } from "bun:test";
import { pickedSkin, TEAM_LOOKS } from "../src/client/looks/team-looks";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { kitFigure, kitSwatches, swatch } from "../src/ui/kit-figure";
import { keptFields, SETTINGS_KEY, SettingsStore, type SettingStorage } from "../src/client/config/store";
import { addBot } from "../src/ui/roster";
import { headlessGame } from "./game-fixtures";

class MemoryStore implements SettingStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

const RAIDERS = TEAM_LOOKS.get("raiders");
const FORCE = TEAM_LOOKS.get("taskforce");
/** The sandbox's two looks: the ones the player picks a kit for. */
const PICKED = [RAIDERS, FORCE] as const;

describe("the player's pick", () => {
  test("a settings id for each team; an unknown one is the team's classic look; a team with no pick wears its classic look", () => {
    expect(pickedSkin({ skinRaiders: "street", skinTaskForce: "arctic" }, RAIDERS)).toBe(1);
    expect(pickedSkin({ skinRaiders: "street", skinTaskForce: "arctic" }, FORCE)).toBe(2);
    expect(pickedSkin({ skinRaiders: "nope", skinTaskForce: "street" }, RAIDERS)).toBe(0);
    expect(pickedSkin({ skinRaiders: "nope", skinTaskForce: "street" }, FORCE)).toBe(0);
    expect(pickedSkin(DEFAULT_SETTINGS, RAIDERS)).toBe(0);
    expect(pickedSkin(DEFAULT_SETTINGS, FORCE)).toBe(0);
    expect(pickedSkin({ skinRaiders: "street", skinTaskForce: "arctic" }, TEAM_LOOKS.get("test-militia"))).toBe(0);
    expect(pickedSkin({ skinRaiders: "street", skinTaskForce: "arctic" }, null)).toBe(0);
  });
});

describe("the settings menu's kit", () => {
  test("a figure per look in its own colours (the team's on the head and shoulders), and four swatches", () => {
    for (const team of PICKED) {
      for (const look of team.skins) {
        const svg = kitFigure(look, team);
        expect(svg.startsWith("<svg")).toBe(true);
        expect(svg).toContain(swatch(team.color));
        expect(svg).toContain(`kit-torso-${look.id}`);
        const sw = kitSwatches(look);
        expect(sw).toHaveLength(4);
        for (const c of sw) expect(c).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
    // Each figure is its own drawing: the headgear differs.
    expect(new Set(PICKED.flatMap((t) => t.skins.map((s) => kitFigure(s, t)))).size).toBe(8);
    expect(swatch([0, 0, 0])).toBe("#000000");
    expect(swatch([1, 1, 1])).toBe("#ffffff");
  });

  test("the picks are remembered with the preferences; garbage in storage is dropped", () => {
    const store = new MemoryStore();
    const kept = new SettingsStore(store);
    expect([kept.set("game.kit_raiders", "guerrilla"), kept.set("game.kit_taskforce", "recon")]).toEqual(["guerrilla", "recon"]);
    const after = { ...DEFAULT_SETTINGS, ...new SettingsStore(store).fields() };
    expect([after.skinRaiders, after.skinTaskForce]).toEqual(["guerrilla", "recon"]);
    expect(keptFields({ skinRaiders: "recon", skinTaskForce: "swat" })).toEqual({ skinTaskForce: "swat" });
    expect(keptFields({ skinRaiders: 2, skinTaskForce: null })).toEqual({});
    store.setItem(SETTINGS_KEY, JSON.stringify({ "game.kit_raiders": "clown" }));
    const fresh = { ...DEFAULT_SETTINGS, ...new SettingsStore(store).fields() };
    expect(fresh.skinRaiders).toBe("desert");
  });
});

describe("the game dresses the player", () => {
  test("in its pick at once, through a restart; the sandbox's bots are dealt theirs", () => {
    const { game } = headlessGame({ settings: { skinRaiders: "mercenary" }, bots: [0, 1] });
    const me = () => game.sim.soldier(game.localId)!;
    expect(me().skin).toBe(3);
    game.settings.skinRaiders = "street";
    game.applySettings();
    expect(me().skin).toBe(1);
    game.restart(false);
    expect(me().skin).toBe(1);
    // The panel's add-bot: four more on the task force, and the team wears every look.
    for (let i = 0; i < 3; i++) expect(addBot(game.sim, 1)).toBeGreaterThan(0);
    const force = game.sim.state.soldiers.filter((s) => s.team === 1).map((s) => s.skin);
    expect([...force].sort()).toEqual([0, 1, 2, 3]);
  });
});
