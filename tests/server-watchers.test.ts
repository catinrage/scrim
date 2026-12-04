/**
 * Who only watches is sent what its mode lets a watcher know (D23; sim/teams/modes.ts `watchers`): in Strike, what
 * the side it watches with knows — through the eyes of the team mate it follows (sim/perception/player.ts
 * `sideWatchView`: as the side's dead watch, never its rivals) — and nothing of the other side's but what those eyes
 * see. A spectator with no side is sent everything, Strike's too (CS's spectator team, where the match allows them:
 * mp.allow_spectators) — refused in words where it does not.
 */
import { describe, expect, test } from "bun:test";
import { playerView, viewSeesSoldier } from "../src/sim/perception/player";
import type { SimState, Soldier } from "../src/sim/state";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { held, type Held } from "./holding-fixtures";

const QUICK = { freezeTime: 1, roundTime: 60, overTime: 1, buyTime: 2 } as const;

/** A round of Strike under way with two Raiders bots and one of the Task Force, and Ada come late: she watches with the Raiders. */
function watching(): { h: Held; ada: ReturnType<Held["join"]> } {
  const h = held({ mode: "strike", map: "dust-yard", bots: "2v1", maxPlayers: 3, modeOptions: QUICK });
  for (let i = 0; i < 300 && strikeOf(h.dedicated.match.sim.state)!.phase !== STRIKE_PHASE.Live; i++) h.pass(1 / 64);
  const ada = h.join("Ada");
  ada.ready(0);
  h.pass(2 / 64);
  return { h, ada };
}

/** What the server holds that `name`'s seat has of the match. */
const shareOf = (h: Held, name: string): SimState => h.dedicated.match.heldBy(h.seat(name)) as SimState;

describe("a watcher on a side", () => {
  test("is sent its side and what its side knows of the other — its eyes, its sightings —, and nothing more: no body out of them, no purse of theirs", () => {
    const { h, ada } = watching();
    const sim = h.dedicated.match.sim;
    expect(ada.driver.watch).toBe(0);
    const raiders = sim.state.soldiers.filter((s) => s.team === 0);
    const enemy = sim.state.soldiers.find((s) => s.team === 1)!;
    const followed = raiders[0]!;
    const place = (s: Soldier, x: number, y: number): void => {
      sim.dispatch({ type: "teleport", id: s.id, x, y });
      h.dedicated.match.sync();
      h.pass(2 / 64);
    };
    /** Does any Raider know the enemy's body — its own eyes (each one's view: the oracle), or the side's sightings? */
    const sideKnows = (): boolean => raiders.some((r) => viewSeesSoldier(sim, playerView(sim, r.id), enemy)) || sim.state.sightings.some((r) => r.team === 0 && r.id === enemy.id && r.seen);
    const inShare = (): boolean => shareOf(h, "Ada").soldiers.some((s) => s.id === enemy.id);
    // Far from every Raider, out of their sight: not in her share — though it is in the match.
    place(enemy, sim.map.data.w - 2, sim.map.data.h - 2);
    expect([sideKnows(), inShare()]).toEqual([false, false]);
    // A stride from the mate she follows: in it.
    place(enemy, followed.x + 1.5, followed.y);
    expect([sideKnows(), inShare()]).toEqual([true, true]);
    const share = shareOf(h, "Ada");
    // Her own side, whole as a friend knows it; the other side's money never; and her replica is that share.
    expect(raiders.every((r) => share.soldiers.some((s) => s.id === r.id))).toBe(true);
    // (A field it may not know is at rest in its copy: no purse at all.)
    expect([enemy.money > 0, share.soldiers.find((s) => s.id === enemy.id)?.money ?? 0]).toEqual([true, 0]);
    expect(ada.same()).toBe(true);
  });

  test("follows whom it asks among its side (mp.spectate) — never one of the other side, and no free camera where Strike gives its dead none", () => {
    const { h, ada } = watching();
    const sim = h.dedicated.match.sim;
    const [first, second] = sim.state.soldiers.filter((s) => s.team === 0);
    const enemy = sim.state.soldiers.find((s) => s.team === 1)!;
    const view = (ask: { follow: number; free: boolean }) => playerView(sim, -1, undefined, ask, 0);
    expect([view({ follow: -1, free: false }).follows, view({ follow: second!.id, free: false }).follows]).toEqual([first!.id, second!.id]);
    expect([view({ follow: enemy.id, free: false }).follows === enemy.id, view({ follow: -1, free: true }).free]).toEqual([false, false]);
    // What its client asks is the server's to judge: the seat keeps the ask, and its view is that mate's eyes and ear.
    ada.driver.watchAs({ follow: second!.id, free: false });
    h.pass(1 / 64);
    const asked = h.seat("Ada").watch!;
    const seen = view(asked);
    expect([asked.follow, seen.follows, seen.hears, seen.count >= 1, seen.eyes[0]!.x]).toEqual([second!.id, second!.id, [second!.id], true, second!.x]);
    // Nobody of its side standing: no eyes, no ear — it knows its side, and sees nothing.
    for (const s of [first!, second!]) s.alive = false;
    const none = view(asked);
    expect([none.count, none.hears, none.all]).toEqual([0, [], false]);
  });

  test("in competitive Strike, side-less omniscient spectating is refused even when allowSpectators is enabled (side-bound only), while Team Deathmatch still sends spectators everything", () => {
    const s = held({ mode: "strike", map: "dust-yard", bots: "1v1", maxPlayers: 2, modeOptions: QUICK, rules: { botsAi: false, allowSpectators: false } });
    const eve = s.join("Eve");
    eve.watch();
    expect([eve.driver.waiting, eve.driver.sides?.refused]).toEqual([true, "This match allows no spectators."]);
    s.dedicated.run("mp.allow_spectators 1");
    // Side-less watch in competitive Strike (watchers: "side") must refuse instead of granting omniscient -1 vision.
    eve.watch();
    expect([eve.driver.waiting, eve.driver.sides?.refused]).toEqual([true, "Pick a side to watch in this match."]);
    // With a side it names, it watches with that side, as the side's dead do.
    const fay = s.join("Fay", "10.0.0.2");
    fay.watch(1);
    expect([fay.driver.watcher, fay.you]).toEqual([{ side: 1, waits: false }, -1]);
    // Unrestricted modes (TDM) still hand out omniscient full-match spectating.
    const t = held();
    const cy = t.join("Cy");
    cy.watch();
    t.pass(1);
    const share = shareOf(t, "Cy");
    expect([cy.driver.watcher, share.soldiers.length, t.dedicated.match.sim.state.soldiers.length]).toEqual([{ side: -1, waits: false }, 4, 4]);
    expect(t.log.some((l) => l === 'ready: "Cy" (client 1) watches; 1 watching')).toBe(true);
  });
});
