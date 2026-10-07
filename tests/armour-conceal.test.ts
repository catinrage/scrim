/**
 * Armour that hides (sim/armour/conceal.ts, through the sight rule: sim/perception/sight.ts, sim/veil.ts): the stealth
 * suit's cloak — see-through to its enemies, made out only within 6 m or for a second after it fires, never on their
 * radar, not sent beyond — and the ghillie's lie-still — crouched and still, made out only within 6 m; up or moving,
 * as anyone; it notes the floor under it.
 */
import { describe, expect, test } from "bun:test";
import { STEALTH_CLOAK } from "../src/sim/content/armour";
import { visibleEnemy } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { applyStatus } from "../src/sim/damage/status";
import { createKnowledge, stateFor } from "../src/sim/interest";
import { FLOOR } from "../src/sim/map-types";
import { canSee, playerView, viewSeesSoldier } from "../src/sim/perception";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { sightingOf, teamSees } from "../src/sim/team-sight";
import { TICK_DT } from "../src/sim/types";
import { cloakLabel } from "../src/sim/armour/conceal";
import { RadarContacts } from "../src/ui/radar-contacts";
import { addAt, arm, cmd, rangeSim, runTicks } from "./sim-fixtures";

/** A wearer of `piece` (team 1) at x = 30.5 and an enemy (team 0) `d` m west of it, facing it: a player, or a bot. */
function pair(piece: string, d: number, bot = false): { sim: Sim; wearer: Soldier; enemy: Soldier } {
  const sim = rangeSim({ rules: { botsAi: false } });
  const wearer = addAt(sim, 30.5, 4.5, { team: 1, aim: Math.PI });
  sim.give(wearer.id, piece);
  const enemy = addAt(sim, 30.5 - d, 4.5, { team: 0, aim: 0, isBot: bot });
  return { sim, wearer, enemy };
}

/** Ticks of `seconds`, `s` doing what `part` says (everyone else idle). */
const hold = (sim: Sim, s: Soldier, seconds: number, part: Parameters<typeof cmd>[0] = {}): void => {
  runTicks(sim, Math.round(seconds / TICK_DT), () => new Map([[s.id, cmd({ aimAngle: s.aim, ...part })]]));
};

/** Is `s`'s body in what a server sends `viewer`'s player? */
const sent = (sim: Sim, viewer: Soldier, s: Soldier): boolean => stateFor(sim, playerView(sim, viewer.id), createKnowledge(sim)).state.soldiers.some((o) => o.id === s.id);

describe("the stealth suit", () => {
  test("see-through to its enemies: a fifth of it still, two fifths moving, whole for a second after it fires", () => {
    const { sim, wearer } = pair("stealth-suit", 10);
    hold(sim, wearer, 0.1);
    expect([wearer.cloak, wearer.stealth]).toEqual([6, expect.closeTo(0.8, 12)]);
    expect(cloakLabel(wearer)).toBe("Cloaked");
    hold(sim, wearer, 0.5, { moveY: 1 });
    expect(wearer.stealth).toBeCloseTo(0.6, 12);
    // A shot: whole at once, for a second.
    arm(sim, wearer, "sidearm");
    hold(sim, wearer, 0.1, { buttons: BUTTON.Fire });
    expect([wearer.cloak, wearer.stealth, cloakLabel(wearer)]).toEqual([0, 0, ""]);
    hold(sim, wearer, 0.8);
    expect(wearer.cloak).toBe(0);
    hold(sim, wearer, 0.3);
    expect([wearer.cloak, wearer.stealth]).toEqual([6, expect.closeTo(1 - STEALTH_CLOAK.opacity.still, 12)]);
  });

  test("its enemies make it out within 6 m alone — players and bots, by the one rule — or while it shows after a shot", () => {
    for (const bot of [false, true]) {
      const near = pair("stealth-suit", 5, bot);
      hold(near.sim, near.wearer, 0.1);
      expect({ bot, near: canSee(near.sim, near.enemy, near.wearer) }).toEqual({ bot, near: true });
      const far = pair("stealth-suit", 9, bot);
      hold(far.sim, far.wearer, 0.1);
      expect({ bot, far: canSee(far.sim, far.enemy, far.wearer) }).toEqual({ bot, far: false });
      if (bot) expect(visibleEnemy(far.sim, far.enemy)).toBeNull();
      // Its shot gives it away for a second: seen from anywhere it would be.
      arm(far.sim, far.wearer, "sidearm");
      hold(far.sim, far.wearer, 0.1, { buttons: BUTTON.Fire });
      expect({ bot, fired: canSee(far.sim, far.enemy, far.wearer) }).toEqual({ bot, fired: true });
      if (bot) expect(visibleEnemy(far.sim, far.enemy)?.id).toBe(far.wearer.id);
    }
  });

  test("not sent at all beyond 6 m; within it, sent with its see-through share; its friends know it as ever", () => {
    const { sim, wearer, enemy } = pair("stealth-suit", 9);
    const friend = addAt(sim, 20.5, 4.5, { team: 1 });
    hold(sim, wearer, 0.1);
    expect([viewSeesSoldier(sim, playerView(sim, enemy.id), wearer), sent(sim, enemy, wearer), sent(sim, friend, wearer)]).toEqual([false, false, true]);
    enemy.x = wearer.x - 5;
    hold(sim, wearer, 0.1);
    expect(sent(sim, enemy, wearer)).toBe(true);
    const told = stateFor(sim, playerView(sim, enemy.id), createKnowledge(sim)).state.soldiers.find((o) => o.id === wearer.id)!;
    expect([told.stealth, told.cloak, told.items.some((it) => it.def === "stealth-suit")]).toEqual([expect.closeTo(0.8, 12), 6, true]);
  });

  test("never on an enemy radar: seen close by, its enemies' team has no sighting of it — by eye, or spotted", () => {
    const { sim, wearer, enemy } = pair("stealth-suit", 3);
    hold(sim, wearer, 0.2);
    expect(canSee(sim, enemy, wearer)).toBe(true);
    expect([teamSees(sim.state, enemy.team, wearer.id), sightingOf(sim.state, enemy.team, wearer.id)]).toEqual([false, undefined]);
    applyStatus(sim, wearer, "spotted", 1, { source: "flare", by: enemy.id });
    hold(sim, wearer, 0.1);
    expect(sightingOf(sim.state, enemy.team, wearer.id)).toBeUndefined();
    expect(sim.state.sightings.some((r) => r.id === wearer.id)).toBe(false);
    // What its team had of it before it put the suit on is forgotten.
    const bare = pair("vest-light", 3);
    hold(bare.sim, bare.wearer, 0.1);
    expect(teamSees(bare.sim.state, bare.enemy.team, bare.wearer.id)).toBe(true);
    bare.sim.give(bare.wearer.id, "stealth-suit");
    hold(bare.sim, bare.wearer, 0.1);
    expect(sightingOf(bare.sim.state, bare.enemy.team, bare.wearer.id)).toBeUndefined();
  });

  test("not on the radar of an enemy who sees it close by: its own eye's blip neither", () => {
    const { sim, wearer, enemy } = pair("stealth-suit", 4);
    const bare = addAt(sim, 26.5, 2.5, { team: 1 });
    hold(sim, wearer, 0.1);
    const contacts = new RadarContacts().update({
      soldiers: sim.state.soldiers,
      localId: enemy.id,
      friendly: (s) => s.team === enemy.team,
      now: sim.state.time,
      sighting: (id) => sightingOf(sim.state, enemy.team, id),
      mine: (s) => canSee(sim, enemy, s),
    });
    expect(canSee(sim, enemy, wearer)).toBe(true);
    expect(contacts.enemies.map((b) => [b.x, b.y])).toEqual([[bare.x, bare.y]]);
  });

  test("its own eyes see as before", () => {
    const { sim, wearer, enemy } = pair("stealth-suit", 9);
    hold(sim, wearer, 0.1);
    expect(canSee(sim, wearer, enemy)).toBe(true);
  });
});

