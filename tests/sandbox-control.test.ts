/**
 * Take control of another soldier (the sandbox's F1 › Bots › Take control):
 * the sim's sandbox action moves the bot brain (Sim.takeControl: the chosen
 * body takes the player's commands, the one left is its team's bot), and the
 * Game follows it — the local id, the camera, the commands, the fog of war and
 * the team's sight from its side, the HUD, the kill feed's "You"; "Back to
 * <your name>" returns; a restart keeps who is who. The picker's pure halves
 * (ui/take-control.ts) and the roster's protection of the player's own body.
 */
import { describe, expect, test } from "bun:test";
import { listenerFor } from "../src/client/systems/hud";
import { botCommands } from "../src/sim/bots";
import { applyDamage } from "../src/sim/damage/damage";
import { Sim } from "../src/sim/sim";
import { sightingOf } from "../src/sim/team-sight";
import { hudModel } from "../src/ui/format";
import { addBot, botCount, removeBot } from "../src/ui/roster";
import { controlList, soldierAt } from "../src/ui/take-control";
import { UiEvents } from "../src/ui/ui-events";
import { blow } from "./damage-fixtures";
import { headlessGame } from "./game-fixtures";
import { addAt, arm, of, runTicks } from "./sim-fixtures";
import { PHYS, PHYS_DEF } from "./sim-yards";

const DT = 1 / 60;

/** The physics yard: the player (team 0) at (2.5, 1.5) and Viper (team 1, a bot) at (20.5, 1.5), both still. */
function yard(): { sim: Sim; me: ReturnType<typeof addAt>; viper: ReturnType<typeof addAt> } {
  const sim = new Sim(PHYS, { seed: 3, rules: { botsAi: false } });
  const me = addAt(sim, 2.5, 1.5, { team: 0, name: "Player" });
  const viper = addAt(sim, 20.5, 1.5, { team: 1, isBot: true, name: "Viper", aim: Math.PI });
  return { sim, me, viper };
}

describe("the brain swap (Sim.takeControl)", () => {
  test("the chosen body stops being a bot, the one left starts — a fresh brain — and `control` says so", () => {
    const { sim, me, viper } = yard();
    viper.bot!.mode = "engage";
    let seen: unknown = null;
    sim.events.on("control", (e) => (seen = e));
    expect(sim.takeControl(me.id, viper.id)).toBe(true);
    expect([viper.isBot, viper.bot]).toEqual([false, null]);
    expect(me.isBot).toBe(true);
    expect(me.bot?.mode).toBe("patrol");
    expect(seen).toEqual({ soldierId: viper.id, fromId: me.id });
    expect(of(sim.log.map((e) => ({ ...e, at: 0 })), "control")).toHaveLength(1);
  });

  test("refused, changing nothing: itself, a human to take, a bot to leave, nobody", () => {
    const { sim, me, viper } = yard();
    const before = sim.stateHash();
    expect(sim.takeControl(me.id, me.id)).toBe(false);
    expect(sim.takeControl(viper.id, me.id)).toBe(false);
    expect(sim.takeControl(me.id, 999)).toBe(false);
    expect(sim.takeControl(999, viper.id)).toBe(false);
    expect(sim.stateHash()).toBe(before);
  });

  test("commands drive the chosen soldier; the AI drives the body left; the rules follow the bodies (god mode, respawn)", () => {
    const { sim, me, viper } = yard();
    sim.dispatch({ type: "setRules", rules: { botsAi: true, godMode: true } });
    sim.takeControl(me.id, viper.id);
    const given = new Map([[viper.id, { moveX: -1, moveY: 0, aimAngle: Math.PI, aimDist: 4, buttons: 0, slot: -1 }]]);
    const thinks = botCommands(sim, given);
    expect(thinks.has(me.id)).toBe(true);
    expect(thinks.has(viper.id)).toBe(false);
    const x = viper.x;
    runTicks(sim, 32, () => given);
    expect(viper.x).toBeLessThan(x - 1);
    // God mode spares the player's body — now Viper's — and not the one the AI drives.
    applyDamage(sim, viper.id, blow({ attackerId: me.id, damage: 30 }));
    applyDamage(sim, me.id, blow({ attackerId: viper.id, damage: 30 }));
    expect(viper.hp).toBe(100);
    expect(me.hp).toBeLessThan(100);
  });

  test("the same swap twice is the same game; a reset keeps who is who", () => {
    const play = () => {
      const { sim, me, viper } = yard();
      sim.dispatch({ type: "setRules", rules: { botsAi: true } });
      runTicks(sim, 20);
      sim.takeControl(me.id, viper.id);
      runTicks(sim, 120);
      return sim;
    };
    const a = play();
    expect(a.stateHash()).toBe(play().stateHash());
    a.reset();
    expect(a.state.soldiers.map((s) => [s.name, s.isBot, s.bot !== null])).toEqual([
      ["Player", true, true],
      ["Viper", false, false],
    ]);
  });
});

