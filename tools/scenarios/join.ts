/**
 * Joining a server (docs/plan M8a): the menu's Join a server, the join screen
 * while a server is asked and when it would not have the client, and a match
 * on a real server with another client in it — the page a real client, the
 * server a real one on a port of this machine (server/dedicated.ts behind
 * server/ws-host.ts, on its own 64 Hz loop), the other client a headless one
 * (tools/net-client.ts).
 *
 *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts join [outDir]
 *
 * What it checks through the page, as a player would go: the main list has
 * Join a server and still fits; the address is typed on its line by the
 * keyboard itself; a server that never answers is waited for behind the join
 * screen, and given up on by Escape; a server that is full says so, and the
 * way back is the menu as it stood; a real server lets the page in — asked
 * which side, it says "auto"; it is a guest there: no sandbox panel, no
 * Restart —, the other client's coming is
 * said in the feed, and the pause menu's way out is the menu again, the
 * server told. A check that fails, fails the run.
 *
 * Stills (JOIN_STILLS=join,match limits them; JOIN_STILLS=none takes none):
 * `join` (the address line, the addresses remembered), `connecting`,
 * `failed`, `match` (two clients in one match: the scoreboard up).
 */
import type { Page } from "playwright-core";
import { configOf } from "../../server/config";
import { Dedicated } from "../../server/dedicated";
import { startLoop } from "../../server/loop";
import { listenWs, type WsHost } from "../../server/ws-host";
import type { DoorEnd } from "../../src/server/door";
import { HeadlessClient, wander } from "../net-client";
import { asDesktop, fail, reopenLive, run, type Scenarios } from "./common";
import { settle } from "./ui-kit";

const check = (ok: boolean, what: string): void => {
  if (ok) console.log(`[join] ok: ${what}`);
  else fail(what);
};

