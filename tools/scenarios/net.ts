/**
 * net track scenarios (the client's timing on a link that takes time:
 * client/net/, `?ping=…`):
 *
 * - `net-graph`: Team Deathmatch on Dust Yard over a link of ping 100 ± 10
 *   (the server still in the page, on its own clock), the player running
 *   among bots that fight: a few seconds in, with the net graph up. Fails
 *   when the link reads wrong (the ping, the states a second, the buffer),
 *   when the server held more than a handful of ticks, or when the player's
 *   own soldier is not where its keys put it (it must be ahead of the
 *   server's).
 * - `net-duel`: a duel at ping 100 ± 10, seen from each side: the player and
 *   an enemy exchange fire in the yard — a still from the player's side, then
 *   (the sandbox's take-over) from the enemy's, both through the same link.
 * - `net-hands`: the player's own hands at ping 150 (client/net/prediction.ts),
 *   a frame at a time at 60 a second: a round fired at a wall — the frame of
 *   the click, when the server has made no shot yet; a burst, with a new
 *   tracer drawn and the server's holes of the rounds before it on the wall —
 *   and a grenade: the stand-in leaving the hand while the server has none,
 *   and the frame its own is shown, drawn where the stand-in is. Fails when
 *   the shot or the throw is not heard on its frame, when the count the HUD
 *   shows is not one less at the click, or when the picture ever holds two
 *   grenades or none.
 * - `net-ping`: everyone's ping on the scoreboard (ui/scoreboard.ts; the
 *   server's own measure: server/latency.ts). A real server on a port of this
 *   machine, the page in its match as Ada over a link made to take 64 ms
 *   (`?join=…&ping=64`), and two headless clients over links of 150 ± 20 and
 *   240 ms, among bots: the scoreboard held up, its PING column read. Fails
 *   when a figure is not what its link was made to take, when a tone is not
 *   the figure's, or when a bot's cell is not BOT.
 */
import type { Page } from "playwright-core";
import { PREDICTED } from "../../src/client/net/prediction-events";
import { HeadlessClient, wander } from "../net-client";
import { fail, reopen, reopenLive, run, type Scenarios } from "./common";
import { serve } from "./served";
import { check, get, shot, step } from "./ui-kit";

interface Net {
  ping: number;
  jitter: number;
  states: number;
  behind: number;
  room: number;
  rate: number;
  lead: number;
  correction: number;
  exact: number;
  replayed: number;
  held: number;
}

const net = (page: Page): Promise<Net | null> => get<string>(page, "JSON.stringify(__scrim.ext.net.stats())").then((s) => JSON.parse(s) as Net | null);