describe("the Game follows the soldier it controls", () => {
  const game = () => headlessGame({ map: PHYS_DEF, bots: [1, 1], settings: { botsAi: false } });

  test("take an enemy: the local id, the camera, the commands; the body left is a bot; back to the player's own", () => {
    const { game: g, input } = game();
    const home = g.localId;
    const viper = g.sim.state.soldiers.find((s) => s.team === 1)!;
    expect(g.homeId).toBe(home);
    expect(g.takeControl(viper.id)).toBe(true);
    expect(g.localId).toBe(viper.id);
    expect(g.homeId).toBe(home);
    expect(g.sim.soldier(home)!.isBot).toBe(true);
    g.advance(DT);
    expect(Math.hypot(g.camera.x - viper.x, g.camera.y - viper.y)).toBeLessThan(6);
    // The keys move the new body; the old one, a bot with the AI off, stands.
    const own = g.sim.soldier(home)!;
    const at = { x: own.x, y: own.y };
    const y0 = viper.y;
    input.move = { x: 0, y: 1 };
    for (let i = 0; i < 30; i++) g.advance(DT);
    input.move = { x: 0, y: 0 };
    expect(viper.y).toBeGreaterThan(y0 + 0.5);
    expect({ x: own.x, y: own.y }).toEqual(at);
    expect(g.takeControl(home)).toBe(true);
    expect(g.localId).toBe(home);
    expect([viper.isBot, g.sim.soldier(home)!.isBot]).toEqual([true, false]);
  });

  test("the fog of war and the team's sight are its team's; the HUD reads it; the kill feed calls it You", () => {
    const { game: g } = game();
    const home = g.localId;
    const st = g.sim.state;
    const viper = st.soldiers.find((s) => s.team === 1)!;
    const mate = st.soldiers.find((s) => s.team === 0 && s.id !== home)!;
    arm(g.sim, viper, "scattergun");
    // Viper in the open north lane; the player's own and its mate behind the tall wall (x 16), out of Viper's sight.
    g.teleport(20.5, 1.5, viper.id);
    g.teleport(12.5, 6.5, home);
    g.teleport(13.5, 7.5, mate.id);
    g.takeControl(viper.id);
    for (let i = 0; i < 4; i++) g.advance(DT);
    const vis = g.visibility;
    expect([vis.eyeX, vis.eyeY]).toEqual([viper.x, viper.y]);
    // The player's own body is an enemy now: hidden behind the wall; drawn once it steps into the open.
    const own = g.sim.soldier(home)!;
    expect(vis.canSeeSoldier(own.x, own.y, undefined, own.id)).toBe(false);
    g.teleport(19.5, 2.5, home);
    for (let i = 0; i < 2; i++) g.advance(DT);
    expect(vis.canSeeSoldier(own.x, own.y, undefined, own.id)).toBe(true);
    // Team 1 — Viper's — has it in sight now; the radar reads Viper's team's records.
    expect(sightingOf(st, g.sim.soldier(g.localId)!.team, home)?.seen).toBe(true);
    // The HUD's model is Viper's: its gun.
    expect(hudModel(g.sim.soldier(g.localId)!, g.sim.rules).weaponName).toBe("Scattergun");
    // The kill feed's "You": a kill by Viper is the local player's.
    const events = new UiEvents(g.sim, listenerFor(g));
    applyDamage(g.sim, mate.id, blow({ attackerId: viper.id, damage: 500 }));
    expect(events.feed.at(-1)?.local).toBe(true);
  });

  test("a restart keeps the player on the body it controls and its own soldier its own; its kit stays its own", () => {
    const { game: g } = game();
    const home = g.localId;
    const viper = g.sim.state.soldiers.find((s) => s.team === 1)!;
    const skin = viper.skin;
    g.takeControl(viper.id);
    g.applySettings();
    expect(g.sim.soldier(viper.id)!.skin).toBe(skin);
    g.restart(false);
    expect(g.localId).toBe(viper.id);
    expect(g.homeId).toBe(home);
    expect(g.sim.soldier(viper.id)!.isBot).toBe(false);
    expect(g.sim.soldier(home)!.isBot).toBe(true);
  });
});

describe("the picker and the roster", () => {
  test("the list: every soldier by team, who is controlled, whose body is the player's own, who is down", () => {
    const { sim, me, viper } = yard();
    const mate = addAt(sim, 3.5, 3.5, { team: 0, isBot: true, name: "Hawk" });
    sim.takeControl(me.id, viper.id);
    viper.alive = true;
    mate.alive = false;
    const list = controlList(sim.state, viper.id, me.id);
    expect(list.map((t) => [t.team, t.soldiers.map((s) => s.name)])).toEqual([
      [0, ["Player", "Hawk"]],
      [1, ["Viper"]],
    ]);
    expect(list[0]!.soldiers[0]).toMatchObject({ home: true, local: false, alive: true });
    expect(list[0]!.soldiers[1]).toMatchObject({ home: false, alive: false });
    expect(list[1]!.soldiers[0]).toMatchObject({ local: true });
  });

  test("the soldier under the pointer: the nearest living one within reach that is shown", () => {
    const { sim, me, viper } = yard();
    expect(soldierAt(sim.state.soldiers, 20.9, 1.8)?.id).toBe(viper.id);
    expect(soldierAt(sim.state.soldiers, 18, 1.5)).toBeNull();
    expect(soldierAt(sim.state.soldiers, 20.9, 1.8, (s) => s.id !== viper.id)).toBeNull();
    viper.alive = false;
    expect(soldierAt(sim.state.soldiers, 20.5, 1.5)).toBeNull();
    expect(soldierAt(sim.state.soldiers, 2.6, 1.4)?.id).toBe(me.id);
  });

  test("the bots rows never count or remove the player's own body while the AI drives it", () => {
    const { sim, me, viper } = yard();
    sim.takeControl(me.id, viper.id);
    expect([botCount(sim, 0, me.id), botCount(sim, 1, me.id)]).toEqual([0, 0]);
    expect(removeBot(sim, 0, me.id)).toBe(-1);
    expect(sim.soldier(me.id)).toBeDefined();
    const added = addBot(sim, 0, me.id);
    expect(botCount(sim, 0, me.id)).toBe(1);
    expect(removeBot(sim, 0, me.id)).toBe(added);
  });
});
