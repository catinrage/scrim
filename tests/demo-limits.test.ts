/**
 * What the itch.io demo (core/demo-gate.ts) leaves out besides the menu's games: the console's commands that reach
 * other modes and maps, servers and replays (client/console/defs.ts `inBuild`), and the sandbox panel's Mode and Map
 * picks beyond the demo's games (ui/mode-picker.ts).
 */
import { describe, expect, test } from "bun:test";
import { BOT_COMMANDS } from "../src/client/console/commands/bots";
import { CHAT_COMMANDS } from "../src/client/console/commands/chat";
import { CONSOLE_COMMANDS } from "../src/client/console/commands/console";
import { CONTROL_COMMANDS } from "../src/client/console/commands/controls";
import { DEBUG_COMMANDS } from "../src/client/console/commands/debug";
import { NET_COMMANDS } from "../src/client/console/commands/net";
import { SANDBOX_COMMANDS } from "../src/client/console/commands/sandbox";
import { SESSION_COMMANDS } from "../src/client/console/commands/session";
import { TEAM_COMMANDS } from "../src/client/console/commands/team";
import { TOGGLE_COMMANDS } from "../src/client/console/commands/toggle";
import { COMMANDS, inBuild } from "../src/client/console";
import { modeChoices } from "../src/client/looks/mode-huds";
import { DEFAULT_MAP_ID } from "../src/maps";
import { mapChoices, modePicks } from "../src/ui/mode-picker";
import { demoPlay } from "../src/ui/shell/games";

const ALL = [...CONSOLE_COMMANDS, ...CONTROL_COMMANDS, ...SESSION_COMMANDS, ...TEAM_COMMANDS, ...CHAT_COMMANDS, ...BOT_COMMANDS, ...SANDBOX_COMMANDS, ...DEBUG_COMMANDS, ...NET_COMMANDS, ...TOGGLE_COMMANDS];
const LEFT_OUT = ["map", "mode", "record", "replay", "connect", "disconnect", "rcon_password", "rcon"];

describe("the demo's console", () => {
  test("has every command but those that reach other matches, servers and replays", () => {
    const kept = new Set(inBuild(ALL, true).map((c) => c.def.id));
    expect(ALL.map((c) => c.def.id).filter((id) => !kept.has(id))).toEqual(LEFT_OUT);
    for (const id of ["help", "give", "bot_add", "god", "noclip", "bind", "say"]) if (COMMANDS.find(id)) expect(kept.has(id)).toBe(true);
  });

  test("the full build has them all", () => {
    expect(inBuild(ALL, false)).toEqual(ALL);
    for (const id of LEFT_OUT) expect(COMMANDS.find(id)).toBeDefined();
  });
});

describe("the demo's sandbox panel", () => {
  test("offers the demo's games as its modes", () => {
    const { modes } = demoPlay();
    expect(modePicks(true).map((m) => m.id)).toEqual(modeChoices().filter((m) => modes.has(m.id)).map((m) => m.id));
    expect(modePicks(true).length).toBe(modes.size);
    expect(modePicks(false).length).toBe(modeChoices().length);
    expect(modePicks(false).length).toBeGreaterThan(modePicks(true).length);
  });

  test("offers only the maps the demo's games open on", () => {
    const { maps } = demoPlay();
    const picks = mapChoices(undefined, true).map((m) => m.id);
    expect(new Set(picks)).toEqual(new Set(maps));
    expect(mapChoices("sandbox", true).map((m) => m.id)).toContain(DEFAULT_MAP_ID);
    expect(mapChoices(undefined, false).length).toBeGreaterThan(picks.length);
  });
});
