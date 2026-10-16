/**
 * Hosting a game (docs/plan D2, M9): the menu's Host a game, the team pick,
 * the addresses to give in the pause menu, and what a guest is told when its
 * host ends the game — in a real page, against real servers on this machine
 * (server/dedicated.ts behind server/ws-host.ts, on their own 64 Hz loops).
 * The page is the desktop app's as far as it can tell: its bridge hosts by
 * asking this process, which starts a server as the app's child would be.
 *
 *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts host [outDir]
 *
 * What it checks through the page, as a player would go: the main list has
 * Host a game and still fits; the games offered are those that can be played
 * over a link; a port that is none is said beside the rows, and nothing
 * starts; a port that is taken is said in the app's words, with the ways on;
 * the game comes up, the page is its host and is asked its side like anyone
 * — with a friend already on one; seated, it plays beside the friend; the
 * pause menu shows the addresses to give and copies one; leaving ends the
 * game for the friend; and, a guest of another's game, the page is back at
 * its menu and told when that host ends it. A check that fails, fails the
 * run.
 *
 * `host-drive` is the same page driven as the two-app check drives the desktop app's (desktop/host-check.ts, by the
 * steps of desktop/net-report.ts): the very calls the app runs in its page, proved here before an app is started.
 *
 * Stills (HOST_STILLS=host,pick limits them; HOST_STILLS=none takes none):
 * `host` (the setup, the notes in the margin), `pick` (the sides, a friend
 * on one) and `pick-720` (the same at 1280 × 720), `addresses` (the pause
 * menu of a hosted game), `ended` (the menu, and the word that the host
 * ended the game).
 */
import type { Page } from "playwright-core";
import { configOf } from "../../server/config";
import { Dedicated } from "../../server/dedicated";
import { startLoop } from "../../server/loop";
import { listenWs, type WsHost } from "../../server/ws-host";
import { doScript, NET_STATUS, type NetDo } from "../../desktop/net-report";
import type { HostAnswer, HostSetup } from "../../src/client/desktop-api";
import { CLOSE } from "../../src/net/ws-link";
import type { DoorEnd } from "../../src/server/door";
import { HeadlessClient } from "../net-client";
import { fail, reopenLive, run, viewport, type Scenarios } from "./common";
import { settle } from "./ui-kit";

const check = (ok: boolean, what: string): void => {
  if (ok) console.log(`[host] ok: ${what}`);
  else fail(what);
};

