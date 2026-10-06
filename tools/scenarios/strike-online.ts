/**
 * Strike over a link, from a joined player's screen (docs/plan M6, M8): a real server on a port of this machine
 * playing Strike on Dust Strike — server/dedicated.ts behind server/ws-host.ts, on its own 64 Hz loop — and the page
 * in its match as Ada, an attacker, over a link made to take 64 ms (`?join=…&side=0&ping=64`). The world is staged on
 * the server, as a test sets a scene (who carries the bomb, where Ada stands, who falls); everything else is the
 * page's own keys and what the server sends it.
 *
 *   buy:    the first round's freeze, the buy list open — a pistol bought with the list's own key, its row marked, the
 *           money the server's answer
 *   plant:  Site A, the bomb raised with key 8 and Fire held: the dial halfway, the keypad under the player's hands
 *   watch:  down, the camera on a living team mate — the watch line, the mate's side's eyes
 *
 * STRIKE_ONLINE_SHOTS=buy,watch: only those. Every check logs `[strike-online] ok: …` and fails the run otherwise.
 *
 * Its page draws few frames at first on a backend that builds each program at its first draw (WSL's d3d12: seconds a
 * program), and a page that draws no frame for a while is a client that falls behind its server and catches up — its
 * HUD read in the meanwhile is the last frame's. So the page is warmed up on Dust Strike itself, every step waits for
 * what it needs to be so (the page in step with the server, the purse at the server's figure), and only then reads.
 *
 *   bun tools/shot.ts strike-online [outDir]
 */
import type { Page } from "playwright-core";
import { STRIKE_SPOTS } from "../../src/maps/dust-strike";
import { applyDamage } from "../../src/sim/damage/damage";
import type { Sim } from "../../src/sim/sim";
import { strikeOf } from "../../src/sim/strike/state";
import { fail, reopenLive, run, type Scenarios } from "./common";
import { serve } from "./served";
import { settle } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[strike-online] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;
const until = (page: Page, js: string, timeout = 60_000): Promise<unknown> => page.waitForFunction(js, null, { timeout, polling: 50 });

/**
 * Wait until the page keeps up with `sim`'s server: its replica within a few ticks of the server's, a second on end (a
 * page that has drawn no frame for a while is far behind, and catches up). Fails after `seconds`.
 */
async function inStep(page: Page, sim: Sim, seconds = 90): Promise<void> {
  let steady = 0;
  for (let waited = 0; waited < seconds * 1000; waited += 250) {
    const behind = sim.state.tick - ((await run(page, "__scrim.game.driver.view.state.tick")) as number);
    steady = behind >= 0 && behind < 12 ? steady + 1 : 0;
    if (steady >= 4) return;
    await page.waitForTimeout(250);
  }
  fail(`the page never kept up with its server for a second in ${seconds} s`);
}

/** What the page shows of the round, its purse and its list, its dial, and whom it watches. */
interface Shown {
  you: number;
  phase: string;
  money: number | null;
  open: boolean;
  said: string;
  bought: string[];
  channel: string;
  progress: number;
  watched: number;
  watchLine: string;
}
const shown = (page: Page): Promise<Shown> =>
  get<Shown>(
    page,
    `(() => { const g = __scrim.game; const st = g.driver.view.state; const me = g.driver.view.soldier(g.localId); const s = __scrim.ext.strike.state(); const q = (x) => document.querySelector(x);
      const up = (x) => { const n = q(x); return !!n && !n.hidden; };
      return { you: g.localId, phase: st.mode.state.phase, money: s.money, open: s.open, said: s.said, bought: (me?.bought ?? []).map((p) => p.buy),
        channel: up('[data-ui="channel"]') ? (q('[data-ui="channel-label"]')?.textContent ?? "").trim() : "", progress: me?.busy ? 1 - me.busy.left / me.busy.total : -1,
        watched: __scrim.ext.deadView.state().watched, watchLine: up('[data-ui="dead-view"]') ? (q('[data-ui="dead-view"]')?.textContent ?? "").trim() : "" }; })()`,
  );

/** The bomb's item moved to soldier `to` on the server, between two of its ticks (a scene set by hand, as the bomb's own scenario does). */
function handTo(sim: Sim, to: number): void {
  const carrier = sim.state.soldiers.find((s) => s.items.some((i) => i.def === "c4"));
  const me = sim.soldier(to);
  if (!carrier || !me || carrier.id === to) return;
  const k = carrier.items.findIndex((i) => i.def === "c4");
  const [it] = carrier.items.splice(k, 1);
  if (carrier.hand === it!.uid) carrier.hand = -1;
  me.items.push(it!);
}

