/**
 * Scripts outside a dedicated server (M10 SC3): the desktop app's addons/ folder (desktop/addons.ts) and its bridge
 * (desktop/bridge.ts) — a bare name alone crosses, a TypeScript file comes with its types stripped —, the menu's
 * Scripts row in Play's setup and in Host a game's (ui/shell/setup.ts, host.ts: the address, the plan and the hosted
 * server's flags agree), single player hosting them on the page's own server (client/addons.ts), and what scripts say
 * shown on the HUD (ui/script-words.ts).
 */
import { describe, expect, test } from "bun:test";
import { AddonFolder, nodeStrip, type AddonFs } from "../desktop/addons";
import { CHANNEL, serveBridge, type BridgeIpc, type BridgeSender } from "../desktop/bridge";
import { hostArgs } from "../desktop/host";
import { addonNames, hostAddons, refreshAddons } from "../src/client/addons";
import { GAME_LOG } from "../src/client/console/log";
import { cleanHostSetup, isAddonName, type DesktopBridge } from "../src/client/desktop-api";
import { ChatInbox } from "../src/client/net/chat-inbox";
import { optionsFromQuery } from "../src/client/url-options";
import { mapById } from "../src/maps";
import { MatchServer } from "../src/server/match-server";
import type { SimEventMap } from "../src/sim/events";
import { menuGames } from "../src/ui/shell/games";
import { defaultHost, hostRows, hostSetup } from "../src/ui/shell/host";
import { adjustSetup, defaultSetup, matchUrl, setupChoices, setupPlan, setupRows } from "../src/ui/shell/setup";
import { ScriptWords } from "../src/ui/script-words";

const ADDONS = ["gun-game.ts", "tally.js"];

describe("the app's addons folder", () => {
  const files: Record<string, string> = { "gun-game.ts": `import { on, type Player } from "scrim";\nconst n: number = 1;\non("death", (e) => {});`, "tally.js": "export {};", "notes.txt": "hi", ".hidden.js": "x", "big.js": "y" };
  const fs: AddonFs = { exists: () => true, files: () => Object.keys(files), size: (p) => (p.endsWith("big.js") ? 5e6 : 10), read: (p) => files[p.split("/").pop()!]! };
  const join = (...parts: string[]): string => parts.join("/");

  test("lists the scripts by bare name; reads one — TypeScript stripped of its types —; refuses what is none, too big, or a path", () => {
    const strip = nodeStrip() ?? ((code: string) => code.replace(/: number|type Player, /g, ""));
    const folder = new AddonFolder("/profile/addons", fs, join, strip);
    expect(folder.list()).toEqual(["big.js", "gun-game.ts", "tally.js"]);
    const js = folder.read("gun-game.ts")!;
    expect(js).not.toContain(": number");
    expect(js).toContain('from "scrim"');
    expect([folder.read("big.js"), folder.read("notes.txt"), folder.read("../secret.js"), folder.read("nope.js")]).toEqual([null, null, null, null]);
    // A runtime that cannot strip types lists no TypeScript file.
    expect(new AddonFolder("/profile/addons", fs, join, null).list()).toEqual(["big.js", "tally.js"]);
    expect(["a.js", "Gun Game.ts", "../x.js", "x.exe", ".a.js", "a/b.js"].map(isAddonName)).toEqual([true, true, false, false, false, false]);
  });

  test("the bridge answers the game's page alone, by an addon's name alone", async () => {
    const handlers = new Map<string, (sender: BridgeSender, ...args: unknown[]) => unknown>();
    const ipc: BridgeIpc = { on: () => {}, handle: (c, h) => void handlers.set(c, h), remove: (c) => void handlers.delete(c) };
    const release = serveBridge(ipc, { origin: "app://scrim/", mode: () => "windowed", setMode: (m) => m, quit: () => {}, log: () => {}, addons: { list: () => ADDONS, read: (n) => (n === "tally.js" ? "export {};" : null) } });
    const page: BridgeSender = { url: "app://scrim/", main: true };
    const stranger: BridgeSender = { url: "https://evil.example/", main: true };
    expect(handlers.get(CHANNEL.addons)!(page)).toEqual(ADDONS);
    expect(handlers.get(CHANNEL.addons)!(stranger)).toEqual([]);
    expect(handlers.get(CHANNEL.addonRead)!(page, "tally.js")).toBe("export {};");
    expect([handlers.get(CHANNEL.addonRead)!(page, "../../etc/passwd.js"), handlers.get(CHANNEL.addonRead)!(stranger, "tally.js")]).toEqual([null, null]);
    release();
    expect(handlers.has(CHANNEL.addons)).toBe(false);
  });
});