async function graph(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await reopen(page, "mode=tdm&map=dust-yard&bots=2v3&ai=1&ping=100&jitter=10");
  await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { godMode: true }); g.applySettings(); })()`);
  // Six seconds of running about: a turn every second and a half, firing as it goes.
  for (let i = 0; i < 4; i++) await step(page, 1.5, { moveX: Math.cos(i * 1.9), moveY: Math.sin(i * 1.9), buttons: i % 2 });
  const n = await net(page);
  if (!n) return fail("no net stats: the link takes no time");
  console.log(`[net] ${JSON.stringify(n)}`);
  check(n.ping > 85 && n.ping < 106, `the ping reads about 100 ms (${n.ping.toFixed(1)})`);
  check(n.states >= 60 && n.states <= 68, `64 states a second arrive (${n.states})`);
  check(n.behind >= 31 && n.behind < 50, `the world is drawn about two states behind (${n.behind.toFixed(1)} ms)`);
  check(n.lead > n.ping && n.lead < n.ping + 80, `commands are stamped a round trip and a little ahead (${n.lead.toFixed(1)} ms)`);
  check(n.held <= 2, `the server held hardly a tick (${n.held} in the last second)`);
  check(n.exact > 0.95, `the prediction is exact (${(n.exact * 100).toFixed(1)} %)`);
  // The player's own body is ahead of the server's: on open ground (the courtyard's sand), running east.
  // (`game.sim` is the server's sim here, the stepped one; `game.driver.view` is the replica the picture draws.)
  await run(page, "__scrim.teleport(24.5, 14.5)");
  await step(page, 0.5);
  await step(page, 0.5, { moveX: 1, moveY: 0 });
  const ahead = await get<number>(page, `(() => { const g = __scrim.game; const mine = g.driver.view.soldier(g.localId); const truth = g.sim.soldier(g.localId); return mine.x - truth.x; })()`);
  console.log(`[net] running east, the picture's own soldier is ${ahead.toFixed(3)} m ahead of the server's`);
  check(ahead > 0.1 && ahead < 1.2, `running, the player's own soldier is drawn ahead of the server's (${ahead.toFixed(2)} m)`);
  await shot(page, snap, "net-graph");
}

async function duel(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await reopen(page, "map=dust-yard&bots=0v1&ai=0&ping=100&jitter=10");
  const who = await get<{ me: number; enemy: number }>(page, `(() => { const g = __scrim.game; const me = g.localId; return { me, enemy: g.sim.state.soldiers.find((s) => s.id !== me).id }; })()`);
  await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { godMode: true, fogOfWar: true }); g.applySettings(); __scrim.timeOfDay("noon"); })()`);
  // Face to face on the courtyard's open sand, seven metres apart, both firing.
  const [ax, bx, y] = [24.5, 31.5, 14.5];
  await run(page, `__scrim.teleport(${ax}, ${y}, ${who.me}); __scrim.teleport(${bx}, ${y}, ${who.enemy}); __scrim.setAim(${bx}, ${y})`);
  await run(page, `__scrim.game.puppets.set(${who.enemy}, { aimAngle: Math.PI, aimDist: ${bx - ax}, buttons: __scrim.BUTTON.Fire })`);
  await step(page, 1.2, { buttons: 1 });
  const seen = await get<boolean>(page, `(() => { const g = __scrim.game; return g.driver.view.soldier(${who.enemy}) !== undefined && g.visibility.canSeeSoldier(${bx}, ${y}, 1.5, ${who.enemy}); })()`);
  check(seen, "from the player's side, the enemy is in sight");
  await shot(page, snap, "duel-player-side");
  const mine = await net(page);
  // The other side: the sandbox's take-over puts the player in the enemy's body, through the same link.
  await run(page, `__scrim.game.puppets.clear(); __scrim.game.takeControl(${who.enemy}); __scrim.game.puppets.set(${who.me}, { aimAngle: 0, aimDist: ${bx - ax}, buttons: __scrim.BUTTON.Fire }); __scrim.setAim(${ax}, ${y})`);
  await step(page, 1.2, { buttons: 1 });
  const local = await get<number>(page, "__scrim.game.localId");
  check(local === who.enemy, `the player is the other soldier now (${local})`);
  const theirs = await net(page);
  check(!!mine && !!theirs && theirs.ping > 85 && theirs.ping < 106, `the same link from the other side (ping ${theirs?.ping.toFixed(1)})`);
  // Both heard the other's fire through the link: the shots are the server's, a ping and a buffer late.
  const shots = await get<number>(page, `__scrim.game.sim.soldier(${who.me}).shotCount + __scrim.game.sim.soldier(${who.enemy}).shotCount`);
  check(shots > 8, `both fired (${shots} rounds)`);
  await shot(page, snap, "duel-enemy-side");
}

/** What the page notes of the player's own hands as its frames go by (`PROBE`). */
interface Heard {
  readonly type: string;
  readonly frame: number;
  /** Said by the prediction (true) or by the server's word. */
  readonly predicted: boolean;
  /** Where: a round's line's end, an impact's point. */
  readonly x: number;
  readonly y: number;
}

