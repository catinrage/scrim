/**
 * The HUD behind a server's interest filter (docs/plan M7 "a replica with holes must work"): what the views show of
 * a state that holds only the bodies its player may know — the kill feed and the scoreboard keep everyone's row (the
 * roster), a death out of sight is its row at once, the sound rings come from what the server sends in an unseen
 * event's place, the radar keeps an enemy's last-seen mark after its body has gone out of the state, and whoever
 * plays another's body is shown the way back to its own by its row. (The whole HUD's print, in every mode:
 * tests/interest-whole.test.ts.)
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Game } from "../src/client/game";
import { dmHud } from "../src/client/looks/mode-hud-match";
import type { SimEventMap, SimEventType } from "../src/sim/events";
import { rosterOf } from "../src/sim/interest";
import { sightingOf } from "../src/sim/team-sight";
import { friendly } from "../src/sim/teams/teams";
import { absentRows, LAST_SEEN_FADE, RadarContacts } from "../src/ui/radar-contacts";
import { scoreRows } from "../src/ui/scoreboard";
import { controlList, homeName } from "../src/ui/take-control";
import { PING_GAP, UiEvents, type Listener } from "../src/ui/ui-events";
import { EAST, NEAR, WEST } from "./interest-fixtures";
import { filteredGames, kill, type FilteredDriver } from "./interest-replica";

// (A game is built for each test: seconds, on a busy machine.)
setDefaultTimeout(60_000);
const games = filteredGames();
afterEach(() => games.end());
const { frames, yard } = games;

/** The HUD's event model on the game's (filtered) sim, with the game's own fog for eyes. */
function hud(game: Game, sees?: boolean): UiEvents {
  const listener: Listener = {
    localId: game.localId,
    soundPings: true,
    ear: () => {
      const me = game.sim.soldier(game.localId);
      return me ? { x: me.x, y: me.y } : null;
    },
    canSee: (x, y, z) => sees ?? game.visibility.canSee(x, y, z),
    canSeeSoldier: (x, y, eyeZ, id) => sees ?? game.visibility.canSeeSoldier(x, y, eyeZ, id),
  };
  return new UiEvents(game.sim, listener);
}

/** An event of the server's own making, said between two ticks (it reaches the client with the next one). */
const say = <K extends SimEventType>(driver: FilteredDriver, type: K, payload: SimEventMap[K]): void => driver.server.emit(type, payload);

describe("the kill feed and the scoreboard", () => {
  test("a death out of sight is its row, at once, by names the state's bodies do not hold: the roster's", () => {
    const { game, driver, add } = yard();
    const victim = add(EAST.x, EAST.y, 1, "Viper");
    const killer = add(EAST.x + 6, EAST.y, 1, "Jackal");
    const ui = hud(game);
    frames(game, 4);
    expect(game.sim.soldier(victim.id)).toBeUndefined();
    expect(game.sim.soldier(killer.id)).toBeUndefined();
    kill(driver, victim, killer.id);
    frames(game, 2);
    expect(driver.sent.get("kill")).toBe(1);
    expect(driver.sent.get("death") ?? 0).toBe(0);
    expect(ui.feed).toHaveLength(1);
    expect(ui.feed[0]).toMatchObject({ killer: "Jackal", killerTeam: 1, victim: "Viper", victimTeam: 1, source: "carbine", local: false, self: false });
    expect(ui.counts.kills).toBe(1);
    // The scoreboard has everyone's row: the dead enemy's too, though no body of it is in the state.
    const teams = scoreRows(game.sim.state, game.localId);
    expect(teams[1]!.rows.map((r) => [r.name, r.deaths, r.alive])).toEqual([
      ["Jackal", 0, true],
      ["Viper", 1, false],
    ]);
    expect(rosterOf(game.sim.state)).toHaveLength(driver.server.state.soldiers.length);
    expect(game.sim.state.soldiers.length).toBeLessThan(driver.server.state.soldiers.length);
    ui.dispose();
  });

  test("a deathmatch's leaderboard ranks everyone in the match, seen or not", () => {
    const { game, driver } = games.make({ mode: "dm", bots: [4], seed: 3 });
    frames(game, 30);
    const top = driver.server.state.soldiers.find((s) => s.id !== game.localId)!;
    top.kills = 7;
    frames(game, 2);
    const model = dmHud(game.sim.state, game.localId)!;
    expect(model.board[0]).toMatchObject({ label: top.name, value: 7, rank: 1 });
    expect(model.board.length).toBeGreaterThan(game.sim.state.soldiers.length > 3 ? 2 : 0);
  });
});

