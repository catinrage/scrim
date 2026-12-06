/**
 * Main vs Dev build boundaries (core/dev-gate.ts):
 * - Main releases include the full CS-style console (all commands) and all core Modes + shipped Scenarios + Custom Games.
 * - Experimental dev-only games (`basewar`, `shardfall`, `shardfall-demo`) and maps exclusive to them (`meridian`) are
 *   hidden in Main releases and shown in Dev builds.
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
import { mainPlay } from "../src/ui/shell/games";

const ALL = [...CONSOLE_COMMANDS, ...CONTROL_COMMANDS, ...SESSION_COMMANDS, ...TEAM_COMMANDS, ...CHAT_COMMANDS, ...BOT_COMMANDS, ...SANDBOX_COMMANDS, ...DEBUG_COMMANDS, ...NET_COMMANDS, ...TOGGLE_COMMANDS];

describe("Main vs Dev console (CS-style)", () => {
  test("every console command is available in Main and Dev builds", () => {
    expect(inBuild(ALL)).toEqual(ALL);
    for (const id of ["help", "give", "bot_add", "god", "slowmo", "hitboxes", "bind", "say", "map", "mode", "connect", "disconnect", "rcon", "record", "replay"]) {
      expect(COMMANDS.find(id)).toBeDefined();
    }
  });
});

describe("Main vs Dev sandbox panel", () => {
  test("Main hides experimental dev-only modes (Base War, Shardfall) while Dev includes all", () => {
    const { modes } = mainPlay();
    const mainIds = modePicks(false).map((m) => m.id);
    const devIds = modePicks(true).map((m) => m.id);
    expect(mainIds).toEqual(modeChoices().filter((m) => modes.has(m.id)).map((m) => m.id));
    expect(mainIds).not.toContain("basewar");
    expect(mainIds).not.toContain("shardfall");
    expect(mainIds).not.toContain("shardfall-demo");
    expect(mainIds).toContain("strike");
    expect(mainIds).toContain("deadwatch");
    expect(mainIds).toContain("wildcard");
    expect(devIds).toEqual(modeChoices().map((m) => m.id));
    expect(devIds).toContain("basewar");
    expect(devIds).toContain("shardfall");
  });

  test("Main hides maps exclusive to dev-only modes while keeping all Main maps", () => {
    const mainMaps = mapChoices(undefined, false).map((m) => m.id);
    const devMaps = mapChoices(undefined, true).map((m) => m.id);
    expect(mainMaps).not.toContain("meridian");
    expect(devMaps).toContain("meridian");
    expect(mapChoices("sandbox", false).map((m) => m.id)).toContain(DEFAULT_MAP_ID);
  });
});