const json = async <T>(page: Page, js: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${js})`)) as string) as T;
const until = (page: Page, js: string, timeout = 60_000): Promise<unknown> => page.waitForFunction(js, null, { timeout, polling: 50 });

interface Served {
  readonly dedicated: Dedicated;
  readonly host: WsHost;
  readonly address: string;
  readonly log: string[];
  stop(): void;
}

/** A server as `bun run server` makes one, on a free port, on its own clock. */
function serve(config: Readonly<Record<string, unknown>>): Served {
  const made = configOf({ port: 0, host: "127.0.0.1", logEvery: 0, ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line), seed: 11 });
  const host = listenWs({ port: 0, hostname: "127.0.0.1", origins: made.config.origins, onLink: (end, peer) => dedicated.open(end as unknown as DoorEnd, peer.address) });
  const loop = startLoop({ advance: (seconds) => void dedicated.advance(seconds) });
  return {
    dedicated,
    host,
    address: `localhost:${host.port}`,
    log,
    stop() {
      loop.stop();
      host.stop();
    },
  };
}

interface NetStatus {
  screen: string;
  server: string | null;
  remote: boolean;
  guest: boolean;
  you: number;
  tick: number;
  players: string[];
  bots: number;
  failure: { kind: string; title: string; message: string } | null;
}

const status = (page: Page): Promise<NetStatus> => json<NetStatus>(page, "__scrim.ext.server.status()");
const joinScreen = (page: Page): Promise<{ title: string; text: string; answers: { id: string; label: string }[] } | null> => json(page, "__scrim.ext.server.screen()");

export const JOIN_SCENARIOS: Scenarios = {
  async join(page, snap) {
    const wanted = (process.env.JOIN_STILLS ?? "join,connecting,failed,match").split(",");
    // (A busy GPU draws this page's frames far apart: what is still moving in is finished before a still is taken.)
    const still = async (name: string): Promise<void> => {
      if (!wanted.includes(name)) return;
      await settle(page);
      await page.waitForTimeout(400);
      await snap(name);
    };
    // A server that takes a socket and never says a word (the connecting screen is looked at while it is waited for),
    // one that is full, and one to play on.
    const silent = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
    const full = serve({ bots: "1v1", maxPlayers: 1, name: "Full house" });
    const real = serve({ bots: "3v3", maxPlayers: 4, name: "Friday night" });
    const others: HeadlessClient[] = [];
    try {
      others.push(await HeadlessClient.join(full.address, "Holder"));
      // The page as the desktop app's (its main list has Quit: four entries), on the real-time loop, remembering two servers.
      await asDesktop(page);
      await page.addInitScript(`localStorage.setItem("scrim:servers:recent", ${JSON.stringify(JSON.stringify(["ws://192.168.1.20:4477", "ws://scrim.example.org:4500"]))}); localStorage.setItem("scrim:player:name", "Ada");`);
      await reopenLive(page, "menu=1");
      await until(page, "__scrim.screen === 'menu' && document.querySelector('#shell')?.dataset.state === 'in'");
      await page.waitForTimeout(1800);

      // The main list: Play, Join a server, Settings, Quit — all of it inside the screen.
      const entries = await json<{ label: string; bottom: number }[]>(page, `[...document.querySelectorAll(".shell-list--main .k-entry")].map((b) => ({ label: b.querySelector(".k-entry-label").textContent, bottom: b.getBoundingClientRect().bottom }))`);
      check(entries.map((e) => e.label).join("|") === "Play|Join a server|Settings|Quit", `the main list is Play, Join a server, Settings, Quit (${entries.map((e) => e.label).join(", ")})`);
      const foot = (await run(page, `document.querySelector(".shell-foot").getBoundingClientRect().top`)) as number;
      const blurb = (await run(page, `document.querySelector(".shell-panel[data-level=main] .shell-blurb").getBoundingClientRect().bottom`)) as number;
      check(blurb <= foot, `the main list and its blurb end above the foot (${Math.round(blurb)} ≤ ${Math.round(foot)} px)`);

      // Down to Join a server, in: the address line has the keyboard, and what is typed is its text.
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await until(page, "__scrim.ext.shell.state().level === 'join'");
      await page.keyboard.type(`localhost:${silent.port}`);
      const typed = await json<{ level: string; focus: number; join: { address: string } | null }>(page, "__scrim.ext.shell.state()");
      check(typed.join?.address === `localhost:${silent.port}` && typed.focus === 0, `the address typed on the keyboard is on its line (${typed.join?.address})`);
      const name = (await run(page, `document.querySelectorAll(".k-input-text")[1].value`)) as string;
      const recents = await json<string[]>(page, `[...document.querySelectorAll(".shell-recent-address")].map((n) => n.textContent)`);
      check(name === "Ada" && recents.join("|") === "192.168.1.20:4477|scrim.example.org:4500", `the name and the addresses the page remembers are listed (${name}; ${recents.join(", ")})`);
      await page.waitForTimeout(500);
      await still("join");

      // An address that is none is said under the lines, and nothing is asked.
      await run(page, `__scrim.ext.shell.type("address", "two words")`);
      await page.keyboard.press("Enter");
      const refused = await json<{ join: { error: string } }>(page, "__scrim.ext.shell.state()");
      check(refused.join.error.includes("is not an address") && (await status(page)).screen === "menu", `an address that is none is said, and nothing is asked ("${refused.join.error}")`);

      // A server that does not answer: the join screen says it is being asked; Escape gives up, and the menu is as it stood.
      await run(page, `__scrim.ext.shell.type("address", "localhost:${silent.port}")`);
      await page.keyboard.press("Enter");
      await until(page, "__scrim.ext.server.status().screen === 'connecting'");
      const asking = await joinScreen(page);
      check(asking?.title === "Connecting" && asking.text.includes(`localhost:${silent.port}`) && asking.answers.map((a) => a.id).join() === "cancel", `the join screen says the server is being asked, with the way to give up (${asking?.title}: ${asking?.text})`);
      await page.waitForTimeout(600);
      await still("connecting");
      await page.keyboard.press("Escape");
      await until(page, "__scrim.ext.server.status().screen === 'menu'");
      check((await joinScreen(page)) === null && (await json<{ level: string }>(page, "__scrim.ext.shell.state()")).level === "join", "Escape gives up: the menu is as it stood, on Join a server");

      // A server that is full: its own words, and the ways on.
      await run(page, `__scrim.ext.shell.type("address", "${full.address}")`);
      await page.keyboard.press("Enter");
      await until(page, "__scrim.ext.server.status().screen === 'failed'");
      const failed = await joinScreen(page);
      const why = (await status(page)).failure;
      check(why?.kind === "refused" && failed?.title === "Server full" && failed.text === "The server is full." && failed.answers.map((a) => a.id).join() === "retry,leave", `a full server says so, with the ways on (${failed?.title}: ${failed?.text})`);
      await page.waitForTimeout(600);
      await still("failed");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      await until(page, "__scrim.ext.server.status().screen === 'menu'");
      check((await joinScreen(page)) === null, "Main menu: the menu again, as it stood");

      // The real server: the page is in its match, a guest — and another client comes.
      await run(page, `__scrim.ext.shell.type("address", "${real.address}")`);
      await page.keyboard.press("Enter");
      // Its match shows, and has sides: the player is asked which to play for (the team pick), "auto" in focus.
      await until(page, "__scrim.ready && __scrim.screen === 'playing' && __scrim.ext.server.status().pick !== null", 180_000);
      const asked = await joinScreen(page);
      check(asked?.title === "Pick a side" && asked.answers.map((a) => a.id).join() === "auto,0,1", `the match shows and the player is asked which side to play for (${asked?.answers.map((a) => a.label).join(" | ")})`);
      await page.keyboard.press("Enter");
      await until(page, "__scrim.ext.server.status().you >= 0", 60_000);
      const mine = await status(page);
      check(mine.remote && mine.guest && mine.server === real.address && mine.players.join() === "Ada" && mine.bots === 5, `the page plays on the server as Ada, a guest, in a bot's place (${JSON.stringify({ players: mine.players, bots: mine.bots })})`);
      check(real.log.some((l) => l.startsWith('ready: "Ada"')), "the server says she is in");
      const bo = await HeadlessClient.join(real.address, "Bo");
      others.push(bo);
      bo.enter();
      const play = wander(3);
      const walking = setInterval(() => bo.advance(1 / 64, play), 1000 / 64);
      try {
        await until(page, `__scrim.ext.server.status().players.join() === "Ada,Bo"`);
        await until(page, `__scrim.ext.ui.feed().some((r) => r.note === "joined" && r.victim === "Bo")`);
        check(true, "the other client's coming is in the roster and said in the feed");
        // A guest has no sandbox panel, and no Restart.
        await page.keyboard.press("F1");
        await page.waitForTimeout(200);
        const layer = (await run(page, "__scrim.ext.ui.layer()")) as string;
        const sandboxKey = (await run(page, `document.querySelector('[data-ui="keys-sandbox"]').hidden`)) as boolean;
        check(layer === "none" && sandboxKey, `F1 opens no sandbox panel for a guest, and its key is off the reminder (layer ${layer})`);
        // Both clients move in the one match: the page walks, and the match goes on at it — waited for by its own ticks,
        // not by the clock (a busy machine draws few frames, and a state is shown by the frame that draws it).
        await page.keyboard.down("KeyD");
        await until(page, `__scrim.ext.server.status().tick > ${mine.tick + 60}`, 120_000);
        await page.keyboard.up("KeyD");
        const after = await status(page);
        const truth = real.dedicated.match.sim.soldier(after.you);
        check(after.tick > mine.tick + 60 && truth !== undefined && truth.name === "Ada", `the match goes on at the page (tick ${mine.tick} → ${after.tick}; the server's ${real.dedicated.match.sim.state.tick})`);
        await page.keyboard.down("Tab");
        await page.waitForTimeout(700);
        await still("match");
        await page.keyboard.up("Tab");
        // The pause menu: no Restart on a server; Main menu leaves it, and the server hears.
        await page.keyboard.press("Escape");
        await until(page, "__scrim.ext.ui.layer() === 'pause'");
        const pause = await json<string[]>(page, `[...document.querySelectorAll(".pause .k-entry-label")].map((n) => n.textContent)`);
        check(pause.join("|") === "Resume|Settings|Main menu|Quit", `the pause menu on a server: ${pause.join(", ")}`);
        await run(page, "__scrim.ext.session.leave()");
        await until(page, "__scrim.screen === 'menu'", 120_000);
        await page.waitForTimeout(300);
        check(real.log.some((l) => l.startsWith('leave: "Ada"') && l.includes("is back")), `the server heard her leave, and her bot is back (${real.log.filter((l) => l.startsWith("leave")).join(" / ")})`);
        const back = await json<string[]>(page, `[...document.querySelectorAll(".shell-recent-address")].map((n) => n.textContent)`);
        check(back[0] === real.address, `the server she played on is the first of the addresses remembered (${back.join(", ")})`);
      } finally {
        clearInterval(walking);
      }
    } finally {
      for (const c of others) c.leave();
      silent.stop(true);
      full.stop();
      real.stop();
    }
  },
};
