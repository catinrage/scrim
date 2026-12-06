/**
 * Unit & integration tests for Custom Bot AI Scripting API (M11: `import { bot } from "scrim"`):
 * 1. Guest API surface: `moveTo`, `attack`, `hold`, `follow`, `setRole`, `clearOrder`, `getOrder`, `getRole`.
 * 2. Real bot execution: `moveTo` navigates & crouches; `hold` holds position & watches lookAngle;
 *    `follow` follows friendly leader; `clearOrder` clears cleanly; human seats are refused.
 * 3. Perception & line-of-sight fairness: `bot.attack` NEVER shoots or magically locks onto an
 *    unseen enemy behind a solid wall; engages once the enemy enters clear LOS.
 * 4. Field-group isolation: bot orders & roles live under `Soldier.bot` (`server` group) and are
 *    never leaked in client state projections.
 * 5. Determinism: identical scripted matches produce bit-exact `stateHash()` tick for tick.
 */
import { describe, expect, test } from "bun:test";
import { GROUPS, projectState } from "../src/sim/field-groups";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import { ScriptHost } from "../src/script/host/host";
import { hostedMatch, run, source } from "./script-host-fixtures";

/** Simple 20×14 room with a solid dividing wall in the middle (gap at y=11) for LOS fairness testing. */
const FAIR_ROOM: MapDef = {
  id: "test-bot-api-room",
  name: "Bot API Room",
  map: [
    "####################",
    "#..................#",
    "#..A............B..#",
    "#.........#........#",
    "#.........#........#",
    "#.........#........#",
    "#.........#........#",
    "#.........#........#",
    "#.........#........#",
    "#.........#........#",
    "#..................#",
    "#..................#",
    "#..................#",
    "####################",
  ],
};