interface Thing {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface Hands {
  readonly frame: number;
  readonly heard: readonly Heard[];
  /** The server's own shots and throws of the player's: the frame each was made on. */
  readonly made: readonly { readonly type: string; readonly frame: number }[];
  /** Rounds in the magazine: as the replica shows them (what the HUD reads), as the server has them, and the HUD's text. */
  readonly shown: number;
  readonly server: number;
  readonly hud: string;
  /** The player's grenades in the picture's world and in the server's, and whether one is drawn ahead of the world. */
  readonly picture: readonly Thing[];
  readonly world: readonly Thing[];
  readonly ahead: boolean;
  readonly me: { readonly x: number; readonly y: number };
}

/** Ids a stand-in takes (client/net/prediction-stand-ins.ts `STAND_IN_IDS`). */
const STAND_IN = 2_000_000_000;

/** The page's notes: what the replica's listeners hear of the player's own hands, and what the server makes — by frame. (The server's sim is read, never handed out to be written: `debug.sim(false)`.) */
const PROBE = `(() => {
  const g = __scrim.game;
  const me = g.localId;
  const w = (window.__hands = { frame: 0, heard: [], made: [], truth: g.debug.sim(false) });
  for (const type of ["shot", "bullet", "impact", "pin", "throw"]) {
    g.driver.view.events.on(type, (e, at) => {
      if (e.soldierId === me) w.heard.push({ type, frame: w.frame, predicted: at.seq === ${PREDICTED}, x: e.x1 ?? e.x ?? 0, y: e.y1 ?? e.y ?? 0 });
    });
  }
  for (const type of ["shot", "throw"]) w.truth.events.on(type, (e) => { if (e.soldierId === me) w.made.push({ type, frame: w.frame }); });
})()`;

const READ = `(() => {
  const g = __scrim.game;
  const w = window.__hands;
  const me = g.localId;
  const mag = (s) => s.items.find((it) => it.uid === s.hand)?.mag ?? -1;
  const mine = (sim) => sim.state.entities.filter((e) => e.kind === "projectile" && e.owner === me).map((e) => ({ id: e.id, x: e.x, y: e.y, z: e.z }));
  const body = g.driver.view.soldier(me);
  return JSON.stringify({ frame: w.frame, heard: w.heard, made: w.made, shown: mag(body), server: mag(w.truth.soldier(me)), hud: document.querySelector('[data-ui="mag"]')?.textContent ?? "", picture: mine(g.driver.view), world: mine(w.truth), ahead: g.driver.ahead !== null, me: { x: body.x, y: body.y } });
})()`;

const read = (page: Page): Promise<Hands> => get<string>(page, READ).then((s) => JSON.parse(s) as Hands);

/** `n` frames at 60 a second, these command fields forced on each: the trigger of exactly these frames. */
const frames = (page: Page, n: number, command?: object): Promise<unknown> =>
  run(page, `(() => { for (let i = 0; i < ${n}; i++) { window.__hands.frame++; __scrim.debugStep(1 / 60, 60${command ? `, ${JSON.stringify(command)}` : ""}); } })()`);

const FIRE = { buttons: 1 };
/** The grenades' category (key 4). */
const GRENADES = 3;

async function hands(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await reopen(page, "map=dust-yard&bots=0v1&ai=0&ping=150");
  await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { fogOfWar: false }); g.applySettings(); __scrim.timeOfDay("golden"); })()`);
  await run(page, PROBE);
  // On the courtyard's sand, the south wall five and a half metres off: the aim is on its face (clear of the palm's crown).
  const [px, py] = [22.5, 21.5];
  await run(page, `__scrim.teleport(${px}, ${py}); __scrim.setAim(19.5, 27); __scrim.camera({ x: 21, y: 24.8, viewHeight: 10 })`);
  await frames(page, 90);
  const full = await read(page);
  check(full.shown === full.server && full.shown > 0 && Math.hypot(full.me.x - px, full.me.y - py) < 0.05, `the player stands where it was put, ${full.shown} rounds in the magazine`);

  // One round: the trigger is down for one frame.
  await frames(page, 1, FIRE);
  const click = await read(page);
  const said = click.heard.filter((e) => e.type === "shot");
  check(said.length === 1 && said[0]!.predicted && said[0]!.frame === click.frame, `the shot is heard on the frame of the click (${JSON.stringify(said)})`);
  check(click.made.length === 0 && click.server === full.server, `the server has made no shot yet (${click.server} rounds there)`);
  check(click.shown === full.shown - 1 && click.hud === String(full.shown - 1), `the count shown is one less at the click (${click.shown}; the HUD reads "${click.hud}")`);
  await shot(page, snap, "hands-click");
  // On until the server's word of it has come: its shot is not heard again, its impact is.
  let now = await read(page);
  for (let i = 0; i < 40 && !now.heard.some((e) => e.type === "impact"); i++) {
    await frames(page, 1);
    now = await read(page);
  }
  const impact = now.heard.find((e) => e.type === "impact");
  const line = now.heard.find((e) => e.type === "bullet");
  const made = now.made.find((e) => e.type === "shot");
  if (!impact || !line || !made) return fail(`the server's word of the round never came (${JSON.stringify(now.heard)})`);
  check(now.heard.filter((e) => e.type === "shot").length === 1, "the server's own copy of the shot is not heard again");
  console.log(`[net] one round at ping 150: clicked on frame ${click.frame}, the server made it ${made.frame - click.frame} frames later, its impact was heard ${impact.frame - click.frame} frames after the click`);
  console.log(`[net] the tracer for show ended at (${line.x.toFixed(2)}, ${line.y.toFixed(2)}); the server's round struck at (${impact.x.toFixed(2)}, ${impact.y.toFixed(2)}): ${(Math.hypot(line.x - impact.x, line.y - impact.y) * 100).toFixed(1)} cm apart`);
  check(impact.frame - click.frame >= 8, `the server's word comes a round trip and the buffer after the click (${impact.frame - click.frame} frames)`);
  await frames(page, 30);
  now = await read(page);
  check(now.shown === now.server && now.shown === full.shown - 1, `the server's count has come to the same (${now.server})`);

  // A burst, the trigger held: the frame after a round's click on which the server's holes of earlier rounds are on the wall.
  const before = now.heard.length;
  let burst = now;
  for (let i = 0; i < 90; i++) {
    await frames(page, 1, FIRE);
    burst = await read(page);
    const mine = burst.heard.slice(before);
    const struck = mine.filter((e) => e.type === "impact" && e.frame <= burst.frame - 3);
    const last = mine.filter((e) => e.type === "shot").at(-1);
    if (struck.length >= 2 && last && last.frame === burst.frame - 1) break;
  }
  {
    const mine = burst.heard.slice(before);
    const shots = mine.filter((e) => e.type === "shot");
    const lines = mine.filter((e) => e.type === "bullet");
    const struck = mine.filter((e) => e.type === "impact");
    check(shots.length >= 3 && shots.every((e) => e.predicted), `every round of the burst was heard at its click (${shots.length} rounds, ${shots.filter((e) => !e.predicted).length} from the server's word)`);
    check(struck.length >= 2 && burst.shown < burst.server, `the server is behind the picture: ${burst.server} rounds there, ${burst.shown} shown, ${struck.length} of its impacts heard`);
    const apart = struck.map((e, i) => (lines[i] ? Math.hypot(lines[i]!.x - e.x, lines[i]!.y - e.y) * 100 : Number.NaN));
    console.log(`[net] a burst: ${shots.length} rounds clicked, ${struck.length} of the server's impacts heard; each round's tracer for show against where the server put it: ${apart.map((d) => d.toFixed(0)).join(", ")} cm`);
  }
  await shot(page, snap, "hands-burst");
  await frames(page, 60);

  // A grenade: the belt raised, the pin pulled and held half a second, and let go — nine metres east, over the sand.
  await run(page, `__scrim.setAim(${px + 9}, ${py - 0.5}); __scrim.camera({ x: 24.6, y: 21.4, viewHeight: 6 })`);
  await frames(page, 1, { slot: GRENADES });
  await frames(page, 50);
  await frames(page, 30, FIRE);
  let thrown = await read(page);
  for (let i = 0; i < 10 && !thrown.heard.some((e) => e.type === "throw"); i++) {
    await frames(page, 1);
    thrown = await read(page);
  }
  const toss = thrown.heard.find((e) => e.type === "throw");
  if (!toss) return fail(`no throw was heard (${JSON.stringify(thrown.heard.slice(-4))})`);
  check(toss.predicted && toss.frame === thrown.frame, "the throw is heard on the frame the hand lets go");
  check(thrown.picture.length === 1 && thrown.picture[0]!.id >= STAND_IN && thrown.world.length === 0, `a grenade is in the picture on that frame, and the server has none (${JSON.stringify(thrown.picture)})`);
  // Three frames on it is out of the hand — and still the picture's alone.
  await frames(page, 3);
  let fly = await read(page);
  const out = fly.picture[0];
  check(fly.picture.length === 1 && !!out && out.id >= STAND_IN && fly.world.length === 0, `three frames on the server still has none (${fly.world.length})`);
  if (out) console.log(`[net] the stand-in, three frames after the throw: ${Math.hypot(out.x - fly.me.x, out.y - fly.me.y).toFixed(2)} m from the thrower, ${out.z.toFixed(2)} m up`);
  await shot(page, snap, "hands-throw");
  // On until the server's own is shown: one grenade in the picture on every frame, drawn where the stand-in is.
  let alone = true;
  let real = -1;
  for (let i = 0; i < 40 && real < 0; i++) {
    await frames(page, 1);
    fly = await read(page);
    alone &&= fly.picture.length === 1;
    real = fly.picture.find((e) => e.id < STAND_IN)?.id ?? -1;
  }
  const own = fly.picture[0];
  const truth = fly.world[0];
  const servers = fly.made.find((e) => e.type === "throw");
  if (real < 0 || !own || !truth || !servers) return fail(`the server's own grenade was never shown (${JSON.stringify(fly.picture)})`);
  check(alone && fly.ahead, "one grenade in the picture on every frame, and it is drawn ahead of the world as the server's own is shown");
  console.log(`[net] the server threw ${servers.frame - toss.frame} frames after the hand let go; its grenade was shown ${fly.frame - toss.frame} frames after — drawn ${Math.hypot(own.x - fly.me.x, own.y - fly.me.y).toFixed(2)} m out, where the stand-in is`);
  await shot(page, snap, "hands-handover");
  // And on until the picture has gone over to the server's own: still one grenade, every frame, until it goes off.
  let over = -1;
  for (let i = 0; i < 150 && fly.picture.length > 0; i++) {
    await frames(page, 1);
    fly = await read(page);
    if (fly.picture.length > 0) alone &&= fly.picture.length === 1 && fly.picture[0]!.id === real;
    if (over < 0 && !fly.ahead) over = fly.frame;
  }
  check(alone && over > 0, `one grenade — the server's own — on every frame until it went off; the picture had gone over to it ${over - toss.frame} frames after the throw`);
}