export const STRIKE_ONLINE_SCENARIOS: Scenarios = {
  async "strike-online"(page, snap) {
    const wanted = (process.env.STRIKE_ONLINE_SHOTS ?? "buy,plant,watch").split(",");
    const still = async (name: string): Promise<void> => {
      if (!wanted.includes(name)) return;
      await settle(page);
      await page.waitForTimeout(300);
      await snap(`online-${name}`);
    };
    // Three a side; the bots stand (the scene is the server's to set) until the last still.
    // (A long freeze: the page may take a while to keep up with its server before it buys.)
    const server = serve({ mode: "strike", map: "dust-strike", bots: "3v3", maxPlayers: 4, name: "Friday night", rules: { botsAi: false }, modeOptions: { freezeTime: 60, roundTime: 115, overTime: 3, buyTime: 20 } }, true);
    const sim = server.dedicated.match.sim;
    try {
      await reopenLive(page, `join=${encodeURIComponent(`ws://${server.address}`)}&name=Ada&side=0&ping=64&netgraph=0`);
      await until(page, "__scrim.ext.server.status().you >= 0", 120_000);
      const me = (await shown(page)).you;
      check(sim.soldier(me)?.name === "Ada" && sim.soldier(me)?.team === 0, `the page plays on the server as Ada, a Raider (${sim.soldier(me)?.name}, team ${sim.soldier(me)?.team})`);

      // The freeze: the list opened with its key (B), a pistol bought with its row's number; the money is the server's.
      await until(page, `__scrim.game.driver.view.state.mode.state.phase === "freeze" && __scrim.ext.strike.state().buy`);
      await inStep(page, sim);
      await page.keyboard.press("KeyB");
      await until(page, "__scrim.ext.strike.state().open");
      await page.keyboard.press("Digit2");
      // Bought on the server; then the page's purse — what its HUD prints — at the server's figure.
      for (let waited = 0; sim.soldier(me)!.bought.length === 0 && waited < 30_000; waited += 100) await page.waitForTimeout(100);
      const paid = sim.soldier(me)!.money;
      await until(page, `__scrim.ext.strike.state().money === ${paid} && __scrim.game.driver.view.soldier(__scrim.game.localId).bought.length === 1`, 30_000);
      await inStep(page, sim);
      const buying = await shown(page);
      console.log(`[strike-online] buy: ${JSON.stringify(buying)}`);
      check(buying.open && buying.phase === "freeze" && buying.bought.join() === "p250" && buying.money === paid && paid === 500, `the list open in the freeze, the P250 bought, the money the server's ($${buying.money})`);
      await still("buy");
      await page.keyboard.press("KeyB");

      // Live: in Site A with the bomb, key 8 and Fire held — the dial halfway.
      await until(page, `__scrim.game.driver.view.state.mode.state.phase === "live"`, 60_000);
      handTo(sim, me);
      sim.dispatch({ type: "teleport", id: me, x: STRIKE_SPOTS.siteA.x, y: STRIKE_SPOTS.siteA.y });
      for (const s of sim.state.soldiers) if (s.team === 1) sim.dispatch({ type: "teleport", id: s.id, x: STRIKE_SPOTS.defenders.x, y: STRIKE_SPOTS.defenders.y });
      await until(page, `Math.hypot(__scrim.game.driver.view.soldier(__scrim.game.localId).x - ${STRIKE_SPOTS.siteA.x}, __scrim.game.driver.view.soldier(__scrim.game.localId).y - ${STRIKE_SPOTS.siteA.y}) < 0.5`, 30_000);
      await inStep(page, sim);
      await page.mouse.move(900, 330);
      await page.keyboard.press("Digit8");
      await page.waitForTimeout(900);
      await page.mouse.down();
      await until(page, `(() => { const me = __scrim.game.driver.view.soldier(__scrim.game.localId); return !!me.busy && 1 - me.busy.left / me.busy.total > 0.5; })()`, 30_000);
      const planting = await shown(page);
      console.log(`[strike-online] plant: ${JSON.stringify(planting)}`);
      check(planting.channel !== "" && planting.progress > 0.45 && planting.progress < 0.8, `the dial is up and halfway, its label said (${planting.channel}, ${planting.progress.toFixed(2)})`);
      await still("plant");
      await until(page, `__scrim.game.driver.view.state.entities.some((e) => e.kind === "bomb" && e.state === "planted")`, 30_000);
      await page.mouse.up();
      check(strikeOf(sim.state)!.objective.what === "planted", `the server has it planted (${strikeOf(sim.state)!.objective.what})`);

      // Down: the bots think again, and Ada falls; the camera goes to a living team mate.
      sim.dispatch({ type: "setRules", rules: { botsAi: true } });
      const mate = sim.state.soldiers.find((s) => s.team === 0 && s.id !== me && s.alive)!;
      sim.dispatch({ type: "teleport", id: mate.id, x: STRIKE_SPOTS.siteA.x - 2, y: STRIKE_SPOTS.siteA.y + 2 });
      applyDamage(sim, me, { attackerId: -1, source: "world", damage: 500, angle: 0, x: STRIKE_SPOTS.siteA.x, y: STRIKE_SPOTS.siteA.y, z: 1, type: "bullet", penetration: 0, byId: -1, fromAbove: false });
      await until(page, `__scrim.ext.deadView.state().watched >= 0`, 30_000);
      await inStep(page, sim);
      await page.waitForTimeout(1000);
      const watching = await shown(page);
      console.log(`[strike-online] watch: ${JSON.stringify(watching)}`);
      check(sim.state.soldiers.some((s) => s.id === watching.watched && s.team === 0 && s.alive) && /^Watching /i.test(watching.watchLine), `down, the camera on a living team mate, the line says whom (${watching.watched}: ${watching.watchLine})`);
      await still("watch");
    } finally {
      server.stop();
    }
  },
};