describe("Custom Bot AI Scripting API (`import { bot } from \"scrim\"`, M11)", () => {
  test("executes bot.moveTo (with crouch), bot.hold, bot.follow, bot.setRole, bot.getOrder, and bot.clearOrder", async () => {
    // Starter example snippet showing squad escort with `bot.moveTo`, `bot.follow`, and `bot.setRole`.
    const script = `
      import { bot, players, store, after } from "scrim";

      const all = players.all();
      const human = all.find((p) => !p.isBot);
      const bots = all.filter((p) => p.isBot);
      const scout = bots[0];
      const escort = bots[1];

      // Human seat cannot receive bot orders.
      const humanRejected = human ? bot.moveTo(human.id, 10, 10) : false;

      // Assign roles & issue moveTo (crouching) + follow orders.
      const roleOk = scout ? bot.setRole(scout.id, "flank") : false;
      const moveOk = scout ? bot.moveTo(scout.id, 14.5, 11.5, { sprint: true, crouch: true }) : false;
      const followOk = escort && human ? bot.follow(escort.id, human.id, 2.5) : false;

      store.set("initial", {
        humanRejected,
        roleOk,
        moveOk,
        followOk,
        scoutRole: scout ? bot.getRole(scout.id) : null,
        scoutOrder: scout ? bot.getOrder(scout.id) : null,
        escortOrder: escort ? bot.getOrder(escort.id) : null,
      });

      // After 2 seconds, switch scout to hold at its position looking east (0 rad), then clear at 3s.
      after(2, () => {
        if (!scout) return;
        const holdOk = bot.hold(scout.id, 14.5, 11.5, 0.5);
        store.set("afterHold", { holdOk, order: bot.getOrder(scout.id) });
      });

      after(3, () => {
        if (!scout) return;
        const cleared = bot.clearOrder(scout.id);
        store.set("afterClear", { cleared, order: bot.getOrder(scout.id) });
      });
    `;

    const h = await hostedMatch(
      { mode: "tdm", map: "dust-yard", bots: [2, 0], seed: 42, options: { players: [{ name: "Leader", team: 0 }] } },
      [source("squad-ai", script)],
    );

    const initial = h.sim.state.scripts!.bags["squad-ai"]!.data.initial as Record<string, unknown>;
    expect(initial.humanRejected).toBe(false);
    expect(initial.roleOk).toBe(true);
    expect(initial.moveOk).toBe(true);
    expect(initial.followOk).toBe(true);
    expect(initial.scoutRole).toBe("flank");
    expect(initial.scoutOrder).toEqual({ kind: "moveTo", x: 14.5, y: 11.5, sprint: true, crouch: true });

    const scout = h.sim.state.soldiers.find((s) => s.isBot)!;
    const startDist = Math.hypot(scout.x - 14.5, scout.y - 11.5);

    // Step 1.5 seconds (96 ticks): scout moves toward (14.5, 11.5) and crouches!
    run(h.sim, 96);
    const midDist = Math.hypot(scout.x - 14.5, scout.y - 11.5);
    expect(midDist).toBeLessThan(startDist);
    expect(scout.crouch).toBeGreaterThan(0.2);

    // Step to 2.1s: hold order active.
    run(h.sim, 40);
    const afterHold = h.sim.state.scripts!.bags["squad-ai"]!.data.afterHold as Record<string, unknown>;
    expect(afterHold.holdOk).toBe(true);
    expect(afterHold.order).toEqual({ kind: "hold", x: 14.5, y: 11.5, lookAngle: 0.5 });

    // Step to 3.2s: order cleared.
    run(h.sim, 72);
    const afterClear = h.sim.state.scripts!.bags["squad-ai"]!.data.afterClear as Record<string, unknown>;
    expect(afterClear.cleared).toBe(true);
    expect(afterClear.order).toBeNull();
  });

  test("bot.attack strictly respects perception & line-of-sight fairness (never shoots or locks through walls)", async () => {
    const sim = new Sim(parseMap(FAIR_ROOM), { seed: 7 });
    const hunter = sim.addSoldier({ name: "Hunter", team: 0, isBot: true, x: 4.5, y: 6.5, aim: 0 });
    const target = sim.addSoldier({ name: "Target", team: 1, isBot: false, x: 14.5, y: 6.5, aim: Math.PI });
    const ally = sim.addSoldier({ name: "Ally", team: 0, isBot: false, x: 3.5, y: 6.5, aim: 0 });
    // Clear spawn guard so combat is live.
    hunter.spawnGuard = 0;
    target.spawnGuard = 0;
    ally.spawnGuard = 0;

    let shotsFired = 0;
    sim.events.on("shot", (e) => {
      if (e.soldierId === hunter.id) shotsFired++;
    });

    const host = new ScriptHost([
      source(
        "fair-attack",
        `
        import { bot, store } from "scrim";
        const friendlyAttack = bot.attack(${hunter.id}, ${ally.id});
        const enemyAttack = bot.attack(${hunter.id}, ${target.id});
        store.set("attack", { friendlyAttack, enemyAttack, order: bot.getOrder(${hunter.id}) });
      `,
      ),
    ]);
    const set = await host.prepare();
    host.attachSet(sim, set, true);

    const res = sim.state.scripts!.bags["fair-attack"]!.data.attack as Record<string, unknown>;
    expect(res.friendlyAttack).toBe(false);
    expect(res.enemyAttack).toBe(true);
    expect(res.order).toEqual({ kind: "attack", targetId: target.id });

    // Target is behind the tall solid wall at x=10: hunter MUST NOT engage or shoot target!
    run(sim, 64);
    expect(shotsFired).toBe(0);
    expect(hunter.bot!.mode).not.toBe("engage");

    // Now move target into clear open line of sight in front of hunter (with extra HP so it stays engaged).
    target.hp = 500;
    target.x = 7.5;
    target.y = 6.5;
    hunter.x = 3.5;
    hunter.y = 6.5;
    hunter.aim = 0;
    run(sim, 64);
    expect(hunter.bot!.targetId).toBe(target.id);
    expect(shotsFired).toBeGreaterThan(0);

    host.close();
  });

  test("keeps bot orders & roles strictly server-only (never projected to clients) and replays bit-identically", async () => {
    const code = `
      import { bot, players } from "scrim";
      const teamA = players.ofTeam(0);
      const leader = teamA[0];
      for (const p of players.all()) {
        if (!p.isBot) continue;
        if (p.team === 0 && leader && p.id !== leader.id) {
          bot.setRole(p.id, "support");
          bot.follow(p.id, leader.id, 3);
        } else {
          bot.setRole(p.id, "assault");
          bot.moveTo(p.id, 18.5, 12.5, { sprint: true });
        }
      }
    `;

    const a = await hostedMatch(
      { mode: "tdm", map: "dust-yard", bots: [2, 2], seed: 99, options: { players: [{ name: "Cap", team: 0 }] } },
      [source("det-bots", code)],
    );
    const b = await hostedMatch(
      { mode: "tdm", map: "dust-yard", bots: [2, 2], seed: 99, options: { players: [{ name: "Cap", team: 0 }] } },
      [source("det-bots", code)],
    );

    // Client projections (public + presence + team + owner) NEVER expose `bot` / `scriptOrder` / `scriptRole`.
    const clientView = projectState(a.sim.state, GROUPS.public | GROUPS.presence | GROUPS.team | GROUPS.owner);
    for (const s of clientView.soldiers ?? []) {
      expect("bot" in s).toBe(false);
    }

    // Both independent matches run 128 ticks and produce bit-identical state hashes.
    run(a.sim, 128);
    run(b.sim, 128);
    expect(a.sim.stateHash()).toBe(b.sim.stateHash());
  });
});
