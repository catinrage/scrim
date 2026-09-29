import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import type { Sim } from "../src/sim/sim";
import { FEED_LIFE, FEED_MAX, PING_GAP, UiEvents, type Listener } from "../src/ui/ui-events";
import { TRACER_SPEED } from "../src/client/tracer";
import { addAt, arm, cmd, DUMMY_RANGE, rangeSim, runTicks } from "./sim-fixtures";
import { dummies } from "./world-fixtures";

interface Ear {
  localId: number;
  soundPings: boolean;
  seen: boolean;
  x: number;
  y: number;
}

function listener(ear: Ear): Listener {
  return {
    get localId() {
      return ear.localId;
    },
    get soundPings() {
      return ear.soundPings;
    },
    ear: () => ({ x: ear.x, y: ear.y }),
    canSee: () => ear.seen,
    canSeeSoldier: () => ear.seen,
  };
}

function setup(): { sim: Sim; ui: UiEvents; ear: Ear; me: number; foe: number } {
  const sim = rangeSim({ rules: { botsAi: false, infiniteAmmo: true } });
  const me = addAt(sim, 5.5, 4.5, { name: "Player" });
  const foe = addAt(sim, 9.5, 4.5, { team: 1, name: "Viper", isBot: true });
  arm(sim, me, "carbine");
  const ear: Ear = { localId: me.id, soundPings: true, seen: true, x: me.x, y: me.y };
  return { sim, ui: new UiEvents(sim, listener(ear)), ear, me: me.id, foe: foe.id };
}

const fire = (sim: Sim, id: number, angle: number, ticks: number) => runTicks(sim, ticks, () => new Map([[id, cmd({ aimAngle: angle, buttons: BUTTON.Fire })]]));

