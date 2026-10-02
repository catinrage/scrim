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
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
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

export const NET_SCENARIOS: Scenarios = { "net-graph": graph, "net-duel": duel };