describe("take control", () => {
  test("another side's body taken, the player's own is not one its client need hold: the way back is named off the roster, and the camera cuts to the body taken", () => {
    const { game, driver } = yard();
    // A bot of the other side behind the wall, standing still (nobody thinks for it, nor for the body the player leaves).
    driver.dispatch({ type: "setRules", rules: { botsAi: false } });
    const foe = driver.server.soldier(driver.dispatch({ type: "addSoldier", init: { name: "Viper", team: 1, x: EAST.x, y: EAST.y, isBot: true } }) as number)!;
    frames(game, 4);
    const home = game.localId;
    expect(game.sim.soldier(foe.id)).toBeUndefined();
    expect(homeName(game.sim, game.homeId, game.localId)).toBeNull();
    // (The picker lists it off the roster: a body out of the state is taken by its row.)
    expect(controlList(game.sim.state, game.localId, game.homeId).flatMap((t) => t.soldiers.map((r) => r.name))).toEqual(["Player", "Viper"]);
    expect(game.takeControl(foe.id)).toBe(true);
    frames(game, 1);
    expect([game.localId, game.homeId]).toEqual([foe.id, home]);
    // The body taken is the player's now, whole; the camera cut to it — no pan across the yard.
    expect(game.sim.soldier(foe.id)?.items.length).toBeGreaterThan(0);
    expect(Math.hypot(game.camera.x - foe.x, game.camera.y - foe.y)).toBeLessThan(1.5);
    frames(game, 20);
    // Its own body stands behind the wall, on the other side now: out of the state.
    expect(driver.server.soldier(home)!.isBot).toBe(true);
    expect(game.sim.soldier(home)).toBeUndefined();
    expect(homeName(game.sim, game.homeId, game.localId)).toBe("Player");
    expect(controlList(game.sim.state, game.localId, game.homeId).flatMap((t) => t.soldiers.map((r) => [r.name, r.local, r.home]))).toEqual([
      ["Player", false, true],
      ["Viper", true, false],
    ]);
    // … and back.
    expect(game.takeControl(home)).toBe(true);
    frames(game, 2);
    expect(game.localId).toBe(home);
    expect(homeName(game.sim, game.homeId, game.localId)).toBeNull();
    expect(Math.hypot(game.camera.x - WEST.x, game.camera.y - WEST.y)).toBeLessThan(1.5);
  });
});

describe("sound rings from what a server sends", () => {
  test("a blast out of sight rings from its `heard`; a noise too", () => {
    const { game, driver } = yard();
    const ui = hud(game);
    say(driver, "explode", { grenadeId: 7, ownerId: -1, x: 58.5, y: 16.5, z: 0, radius: 6 });
    say(driver, "noise", { x: EAST.x, y: EAST.y, z: 1, reach: 14, by: -1, source: "noise-maker", sourceId: 9 });
    frames(game, 2);
    expect(driver.sent.get("heard")).toBe(2);
    expect(driver.sent.get("explode") ?? 0).toBe(0);
    expect(ui.pings.map((p) => [p.kind, p.x, p.y])).toEqual([
      ["blast", Math.round(58.5), Math.round(16.5)],
      ["noise", Math.round(EAST.x), Math.round(EAST.y)],
    ]);
    expect(ui.pings[1]!.reach).toBe(14);
    ui.dispose();
  });

  test("a shot nobody is put to rings where it rang out — whatever the eye says of the spot — once a gap for one place", () => {
    const { game, driver, add } = yard();
    const foe = add(EAST.x, EAST.y);
    // The HUD's eye would call any spot seen: the server said this shot was not, and its word stands.
    const ui = hud(game, true);
    frames(game, 2);
    const shot = (x: number, y: number): void => say(driver, "shot", { soldierId: foe.id, weapon: "carbine", x, y, z: 1.2, angle: 0, burst: 0, mag: 20 });
    // A burst from one place, a shot from another four metres off (both behind the wall): two rings.
    shot(foe.x + 0.6, foe.y);
    shot(foe.x + 0.6, foe.y);
    shot(foe.x + 0.6, foe.y + 0.4);
    shot(foe.x + 0.6, foe.y - 4);
    frames(game, 2);
    expect(driver.sent.get("sound")).toBe(4);
    expect(driver.sent.get("shot") ?? 0).toBe(0);
    // (Where it rang out as the ear has it: a metre's grid — M8b hardening.)
    expect(ui.pings.map((p) => [p.kind, p.y])).toEqual([
      ["shot", Math.round(foe.y)],
      ["shot", Math.round(foe.y - 4)],
    ]);
    // After the gap the place rings again.
    ui.update(PING_GAP + 0.05);
    shot(foe.x + 0.6, foe.y);
    frames(game, 2);
    expect(ui.pings.filter((p) => p.y === Math.round(foe.y))).toHaveLength(2);
    ui.dispose();
  });
});

describe("the radar", () => {
  test("an enemy that goes out of sight goes out of the state — and keeps its mark where it was last seen, while that fades", () => {
    const { game, driver, add } = yard();
    const foe = add(NEAR.x, NEAR.y);
    frames(game, 20);
    const contacts = new RadarContacts();
    const update = (): RadarContacts => {
      const st = game.sim.state;
      const me = game.sim.soldier(game.localId)!;
      return contacts.update({
        soldiers: st.soldiers,
        localId: me.id,
        friendly: (s) => friendly(st, me, s),
        now: st.time,
        sighting: (id) => sightingOf(st, me.team, id),
        mine: (s) => game.visibility.canSeeSoldier(s.x, s.y, undefined, s.id),
        absent: absentRows(st.roster, st.soldiers, []),
      });
    };
    expect(update().enemies).toMatchObject([{ x: NEAR.x, y: NEAR.y }]);
    expect(contacts.ghosts).toEqual([]);
    // Behind the wall.
    Object.assign(foe, { x: EAST.x, y: EAST.y });
    frames(game, 20);
    expect(game.sim.soldier(foe.id)).toBeUndefined();
    update();
    expect(contacts.enemies).toEqual([]);
    expect(contacts.ghosts).toMatchObject([{ x: NEAR.x, y: NEAR.y, team: 1 }]);
    expect(contacts.ghosts[0]!.fade).toBeGreaterThan(0.7);
    // …until it has faded.
    frames(game, Math.ceil(LAST_SEEN_FADE * 60));
    expect(update().ghosts).toEqual([]);
    void driver;
    void WEST;
  }, 60_000);
});