describe("the menu's Scripts row", () => {
  const game = menuGames().find((g) => g.id === "dm")!;
  const c = { ...setupChoices(), scripts: ADDONS };

  test("shown where there are addons; steps none, each alone, all; the address and the plan say the same", () => {
    let setup = defaultSetup(game);
    expect(setupRows(setup, game).some((r) => r.field === "scripts")).toBe(false);
    const row = () => setupRows(setup, game, c).find((r) => r.field === "scripts")!;
    expect(row()).toMatchObject({ label: "Scripts", value: "None" });
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      setup = adjustSetup(setup, "scripts", 1, c);
      seen.push(row().value);
    }
    expect(seen).toEqual(["gun-game", "tally", "All (2)", "None"]);
    setup = adjustSetup(setup, "scripts", -1, c);
    expect(setup.scripts).toEqual(ADDONS);
    const plan = setupPlan(setup, game);
    expect(plan.scripts).toEqual(ADDONS);
    const url = new URL(matchUrl("https://scrim.example/", setup, game));
    expect(url.searchParams.get("scripts")).toBe("gun-game.ts,tally.js");
    expect(optionsFromQuery(url.searchParams).scripts).toEqual(ADDONS);
    expect(optionsFromQuery(new URLSearchParams("scripts=a.js,../x.js,b.ts,a.js")).scripts).toEqual(["a.js", "b.ts"]);
  });

  test("Host a game: the row, the setup the app is asked for, the server's flags", () => {
    const host = menuGames().find((g) => g.id === "tdm")!;
    let draft = defaultHost(host);
    expect(hostRows(draft, host, c).some((r) => r.field === "scripts")).toBe(true);
    draft = { ...draft, setup: adjustSetup(draft.setup, "scripts", 1, c) };
    const asked = hostSetup(draft, "Ada", host).setup!;
    expect(asked.scripts).toEqual(["gun-game.ts"]);
    expect(cleanHostSetup(asked)?.scripts).toEqual(["gun-game.ts"]);
    expect(cleanHostSetup({ ...asked, scripts: ["../../x.js"] })).toBeNull();
    expect(hostArgs(cleanHostSetup(asked)!)).toContain("--script=gun-game.ts");
  });
});

describe("single player's scripts", () => {
  test("listed from the app's folder, hosted on the page's own server; what they say is the page's console's", async () => {
    const bridge = {
      addons: { list: async () => ["tally.js", "bad name/x.js"], read: async (n: string) => (n === "tally.js" ? `import { store, log } from "scrim"; store.set("n", 1); log("hello from the page");` : null) },
    } as unknown as DesktopBridge;
    expect(await refreshAddons(bridge)).toEqual(["tally.js"]);
    expect(addonNames()).toEqual(["tally.js"]);
    const server = new MatchServer({ mode: "dm", map: mapById("dust-yard"), bots: [2], seed: 4 });
    const notes: string[] = [];
    const off = GAME_LOG.on((entry) => {
      if (entry) notes.push(entry.text);
    });
    hostAddons(server, ["tally.js"], bridge);
    for (let i = 0; i < 50 && !server.sim.scripts.has("tally"); i++) await Bun.sleep(20);
    off();
    expect(server.sim.state.scripts!.bags.tally!.data.n).toBe(1);
    // (Attached before the match's first tick: from its start, as a server's.)
    expect(server.sim.scripts.refs()[0]!.later).toBeUndefined();
    expect(notes.some((t) => t.includes("hello from the page"))).toBe(true);
    // A browser has no folder: nothing.
    expect(await refreshAddons(null)).toEqual([]);
  });
});

describe("what scripts say, on the HUD", () => {
  test("chat to the chat box under the script's name, center to the callout, feed to the feed", () => {
    const fns: ((e: SimEventMap["scriptSay"]) => void)[] = [];
    const inbox = new ChatInbox(() => {});
    const out = { center: [] as string[], feed: [] as string[] };
    const words = new ScriptWords((_type, fn) => (fns.push(fn), () => void fns.splice(0)), { chat: inbox, center: (t) => out.center.push(t), feed: (t) => out.feed.push(t) });
    for (const [kind, text] of [["chat", "level 3"], ["center", "Level 3 of 13"], ["feed", "Ada wins"]] as const) for (const fn of fns) fn({ script: "gun-game", kind, text, to: 1, team: -1 });
    expect(inbox.lines.map((l) => [l.from, l.name, l.text])).toEqual([["console", "gun-game", "level 3"]]);
    expect(out).toEqual({ center: ["Level 3 of 13"], feed: ["Ada wins"] });
    words.dispose();
    expect(fns).toEqual([]);
  });
});