describe("the ghillie suit", () => {
  test("crouched and still: made out within 6 m alone (players, bots, what is sent); up, or moving, seen as anyone", () => {
    for (const bot of [false, true]) {
      const { sim, wearer, enemy } = pair("ghillie-suit", 9, bot);
      hold(sim, wearer, 0.2);
      expect({ bot, standing: canSee(sim, enemy, wearer), cloak: wearer.cloak }).toEqual({ bot, standing: true, cloak: 0 });
      hold(sim, wearer, 0.5, { buttons: BUTTON.Crouch });
      expect({ bot, crouched: canSee(sim, enemy, wearer), cloak: wearer.cloak, stealth: wearer.stealth, label: cloakLabel(wearer) }).toEqual({ bot, crouched: false, cloak: 6, stealth: 0, label: "Hidden" });
      if (!bot) expect(sent(sim, enemy, wearer)).toBe(false);
      // Creeping crouched is moving: seen.
      hold(sim, wearer, 0.3, { buttons: BUTTON.Crouch, moveY: 1 });
      expect({ bot, creeping: canSee(sim, enemy, wearer) }).toEqual({ bot, creeping: true });
      // Within 6 m, still and down, seen.
      hold(sim, wearer, 0.3, { buttons: BUTTON.Crouch });
      enemy.x = wearer.x - 5;
      expect({ bot, close: canSee(sim, enemy, wearer) }).toEqual({ bot, close: true });
    }
  });

  test("a shot gives a hidden ghillie away for a second, as the stealth suit's", () => {
    for (const bot of [false, true]) {
      const { sim, wearer, enemy } = pair("ghillie-suit", 9, bot);
      arm(sim, wearer, "sidearm");
      hold(sim, wearer, 0.5, { buttons: BUTTON.Crouch });
      expect({ bot, hidden: canSee(sim, enemy, wearer), cloak: wearer.cloak }).toEqual({ bot, hidden: false, cloak: 6 });
      hold(sim, wearer, 0.1, { buttons: BUTTON.Crouch | BUTTON.Fire });
      expect({ bot, fired: canSee(sim, enemy, wearer), cloak: wearer.cloak, label: cloakLabel(wearer) }).toEqual({ bot, fired: true, cloak: 0, label: "" });
      if (!bot) expect(sent(sim, enemy, wearer)).toBe(true);
      hold(sim, wearer, 0.8, { buttons: BUTTON.Crouch });
      expect({ bot, still: canSee(sim, enemy, wearer) }).toEqual({ bot, still: true });
      hold(sim, wearer, 0.3, { buttons: BUTTON.Crouch });
      expect({ bot, again: canSee(sim, enemy, wearer), cloak: wearer.cloak }).toEqual({ bot, again: false, cloak: 6 });
    }
  });

  test("it notes the floor under it; nobody else's is noted", () => {
    const { sim, wearer, enemy } = pair("ghillie-suit", 9);
    hold(sim, wearer, 0.1);
    expect([wearer.ground, enemy.ground]).toEqual([sim.map.floorAt(30, 4), -1]);
    expect(Object.values(FLOOR) as number[]).toContain(wearer.ground);
  });
});