const json = async <T>(page: Page, js: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${js})`)) as string) as T;
const until = (page: Page, js: string, timeout = 60_000): Promise<unknown> => page.waitForFunction(js, null, { timeout, polling: 50 });

const TOKEN = "scenario-host-token";
const BYE = { code: CLOSE.HostEnded, reason: "The host ended the game" };
/** The addresses a hosted game is shown to be given by (a machine on a home network and a second adapter). */
const ADDRESSES = ["192.168.1.20", "10.0.0.7"];

interface Served {
  readonly dedicated: Dedicated;
  readonly host: WsHost;
  readonly log: string[];
  stopped: boolean;
  stop(): void;
}

/** A hosted game's server, as the app's child is one: on this machine's own address, ending with its host. */
function serve(config: Readonly<Record<string, unknown>>): Served {
  const made = configOf({ port: 0, host: "127.0.0.1", logEvery: 0, hosted: true, adminToken: TOKEN, ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  const served: Served = {
    dedicated: null as unknown as Dedicated,
    host: null as unknown as WsHost,
    log,
    stopped: false,
    stop() {
      if (served.stopped) return;
      served.stopped = true;
      loop.stop();
      served.dedicated.close(BYE);
      served.host.stop(BYE);
    },
  };
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line), seed: 11, hostLeft: () => void setTimeout(() => served.stop(), 0) });
  const host = listenWs({ port: made.config.port, hostname: "127.0.0.1", origins: made.config.origins, onLink: (end, peer) => dedicated.open(end as unknown as DoorEnd, peer.address) });
  const loop = startLoop({ advance: (seconds) => void dedicated.advance(seconds) });
  Object.assign(served, { dedicated, host });
  return served;
}

interface NetStatus {
  screen: string;
  server: string | null;
  remote: boolean;
  guest: boolean;
  you: number;
  players: string[];
  bodies: { id: number; name: string; team: number; x: number; y: number }[];
  pick: { sides: { team: number; people: number; bots: number; seats: number }[]; refused: string | null } | null;
  hosting: { port: number; addresses: string[] } | null;
  notice: { title: string; message: string } | null;
  failure: { kind: string; title: string; message: string } | null;
}

const status = (page: Page): Promise<NetStatus> => json<NetStatus>(page, "__scrim.ext.server.status()");
const joinScreen = (page: Page): Promise<{ note: string; title: string; text: string; answers: { id: string; label: string }[] } | null> => json(page, "__scrim.ext.server.screen()");
interface ShellSaid {
  level: string;
  focus: number;
  rows: number;
  host: { port: string; players: number; error: string; setup: { mode: string; bots: number[] } } | null;
}
const shell = (page: Page): Promise<ShellSaid> => json<ShellSaid>(page, "__scrim.ext.shell.state()");

export const HOST_SCENARIOS: Scenarios = {
  async host(page, snap) {
    const wanted = (process.env.HOST_STILLS ?? "host,pick,pick-720,addresses,ended").split(",");
    const still = async (name: string): Promise<void> => {
      if (!wanted.includes(name)) return;
      await settle(page);
      await page.waitForTimeout(400);
      await snap(name);
    };
    /** The game the page hosts (null: none), what the app was asked, and how often it was told to stop. */
    const app = { served: null as Served | null, asked: [] as HostSetup[], stops: 0, friend: null as HeadlessClient | null };
    const others: HeadlessClient[] = [];
    const servers: Served[] = [];
    // The app's side of the bridge, in this process: it starts a server for the setup, as the app starts its child.
    await page.exposeFunction("__hostStart", async (setup: HostSetup): Promise<HostAnswer> => {
      app.asked.push(setup);
      // (4500 is "taken": what the app answers when another program listens there.)
      if (setup.port === 4500) return { ok: false, reason: "port", message: "Port 4500 is in use: another server, or another program, listens on it. Pick another port." };
      const config = { mode: setup.mode, map: setup.map, bots: setup.bots, maxPlayers: setup.maxPlayers, difficulty: setup.difficulty, time: setup.hour, weather: setup.weather, name: setup.name };
      // (On the port asked for, as the app's child would be — or, something of this machine's own listening there, on any.)
      let served: Served;
      try {
        served = serve({ ...config, port: setup.port });
      } catch {
        served = serve(config);
      }
      servers.push(served);
      app.served = served;
      // A friend is in it already, on the first side (as if the address had been given a moment ago).
      const friend = await HeadlessClient.join(`127.0.0.1:${served.host.port}`, "Bo");
      others.push(friend);
      friend.enter(0);
      app.friend = friend;
      return { ok: true, port: served.host.port, addresses: ADDRESSES, token: TOKEN };
    });
    await page.exposeFunction("__hostStop", () => {
      app.stops++;
      app.served?.stop();
    });
    await page.addInitScript(`(() => {
      let mode = "windowed";
      window.scrimDesktop = {
        quit() {},
        windowMode: () => Promise.resolve(mode),
        setWindowMode(m) { mode = m; return Promise.resolve(m); },
        onWindowMode() { return () => {}; },
        host: (setup) => window.__hostStart(setup),
        stopHost() { void window.__hostStop(); },
      };
      localStorage.setItem("scrim:player:name", "Ada");
    })()`);
    let beat: ReturnType<typeof setInterval> | null = null;
    try {
      await reopenLive(page, "menu=1");
      await until(page, "__scrim.screen === 'menu' && document.querySelector('#shell')?.dataset.state === 'in'");
      await page.waitForTimeout(1800);

      // The main list: Play, Join a server, Host a game, Settings, Quit — all of it inside the screen.
      const entries = await json<{ label: string }[]>(page, `[...document.querySelectorAll(".shell-list--main .k-entry")].map((b) => ({ label: b.querySelector(".k-entry-label").textContent }))`);
      check(entries.map((e) => e.label).join("|") === "Play|Join a server|Host a game|Settings|Quit", `the main list is Play, Join a server, Host a game, Settings, Quit (${entries.map((e) => e.label).join(", ")})`);
      const foot = (await run(page, `document.querySelector(".shell-foot").getBoundingClientRect().top`)) as number;
      const blurb = (await run(page, `document.querySelector(".shell-panel[data-level=main] .shell-blurb").getBoundingClientRect().bottom`)) as number;
      check(blurb <= foot, `the main list and its blurb end above the foot (${Math.round(blurb)} ≤ ${Math.round(foot)} px)`);

      // Host a game: the games that can be played over a link, then Team Deathmatch's setup, Host in focus.
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await until(page, "__scrim.ext.shell.state().level === 'hosts'");
      const games = await json<string[]>(page, `[...document.querySelectorAll(".shell-panel[data-level=hosts] .k-entry-label")].map((n) => n.textContent)`);
      check(games.join("|") === "Sandbox|Team Deathmatch|Deathmatch", `the games that can be hosted: ${games.join(", ")} (no heist)`);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await until(page, "__scrim.ext.shell.state().level === 'host'");
      const opened = await shell(page);
      check(opened.host?.setup.mode === "tdm" && opened.host.port === "4477" && opened.focus === opened.rows - 1, `Team Deathmatch's setup: seats ${opened.host?.setup.bots.join("v")}, port ${opened.host?.port}, ${opened.host?.players} players at most, Host in focus`);
      // Nothing of it runs off the page: the rows and Host stand above the foot, the notes inside the screen.
      const box = await json<{ slab: number; notes: number; foot: number; width: number }>(page, `({ slab: document.querySelector(".shell-host-start").getBoundingClientRect().bottom, notes: document.querySelector(".shell-panel[data-level=host] .shell-host-notes").getBoundingClientRect().right, foot: document.querySelector(".shell-foot").getBoundingClientRect().top, width: innerWidth })`);
      check(box.slab <= box.foot && box.notes <= box.width, `the rows and Host end above the foot (${Math.round(box.slab)} ≤ ${Math.round(box.foot)} px), the notes inside the screen (${Math.round(box.notes)} ≤ ${box.width} px)`);
      const notes = (await run(page, `document.querySelector(".shell-panel[data-level=host] .shell-host-notes").textContent`)) as string;
      check(notes.includes("Windows asks") && notes.includes("firewall") && notes.includes("pause menu"), "the margin says that Windows will ask about its firewall, and where the address is shown");
      await page.waitForTimeout(500);
      await still("host");

      // A port that is none is said beside the rows, and the app is asked nothing.
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Control+A");
      await page.keyboard.type("80");
      await page.keyboard.press("Enter");
      const refused = await shell(page);
      check(refused.host?.error.includes("A port is a number from 1024") === true && app.asked.length === 0, `a port that is none is said, and nothing is asked ("${refused.host?.error}")`);
      // A port that is taken: the app's own words, and the ways on.
      await page.keyboard.press("Control+A");
      await page.keyboard.type("4500");
      await page.keyboard.press("Enter");
      await until(page, "__scrim.ext.server.status().screen === 'failed'");
      const taken = await joinScreen(page);
      check(taken?.note === "Host a game" && taken.title === "Port in use" && taken.text.includes("Port 4500 is in use") && taken.answers.map((a) => a.id).join() === "retry,leave", `a port that is taken is said in the app's words, with the ways on (${taken?.title}: ${taken?.text})`);
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      await until(page, "__scrim.ext.server.status().screen === 'menu'");
      check((await shell(page)).level === "host", "Main menu: the menu again, on the game's setup as it stood");

      // The usual port, three seats a side, and Host: the game comes up, and the page is asked its side.
      await run(page, `__scrim.ext.shell.type("port", "4477")`);
      const rows = (await shell(page)).rows;
      await run(page, `__scrim.ext.shell.press(${rows - 1})`);
      await until(page, "__scrim.ready && __scrim.screen === 'playing' && __scrim.ext.server.status().pick !== null", 180_000);
      const served = app.served!;
      const asked = app.asked.at(-1)!;
      check(asked.mode === "tdm" && asked.port === 4477 && asked.name === "Ada's game" && asked.bots.join("v") === "3v3", `the app was asked to host ${asked.name}: ${asked.mode} on ${asked.map}, ${asked.bots.join("v")} seats, port ${asked.port}`);
      const mine = await status(page);
      check(mine.remote && !mine.guest && mine.hosting?.addresses.join() === ADDRESSES.map((a) => `${a}:${served.host.port}`).join(), `the page is the game's host, and knows the addresses to give (${mine.hosting?.addresses.join(", ")})`);
      await until(page, "__scrim.ext.server.status().pick.sides[0].people === 1");
      const pick = await joinScreen(page);
      check(pick?.title === "Pick a side" && pick.answers.map((a) => a.label).join(" | ") === "Auto: The smaller side | Raiders: 1 player · 2 bots | Task Force: No players · 3 bots | Spectate: Watch the match", `the host is asked its side too — or to spectate —, and sees the friend on one (${pick?.answers.map((a) => a.label).join(" | ")})`);
      const tiles = await json<{ right: number; bottom: number; width: number; height: number }>(page, `(() => { const r = document.querySelector(".sides-row").getBoundingClientRect(); return { right: r.right, bottom: r.bottom, width: innerWidth, height: innerHeight }; })()`);
      check(tiles.right <= tiles.width && tiles.bottom <= tiles.height, `the tiles are inside the screen (${Math.round(tiles.right)} × ${Math.round(tiles.bottom)} of ${tiles.width} × ${tiles.height})`);
      // The friend's side in focus, as the player is about to take it.
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(500);
      await still("pick");
      if (wanted.includes("pick-720")) {
        // The same at 1280 × 720: the kit's unit follows the window, and the picture is the same.
        const { w, h } = viewport();
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.waitForTimeout(700);
        const small = await json<{ right: number; bottom: number }>(page, `(() => { const r = document.querySelector(".sides-row").getBoundingClientRect(); return { right: r.right, bottom: r.bottom }; })()`);
        check(small.right <= 1280 && small.bottom <= 720, `at 1280 × 720 the tiles are inside the screen (${Math.round(small.right)} × ${Math.round(small.bottom)})`);
        await still("pick-720");
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(700);
      }
      await page.keyboard.press("Enter");
      await until(page, "__scrim.ext.server.status().you >= 0", 60_000);
      // The friend plays on (it stands where it was put): both are in the one match, on the one side.
      const friend = app.friend!;
      let then = performance.now();
      beat = setInterval(() => {
        const now = performance.now();
        friend.advance((now - then) / 1000);
        then = now;
      }, 1000 / 64);
      await until(page, `__scrim.ext.server.status().bodies.some((b) => b.name === "Bo")`);
      const seated = await status(page);
      const me = seated.bodies.find((b) => b.id === seated.you);
      const bo = seated.bodies.find((b) => b.name === "Bo");
      const truth = served.dedicated.match.sim.state.soldiers.find((s) => s.name === "Bo");
      check(me?.name === "Ada" && me.team === 0 && bo?.team === 0 && seated.pick === null, `the host plays for the first side, beside the friend (Ada on ${me?.team}, Bo on ${bo?.team})`);
      check(truth !== undefined && bo !== undefined && Math.hypot(truth.x - bo.x, truth.y - bo.y) < 0.05, `the friend stands in the host's picture where the server has it (${bo?.x}, ${bo?.y})`);
      check(served.log.some((l) => l.includes('"Ada"') && l.includes("the match's operator")) && !JSON.stringify(seated).includes(TOKEN), "the server took the page as the match's operator, and nothing the page says of itself holds the word that made it so");

      // The pause menu: the addresses to give, with the one sentence on the internet; a row copies its address.
      await page.keyboard.press("Escape");
      await until(page, "__scrim.ext.ui.layer() === 'pause'");
      const paused = await json<{ entries: string[]; addresses: string[]; note: string; right: number; width: number }>(
        page,
        `({ entries: [...document.querySelectorAll(".pause .k-entry-label")].map((n) => n.textContent), addresses: [...document.querySelectorAll(".pause-host-address")].map((n) => n.textContent), note: document.querySelector(".pause-host-note")?.textContent ?? "", right: document.querySelector(".pause-host")?.getBoundingClientRect().right ?? 0, width: innerWidth })`,
      );
      check(paused.entries.join("|") === "Resume|Team|Settings|Main menu|Quit" && paused.addresses.join() === seated.hosting!.addresses.join(), `the pause menu of a hosted game: ${paused.entries.join(", ")}; the addresses to give: ${paused.addresses.join(", ")}`);
      check(paused.note.includes(`port ${served.host.port}`) && paused.note.includes("forwarded") && paused.right <= paused.width, `it says what the internet needs ("${paused.note}"), inside the screen`);
      // (Past the entries — Resume, Team, Settings, Main menu, Quit —: the first address.)
      for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(300);
      await still("addresses");
      await page.keyboard.press("Enter");
      await page.waitForFunction(`document.querySelector(".pause-host-copy")?.textContent !== "Copy"`, null, { timeout: 5000, polling: 50 }).catch(() => undefined);
      const copied = (await run(page, `document.querySelector(".pause-host-copy").textContent`)) as string;
      check(copied === "Copied" || copied === "Not copied", `Enter on an address copies it, and its row says so ("${copied}"; a page that is not in front may be refused the clipboard)`);

      // Main menu: the game ends with its host — the friend is told so.
      await run(page, "__scrim.ext.session.leave()");
      await until(page, "__scrim.screen === 'menu'", 120_000);
      await page.waitForFunction(() => true);
      const t0 = performance.now();
      while (friend.lost === null && performance.now() - t0 < 10_000) await Bun.sleep(50);
      check(app.stops >= 1 && served.stopped && friend.lost?.kind === "ended" && friend.lost.title === "The host ended the game", `leaving ends the game: the app was told to stop, and the friend was told "${friend.lost?.title}"`);
      if (beat) clearInterval(beat);
      beat = null;

      // The other way round: the page a guest of somebody's game, whose host ends it.
      const theirs = serve({ bots: "2v2", maxPlayers: 4, name: "Cy's game" });
      servers.push(theirs);
      const cy = await HeadlessClient.join(`127.0.0.1:${theirs.host.port}`, "Cy", { token: TOKEN });
      others.push(cy);
      cy.enter(0);
      await run(page, `__scrim.ext.session.join("127.0.0.1:${theirs.host.port}")`);
      await until(page, "__scrim.screen === 'playing' && __scrim.ext.server.status().pick !== null", 180_000);
      await run(page, "__scrim.ext.server.pick(0)");
      await until(page, "__scrim.ext.server.status().you >= 0", 60_000);
      check((await status(page)).guest, "the page is a guest of another's game");
      // Its host leaves.
      cy.leave();
      await until(page, "__scrim.screen === 'menu' && __scrim.ext.server.status().notice !== null", 120_000);
      const told = await status(page);
      const toast = (await run(page, `document.querySelector(".k-toast")?.textContent ?? ""`)) as string;
      check(told.notice?.title === "The host ended the game" && told.failure === null && toast.includes("The host ended the game") && (await joinScreen(page)) === null, `back at its menu, the guest is told: ${told.notice?.title} — ${told.notice?.message}`);
      await until(page, "document.querySelector('#shell')?.dataset.state === 'in'");
      await page.waitForTimeout(900);
      await still("ended");
    } finally {
      if (beat) clearInterval(beat);
      for (const c of others) c.leave();
      for (const s of servers) s.stop();
    }
  },

  /** The page driven by the two-app check's own steps (desktop/host-check.ts): each the call the app runs in its page. */
  async "host-drive"(page) {
    const servers: Served[] = [];
    const asked: HostSetup[] = [];
    await page.exposeFunction("__hostStart", (setup: HostSetup): HostAnswer => {
      asked.push(setup);
      const served = serve({ mode: setup.mode, map: setup.map, bots: setup.bots, maxPlayers: setup.maxPlayers, difficulty: setup.difficulty, time: setup.hour, weather: setup.weather, name: setup.name });
      servers.push(served);
      return { ok: true, port: served.host.port, addresses: ["127.0.0.1"], token: TOKEN };
    });
    await page.exposeFunction("__hostStop", () => void servers.at(-1)?.stop());
    await page.addInitScript(`(() => {
      window.scrimDesktop = {
        quit() {},
        windowMode: () => Promise.resolve("windowed"),
        setWindowMode: (m) => Promise.resolve(m),
        onWindowMode() { return () => {}; },
        host: (setup) => window.__hostStart(setup),
        stopHost() { void window.__hostStop(); },
      };
    })()`);
    interface Said extends NetStatus {
      shell: (ShellSaid & { host: (NonNullable<ShellSaid["host"]> & { players: number }) | null }) | null;
    }
    const said = async (): Promise<Said> => JSON.parse((await run(page, NET_STATUS)) as string) as Said;
    const drive = async (...steps: NetDo[]): Promise<Said> => {
      for (const step of steps) await run(page, doScript(step));
      await page.waitForTimeout(250);
      return said();
    };
    const wait = async (done: (s: Said) => boolean, what: string, seconds = 180): Promise<Said> => {
      const t0 = performance.now();
      for (;;) {
        const s = await said();
        if (done(s)) return s;
        if (performance.now() - t0 > seconds * 1000) throw new Error(`${what}: not after ${seconds} s (${JSON.stringify({ screen: s.screen, level: s.shell?.level, you: s.you })})`);
        await page.waitForTimeout(100);
      }
    };
    try {
      await reopenLive(page, "menu=1");
      await wait((s) => s.screen === "menu" && s.shell?.level === "main", "the page is on its main menu");
      const hosts = await drive({ op: "nav", action: "down" }, { op: "nav", action: "down" }, { op: "nav", action: "accept" });
      check(hosts.shell?.level === "hosts", `down, down, accept: the menu is on Host a game (${hosts.shell?.level})`);
      const opened = await drive({ op: "nav", action: "down" }, { op: "nav", action: "accept" });
      check(opened.shell?.level === "host" && opened.shell.host?.setup.mode === "tdm", `down, accept: Team Deathmatch's setup (${opened.shell?.host?.setup.mode}, seats ${opened.shell?.host?.setup.bots.join("v")})`);
      const seats = opened.shell!.host!.setup.bots;
      const less = (row: number, n: number): NetDo[] => Array.from({ length: Math.max(0, n) }, () => ({ op: "step", row, dir: -1 }) as NetDo);
      const set = await drive(...less(1, (seats[0] ?? 0) - 2), ...less(2, seats[1] ?? 0), { op: "port", port: 4478 });
      check(set.shell?.host?.port === "4478" && set.shell.host.setup.bots.join("v") === "2v0", `the rows stepped and the port typed: seats ${set.shell?.host?.setup.bots.join("v")}, port ${set.shell?.host?.port}`);
      await drive({ op: "press", row: set.shell!.rows - 1 });
      const up = await wait((s) => s.screen === "playing" && s.pick !== null, "the game is up, and the page is asked its side");
      check(asked.at(-1)?.port === 4478 && asked.at(-1)?.bots.join("v") === "2v0" && up.remote && !up.guest, `Host pressed: the app was asked for seats ${asked.at(-1)?.bots.join("v")} on port ${asked.at(-1)?.port}; the page is the game's host`);
      await drive({ op: "pick", side: 0 });
      const seated = await wait((s) => s.you >= 0 && s.hosting !== null && s.pick === null, "the host is in its match", 60);
      check(seated.bodies.find((b) => b.id === seated.you)?.team === 0 && seated.hosting!.addresses.length === 1, `side 0 picked: the host plays for it, and gives ${seated.hosting!.addresses.join(", ")}`);
      await drive({ op: "key", key: "pause" });
      check(((await run(page, "__scrim.ext.ui.layer()")) as string) === "pause", "the pause key brings the pause menu up");
      await drive({ op: "leave" });
      const back = await wait((s) => s.screen === "menu" && s.hosting === null, "the host is back at its menu", 120);
      check(servers.at(-1)!.stopped && back.shell?.level === "main", `leave: the menu again, on its main list (${back.shell?.level}), and the server stopped (${servers.at(-1)!.stopped})`);
    } finally {
      for (const s of servers) s.stop();
    }
  },
};