/** A row of the scoreboard as the page prints it: the name, and what its PING cell reads and how. */
interface PingRow {
  readonly name: string;
  readonly ping: string;
  readonly tone: string;
}

async function ping(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  // A server as `bun run server` makes one, with the machine's clock: it times its clients by it.
  const server = serve({ mode: "tdm", bots: "3v3", maxPlayers: 4, name: "Friday night" }, true);
  const others: HeadlessClient[] = [];
  const beats: ReturnType<typeof setInterval>[] = [];
  try {
    // The page joins as Ada, its link made to take 64 ms; two headless clients over worse ones.
    await reopenLive(page, `join=${encodeURIComponent(`ws://${server.address}`)}&name=Ada&side=auto&ping=64&netgraph=0`);
    await page.waitForFunction("__scrim.ext.server.status().you >= 0", null, { timeout: 60_000, polling: 50 });
    for (const [name, net, seed] of [
      ["Bo", { ping: 150, jitter: 20, seed: 3 }, 3],
      ["Cy", { ping: 240, seed: 5 }, 5],
    ] as const) {
      const c = await HeadlessClient.join(server.address, name, { net });
      others.push(c);
      c.enter();
      const play = wander(seed);
      beats.push(setInterval(() => c.advance(1 / 64, play), 1000 / 64));
    }
    await page.waitForFunction("__scrim.game.latency !== null && __scrim.game.latency.size >= 3", null, { timeout: 30_000, polling: 100 });
    // (A figure is the quickest of two seconds' echoes: once those have been made on every link, it is the link's.)
    await page.waitForTimeout(3000);
    const figures = await get<Record<string, number>>(page, `(() => { const g = __scrim.game; const out = {}; for (const s of g.driver.view.state.roster ?? []) if (g.latency.has(s.id)) out[s.name] = g.latency.get(s.id); return out; })()`);
    console.log(`[net] the server's figures, as the page was told them: ${JSON.stringify(figures)}`);
    check(figures.Ada !== undefined && figures.Ada >= 64 && figures.Ada <= 90, `Ada's round trip is her link's 64 ms and what the page adds (${figures.Ada})`);
    check(figures.Bo !== undefined && figures.Bo >= 130 && figures.Bo <= 185, `Bo's is the quickest of 150 ± 20 (${figures.Bo})`);
    check(figures.Cy !== undefined && figures.Cy >= 240 && figures.Cy <= 265, `Cy's is 240 (${figures.Cy})`);
    await page.keyboard.down("Tab");
    // (Waited for by the board itself, not by the clock: a busy machine draws few frames, and a frame prints it.)
    await page.waitForFunction(`document.querySelectorAll(".score-row").length >= 6 && !document.querySelector('[data-ui="scoreboard"]').hidden`, null, { timeout: 60_000, polling: 50 });
    await page.waitForTimeout(500);
    const rows = await get<PingRow[]>(page, `[...document.querySelectorAll(".score-row")].map((tr) => ({ name: tr.querySelector(".score-name").textContent, ping: tr.querySelector(".c-ping").textContent, tone: tr.querySelector(".c-ping").dataset.tone }))`);
    console.log(`[net] the scoreboard's PING column: ${rows.map((r) => `${r.name} ${r.ping} (${r.tone})`).join(", ")}`);
    const of = (name: string): PingRow | undefined => rows.find((r) => r.name === name);
    check(rows.length === 6, `everyone has a row (${rows.length})`);
    check(of("Ada")?.tone === "ok" && Math.abs(Number(of("Ada")?.ping) - figures.Ada!) <= 12, `Ada's own row reads her figure (${of("Ada")?.ping})`);
    check(of("Bo")?.tone === "warn", `Bo's reads amber (${of("Bo")?.ping})`);
    check(of("Cy")?.tone === "bad", `Cy's reads red (${of("Cy")?.ping})`);
    const bots = rows.filter((r) => !["Ada", "Bo", "Cy"].includes(r.name));
    check(bots.length === 3 && bots.every((r) => r.ping === "BOT" && r.tone === "bot"), `the bots read BOT (${bots.map((r) => r.ping).join(", ")})`);
    const heads = await get<string[]>(page, `[...document.querySelectorAll(".score-table")].map((t) => [...t.querySelectorAll("th")].at(-1).textContent)`);
    check(heads.length === 2 && heads.every((h) => h === "Ping"), `each team's table ends on PING (${heads.join(", ")})`);
    await shot(page, snap, "scoreboard-ping");
    await page.keyboard.up("Tab");
  } finally {
    for (const beat of beats) clearInterval(beat);
    for (const c of others) c.leave();
    server.stop();
  }
}

export const NET_SCENARIOS: Scenarios = { "net-graph": graph, "net-duel": duel, "net-hands": hands, "net-ping": ping };