describe("UI event memory", () => {
  test("shooting an enemy raises hit markers, damage numbers merged per target, and a kill in the feed", () => {
    const { sim, ui, me, foe } = setup();
    fire(sim, me, 0, 64);
    // The hits show once their tracers have arrived (4 m at 300 m/s: long since, a second on).
    ui.update(0, 1);
    expect(sim.soldier(foe)!.alive).toBe(false);
    expect(ui.counts.hits).toBeGreaterThanOrEqual(3);
    expect(ui.takeMarker()).toBe(2);
    expect(ui.takeMarker()).toBe(0);
    expect(ui.feed).toHaveLength(1);
    expect(ui.feed[0]).toMatchObject({ killer: "Player", killerTeam: 0, victim: "Viper", victimTeam: 1, source: "carbine", local: true, self: false });
    expect(ui.numbers.length).toBeGreaterThan(0);
    const total = ui.numbers.filter((n) => n.targetId === foe).reduce((a, n) => a + n.amount, 0);
    expect(total).toBeGreaterThanOrEqual(100);
  });

  test("a dummy on the range is named 'Dummy N' and its fall reaches the feed", () => {
    const sim = rangeSim({ map: DUMMY_RANGE, rules: { botsAi: false, infiniteAmmo: true } });
    const me = addAt(sim, 5.5, 4.5, { name: "Player" });
    const ear: Ear = { localId: me.id, soundPings: true, seen: true, x: me.x, y: me.y };
    const ui = new UiEvents(sim, listener(ear));
    fire(sim, me.id, 0, 200);
    ui.update(0, 1);
    expect(ui.feed.some((e) => e.victim === "Dummy 1" && e.victimTeam === -1)).toBe(true);
    expect(ui.nameOf(dummies(sim)[1]!.id)).toBe("Dummy 2");
  });

  test("the hit marker, the damage number and the kill-feed row wait for the tracer (the counters do not)", () => {
    // Regression: they showed on the sim's instant hit, a tracer's flight before the round got there.
    const sim = rangeSim({ rules: { botsAi: false, infiniteAmmo: true } });
    const me = addAt(sim, 5.5, 4.5, { name: "Player" });
    const foe = addAt(sim, 29.5, 4.5, { team: 1, name: "Viper", isBot: true });
    arm(sim, me, "longshot");
    foe.hp = 20;
    const ear: Ear = { localId: me.id, soundPings: true, seen: true, x: me.x, y: me.y };
    const ui = new UiEvents(sim, listener(ear));
    for (let i = 0; i < 64 && foe.alive; i++) fire(sim, me.id, 0, 1);
    expect(foe.alive).toBe(false);
    expect(ui.counts.hits).toBe(1);
    expect(ui.counts.kills).toBe(1);
    // 24 m at TRACER_SPEED: the round lands a few frames after the shot (the tracers' clock moves by game dt).
    const flight = 24 / TRACER_SPEED;
    ui.update(0, flight * 0.9);
    expect(ui.takeMarker()).toBe(0);
    expect(ui.numbers).toHaveLength(0);
    expect(ui.feed).toHaveLength(0);
    ui.update(0, flight * 0.1 + 0.01);
    expect(ui.takeMarker()).toBe(2);
    expect(ui.numbers).toHaveLength(1);
    expect(ui.feed).toHaveLength(1);
  });

  test("hits on others by others raise no marker; the feed ages out and keeps a few rows", () => {
    const { sim, ui, foe } = setup();
    for (let i = 0; i < FEED_MAX + 3; i++) {
      sim.events.emit("death", { victimId: foe, victimKind: "soldier", killerId: 999, source: "knife", x: 0, y: 0, angle: 0, headshot: false });
    }
    expect(ui.feed).toHaveLength(FEED_MAX);
    expect(ui.feed[0]!.local).toBe(false);
    expect(ui.takeMarker()).toBe(0);
    ui.update(FEED_LIFE + 0.01);
    expect(ui.feed).toHaveLength(0);
  });

  test("sounds heard but not seen become pings; seen, far, own or switched-off ones do not", () => {
    const { sim, ui, ear, foe, me } = setup();
    ear.seen = false;
    fire(sim, foe, Math.PI, 20);
    expect(ui.pings.length).toBeGreaterThanOrEqual(1);
    expect(ui.pings.every((p) => p.kind === "shot")).toBe(true);
    // One ring per source per PING_GAP, however fast the gun.
    expect(ui.pings.length).toBeLessThanOrEqual(Math.ceil((20 / 64) / PING_GAP) + 1);
    expect(ui.newPings.length).toBe(ui.pings.length);
    const n = ui.counts.pings;
    fire(sim, me, 0, 10);
    expect(ui.counts.pings).toBe(n);
    ear.seen = true;
    ui.update(1);
    fire(sim, foe, Math.PI, 20);
    expect(ui.counts.pings).toBe(n);
    ear.seen = false;
    ear.soundPings = false;
    ui.update(1);
    fire(sim, foe, Math.PI, 20);
    expect(ui.counts.pings).toBe(n);
    ear.soundPings = true;
    ear.x = 200;
    ui.update(1);
    fire(sim, foe, Math.PI, 20);
    expect(ui.counts.pings).toBe(n);
  });

  test("pings fade and a restart forgets everything", () => {
    const { sim, ui, ear, foe } = setup();
    ear.seen = false;
    fire(sim, foe, Math.PI, 10);
    expect(ui.pings.length).toBeGreaterThan(0);
    ui.update(5);
    expect(ui.pings).toHaveLength(0);
    fire(sim, foe, Math.PI, 30);
    expect(ui.rays.length).toBeGreaterThan(0);
    sim.reset();
    expect(ui.pings).toHaveLength(0);
    expect(ui.rays).toHaveLength(0);
    expect(ui.feed).toHaveLength(0);
  });

  test("bullet rays are kept for the debug view, marked local or not", () => {
    const { sim, ui, me } = setup();
    fire(sim, me, 0.4, 20);
    expect(ui.rays.length).toBeGreaterThan(0);
    expect(ui.rays.every((r) => r.local)).toBe(true);
    ui.dispose();
    const n = ui.rays.length;
    fire(sim, me, 0.4, 20);
    expect(ui.rays.length).toBe(n);
  });
});
