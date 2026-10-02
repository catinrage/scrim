/**
 * Darkness hides a body (sim/dark-sight.ts): how lit a body is — one number, `Soldier.exposure` —, how far it is
 * seen by that number, and the rule's three users holding to it alike: a bot's eyes, the player's fog of war, and
 * what a server sends. By day nothing changes.
 */
import { describe, expect, test } from "bun:test";
import { Visibility } from "../src/client/visibility";
import { visibleEnemy } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { DARK_SIGHT, EXPOSURE, darkSightRange, sightInLight } from "../src/sim/dark-sight";
import { parseMap } from "../src/sim/map-parser";
import { PROP_INFO, type MapDef } from "../src/sim/map-types";
import { canSee, viewerSees } from "../src/sim/perception";
import { playerView, viewSeesSoldier } from "../src/sim/perception/player";
import { Sim } from "../src/sim/sim";
import { eyeHeight } from "../src/sim/stance";
import type { SimRules, Soldier } from "../src/sim/state";
import { teamSees } from "../src/sim/team-sight";
import { TICK_DT } from "../src/sim/types";
import { inFrame, serve } from "./interest-fixtures";
import { madeOutWithin } from "./interest-oracle";
import { addAt, arm, cmd, runTicks } from "./sim-fixtures";

/** An open yard, 70 × 26, walled, with one lantern at (50.5, 13.5): nothing else stands in it. */
const YARD: MapDef = {
  id: "test-dark-bodies",
  name: "Dark yard",
  map: Array.from({ length: 26 }, (_, y) =>
    Array.from({ length: 70 }, (_, x) => {
      if (x === 0 || y === 0 || x === 69 || y === 25) return "H";
      if (x === 50 && y === 13) return "L";
      if (x === 2 && y === 2) return "A";
      if (x === 67 && y === 23) return "B";
      return ".";
    }).join(""),
  ),
};
const MAP = parseMap(YARD);
const LAMP = { x: 50.5, y: 13.5 } as const;
const POOL = PROP_INFO.lantern.light!.radius;
const BRIGHT = POOL * DARK_SIGHT.lamp;
const EDGE = POOL * EXPOSURE.lampEdge;

/** A sliver of moon: the night's own light is 0.15 (a body in it is seen 5.9 m off). */
const SLIVER: Partial<SimRules> = { gloom: 0.85, dark: 1, botFlashlights: false };
const MOONLESS: Partial<SimRules> = { gloom: 1, dark: 1, botFlashlights: false };

const yard = (rules: Partial<SimRules> = SLIVER, mode?: string): Sim => new Sim(MAP, { seed: 11, rules: { godMode: true, botsAi: false, ...rules }, ...(mode ? { mode } : {}) });
/** A yard whose night is its environment's: the hour and the moon (sim/environment.ts), as a match has them. */
const at = (hour: number, moonlight: number): Sim => new Sim(MAP, { seed: 11, rules: { botsAi: false }, env: { hour, moonlight } });
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

describe("how lit a body is", () => {
  test("the night's own light is the moon's share at this hour: whole by day and under a full moon, none on the darkest night", () => {
    const lightAt = (hour: number, moonlight: number): number => {
      const sim = at(hour, moonlight);
      const s = addAt(sim, 20.5, 6.5);
      runTicks(sim, 1);
      expect(s.lit).toBe(false);
      return s.exposure;
    };
    expect(lightAt(0, 0)).toBe(0);
    expect(lightAt(0, 0.15)).toBeCloseTo(0.15, 12);
    expect(lightAt(0, 0.5)).toBeCloseTo(0.5, 12);
    // A moon all but full shows everything: nothing is judged, and nobody is hidden.
    expect(lightAt(0, 0.9)).toBe(1);
    expect(lightAt(0, 1)).toBe(1);
    // By day the moon does not matter: full light at noon and at golden hour, whatever the moonlight.
    for (const hour of [7, 12, 15.5, 18]) expect(lightAt(hour, 0)).toBe(1);
    // Dusk falls into the darker night: between the two, and darker as it goes.
    const dusk = [19.5, 19.8, 20.1].map((h) => lightAt(h, 0));
    expect(dusk[0]!).toBeLessThanOrEqual(1);
    expect(dusk[1]!).toBeLessThan(dusk[0]!);
    expect(dusk[2]!).toBeLessThan(dusk[1]!);
    expect(dusk[2]!).toBeGreaterThan(0);
  });

  test("a lamp's reach: all of it in its pool, fading out to its edge, the night's own past that — and nothing from a lamp that is off", () => {
    const sim = yard();
    const s = addAt(sim, 20.5, 6.5);
    const stand = (d: number): number => {
      s.x = LAMP.x + d;
      s.y = LAMP.y;
      runTicks(sim, 1);
      return s.exposure;
    };
    expect([stand(BRIGHT - 0.3), s.lit]).toEqual([1, true]);
    const fade = [0.2, 0.6, 1.0, 1.4].map((d) => stand(BRIGHT + d));
    expect(s.lit).toBe(false);
    for (let i = 0; i < fade.length; i++) {
      expect(fade[i]!).toBeLessThan(i === 0 ? 1 : fade[i - 1]!);
      expect(fade[i]!).toBeGreaterThan(0.15);
    }
    expect(stand(EDGE + 0.5)).toBeCloseTo(0.15, 12);
    sim.state.lamps[0] = 1;
    expect(stand(BRIGHT - 0.3)).toBeCloseTo(0.15, 12);
  });

  test("a muzzle's flash, for the moment it lasts: the shooter, and whoever stands by it — not through a suppressor", () => {
    const sim = yard();
    const shooter = addAt(sim, 20.5, 6.5, { aim: 0 });
    const beside = addAt(sim, 20.5, 8.5, { team: 1 });
    const near = addAt(sim, 20.5, 6.5 - (DARK_SIGHT.flash + 0.75), { team: 1 });
    const far = addAt(sim, 20.5, 14.5, { team: 1 });
    runTicks(sim, 2);
    expect([shooter.exposure, beside.exposure, near.exposure, far.exposure].map((e) => +e.toFixed(6))).toEqual([0.15, 0.15, 0.15, 0.15]);
    // One round.
    const log = runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire })]]));
    expect(log.filter((e) => e.type === "shot").length).toBe(1);
    expect([shooter.lit, shooter.exposure]).toEqual([true, 1]);
    expect([beside.lit, beside.exposure]).toEqual([true, 1]);
    // Where the flash fades out: partly lit. Past it: the night's own.
    expect(near.lit).toBe(false);
    expect(near.exposure).toBeGreaterThan(0.3);
    expect(near.exposure).toBeLessThan(0.7);
    expect(far.exposure).toBeCloseTo(0.15, 12);
    // It lasts DARK_SIGHT.muzzle seconds, and no longer.
    let lit = 1;
    while (shooter.lit && lit < 100) {
      runTicks(sim, 1);
      if (shooter.lit) lit++;
    }
    expect(lit * TICK_DT).toBeGreaterThanOrEqual(DARK_SIGHT.muzzle - TICK_DT);
    expect(lit * TICK_DT).toBeLessThanOrEqual(DARK_SIGHT.muzzle + TICK_DT);
    expect([shooter.exposure, beside.exposure].map((e) => +e.toFixed(6))).toEqual([0.15, 0.15]);
    // A suppressed gun's flash shows nobody.
    arm(sim, shooter, "mp5sd");
    const quiet = runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire })]]));
    expect(quiet.filter((e) => e.type === "shot").length).toBe(1);
    expect([shooter.lit, beside.lit]).toEqual([false, false]);
    expect(shooter.exposure).toBeCloseTo(0.15, 12);
  });

  test("a torch shows its bearer, and whoever stands in its beam", () => {
    const sim = yard();
    const bearer = addAt(sim, 20.5, 6.5, { aim: 0 });
    const ahead = addAt(sim, 28.5, 6.5, { team: 1 });
    const behind = addAt(sim, 14.5, 6.5, { team: 1 });
    runTicks(sim, 1, () => new Map([[bearer.id, cmd({ aimAngle: 0, buttons: BUTTON.Flashlight })]]));
    runTicks(sim, 1, () => new Map([[bearer.id, cmd({ aimAngle: 0 })]]));
    expect(bearer.flashlight).toBe(true);
    expect([bearer.exposure, ahead.exposure]).toEqual([1, 1]);
    expect(behind.exposure).toBeCloseTo(0.15, 12);
  });
});

describe("how far a body is seen by how lit it is", () => {
  test("an arm's length in no light, farther as the light grows, and as far as by day in full light — with no jump on the way", () => {
    expect(sightInLight(0)).toBe(DARK_SIGHT.near);
    expect(DARK_SIGHT.near).toBe(5);
    expect(sightInLight(0.15)).toBeCloseTo(5.882, 3);
    expect(sightInLight(0.5)).toBe(10);
    expect(sightInLight(0.75)).toBe(20);
    expect(sightInLight(0.9)).toBe(Number.POSITIVE_INFINITY);
    expect(sightInLight(1)).toBe(Number.POSITIVE_INFINITY);
    // Smoothly between: it only grows, a hundredth of the light never moves it a quarter of what it is, and it lets
    // go of its limit only past the farthest anyone sees.
    let last = sightInLight(0);
    for (let l = 0.01; l <= 1.0001; l += 0.01) {
      const r = sightInLight(l);
      expect(r).toBeGreaterThanOrEqual(last);
      if (r === Number.POSITIVE_INFINITY) {
        expect(last).toBeGreaterThan(DARK_SIGHT.far * 0.85);
        break;
      }
      expect(r / last).toBeLessThan(1.25);
      last = r;
    }
    // A body in the night's own light alone is seen as far as the rules' range says: one rule.
    for (const gloom of [1, 0.85, 0.5, 0.25, 0.05, 0]) expect(sightInLight(1 - gloom)).toBeCloseTo(darkSightRange({ gloom }), 9);
    // The rule's statement beside it (tests/interest-oracle.ts) says the same.
    for (let l = 0; l <= 1; l += 0.05) expect(madeOutWithin(l)).toBe(sightInLight(l));
  });

  test("where a lamp's light fades out a body is seen farther than in the dark, and not as far as in its pool", () => {
    const sim = yard();
    // Three bodies, each with a watcher 9 m west of it on its own row: in the pool, at its edge (half lit), in the dark.
    const edge = BRIGHT + (EDGE - BRIGHT) * 0.5;
    const pooled = addAt(sim, LAMP.x - (BRIGHT - 0.4), LAMP.y, { team: 1 });
    const halfLit = addAt(sim, LAMP.x, LAMP.y - edge, { team: 1 });
    const dark = addAt(sim, 30.5, 21.5, { team: 1 });
    const watch = (s: Soldier, d: number): Soldier => addAt(sim, s.x - d, s.y, { team: 0, aim: 0 });
    const [w1, w2, w3] = [watch(pooled, 9), watch(halfLit, 9), watch(dark, 9)];
    runTicks(sim, 1);
    expect(pooled.exposure).toBe(1);
    expect(halfLit.exposure).toBeCloseTo(0.5, 6);
    expect(dark.exposure).toBeCloseTo(0.15, 12);
    expect([canSee(sim, w1!, pooled), canSee(sim, w2!, halfLit), canSee(sim, w3!, dark)]).toEqual([true, true, false]);
    // Each as far as its light says, and no further: 10 m for the half-lit one, 5.9 m for the one in the dark.
    for (const [w, s] of [[w2!, halfLit], [w3!, dark]] as const) {
      const reach = sightInLight(s.exposure);
      w.x = s.x - (reach - 0.05);
      expect(canSee(sim, w, s)).toBe(true);
      w.x = s.x - (reach + 0.05);
      expect(canSee(sim, w, s)).toBe(false);
    }
    expect(sightInLight(halfLit.exposure)).toBeCloseTo(10, 4);
    // In its pool: as far as by day (to the edge of the watcher's screen).
    w1!.x = pooled.x - 12.5;
    expect(canSee(sim, w1!, pooled)).toBe(true);
  });
});

describe("a bot in the dark", () => {
  test("it does not see an unlit body beyond the range, sees it within, and sees a lit one as far as by day", () => {
    const sim = yard(MOONLESS);
    const bot = addAt(sim, 10.5, 6.5, { team: 0, isBot: true, aim: 0 });
    const foe = addAt(sim, 10.5 + 12, 6.5, { team: 1, aim: Math.PI });
    runTicks(sim, 1);
    expect([foe.exposure, visibleEnemy(sim, bot)]).toEqual([0, null]);
    foe.x = 10.5 + DARK_SIGHT.near - 0.3;
    expect(visibleEnemy(sim, bot)?.id).toBe(foe.id);
    foe.x = 10.5 + DARK_SIGHT.near + 0.3;
    expect(visibleEnemy(sim, bot)).toBeNull();
    // Its torch on, at the far side of the bot's screen: seen. Off again: gone.
    foe.x = 10.5 + 12.5;
    foe.flashlight = true;
    runTicks(sim, 1);
    expect(visibleEnemy(sim, bot)?.id).toBe(foe.id);
    foe.flashlight = false;
    runTicks(sim, 1);
    expect(visibleEnemy(sim, bot)).toBeNull();
    // Under the lamp, as far off: seen.
    foe.x = LAMP.x - 1;
    foe.y = LAMP.y;
    bot.x = LAMP.x - 1 - 12.5;
    bot.y = LAMP.y;
    runTicks(sim, 1);
    expect(visibleEnemy(sim, bot)?.id).toBe(foe.id);
  });

  test("it turns on a shooter: unseen in the dark behind it until it fires, fought while its flashes show it, lost again when it stops", () => {
    const sim = new Sim(MAP, { seed: 4, rules: { godMode: true, ...MOONLESS } });
    // The bot looks west; the shooter stands 14 m east of it, in the dark, and fires north — at nobody.
    const bot = addAt(sim, 20.5, 6.5, { team: 1, isBot: true, aim: Math.PI });
    const shooter = addAt(sim, 34.5, 6.5, { team: 0, aim: Math.PI / 2 });
    const idle = () => new Map([[shooter.id, cmd({ aimAngle: Math.PI / 2 })]]);
    const fire = () => new Map([[shooter.id, cmd({ aimAngle: Math.PI / 2, buttons: BUTTON.Fire })]]);
    // In the dark it stands where no bot finds it — though the bot turns every way on its round.
    bot.aim = 0;
    runTicks(sim, ticks(1), idle);
    expect(Math.hypot(bot.x - shooter.x, bot.y - shooter.y)).toBeGreaterThan(DARK_SIGHT.near + 2);
    expect(bot.bot!.mode).not.toBe("engage");
    // It opens fire: heard at once, and seen by its flashes.
    let engagedAfter = -1;
    for (let i = 0; i < ticks(3) && engagedAfter < 0; i++) {
      runTicks(sim, 1, fire);
      if (bot.bot!.mode === "engage" && bot.bot!.targetId === shooter.id) engagedAfter = i;
    }
    expect(engagedAfter).toBeGreaterThanOrEqual(0);
    expect(shooter.lit).toBe(true);
    expect(visibleEnemy(sim, bot)?.id).toBe(shooter.id);
    // It stops, and the dark has it again: the bot sees nobody, and goes to look where it last saw it.
    runTicks(sim, ticks(0.5), idle);
    expect(shooter.lit).toBe(false);
    if (Math.hypot(bot.x - shooter.x, bot.y - shooter.y) > DARK_SIGHT.near) {
      expect(visibleEnemy(sim, bot)).toBeNull();
      expect(bot.bot!.mode).toBe("search");
    }
  });
});

describe("one rule, three users", () => {
  /** Bodies round a watcher at many distances and in every light, and what each user of the rule says of each. */
  test("a bot's eyes, the player's fog of war and what a server sends agree on every body, in every light", () => {
    const sim = yard(SLIVER, "dm");
    // The watcher stands 8 m west of the lamp, looking at it: bodies in its pool, at its edge and in the dark are before it.
    const me = addAt(sim, LAMP.x - 8, LAMP.y, { team: 0, aim: 0 });
    const spots: [number, number][] = [];
    for (const d of [2, 4, 5.5, 6.2, 7, 9, 12]) for (const a of [-1.2, -0.6, 0, 0.5, 1.1]) spots.push([me.x + d * Math.cos(a), me.y + d * Math.sin(a)]);
    for (const d of [0.5, BRIGHT - 0.2, BRIGHT + 0.5, BRIGHT + 1.2, EDGE + 0.4]) spots.push([LAMP.x + d * 0.6, LAMP.y + d * 0.8]);
    const bodies = spots.map(([x, y]) => addAt(sim, x, y, { team: 0, aim: Math.PI }));
    const served = serve(sim, [me.id]);
    served.step();
    const vis = new Visibility();
    vis.update(sim, me.id);
    const view = playerView(sim, me.id);
    let seen = 0;
    let hidden = 0;
    const lights = new Set<string>();
    for (const b of bodies) {
      const byEyes = canSee(sim, me, b);
      const byView = viewSeesSoldier(sim, view, b);
      const byFog = vis.canSeeSoldier(b.x, b.y, eyeHeight(b), b.id);
      const sent = inFrame(served.frame(me.id), b.id) !== undefined;
      const d = Math.hypot(b.x - me.x, b.y - me.y);
      expect({ d: +d.toFixed(2), light: +b.exposure.toFixed(3), byView, byFog, sent }).toEqual({ d: +d.toFixed(2), light: +b.exposure.toFixed(3), byView: byEyes, byFog: byEyes, sent: byEyes });
      // And each is what the light on it says: seen exactly within the range that gives it (nothing stands between).
      expect(byEyes).toBe(d <= sightInLight(b.exposure));
      lights.add(b.exposure === 1 ? "full" : b.exposure > 0.16 ? "part" : "night");
      if (byEyes) seen++;
      else hidden++;
    }
    expect([...lights].sort()).toEqual(["full", "night", "part"]);
    expect(seen).toBeGreaterThan(10);
    expect(hidden).toBeGreaterThan(10);
  });

  test("an unlit body far off is not sent, nor drawn, nor on the radar — and is back when it is lit: its torch, its shot", () => {
    const sim = yard();
    const me = addAt(sim, 20.5, 6.5, { team: 0, aim: 0 });
    const foe = addAt(sim, 32.5, 6.5, { team: 1, aim: Math.PI / 2 });
    const served = serve(sim, [me.id]);
    const vis = new Visibility();
    const known = (): boolean[] => {
      vis.update(sim, me.id);
      return [inFrame(served.frame(me.id), foe.id) !== undefined, vis.canSeeSoldier(foe.x, foe.y, eyeHeight(foe), foe.id), teamSees(sim.state, 0, foe.id), canSee(sim, me, foe)];
    };
    const hold = (c = cmd({ aimAngle: Math.PI / 2 })) => new Map([[foe.id, c]]);
    served.step(hold());
    expect(known()).toEqual([false, false, false, false]);
    // Its torch on (pointing away): its bearer shows.
    served.step(hold(cmd({ aimAngle: Math.PI / 2, buttons: BUTTON.Flashlight })));
    served.step(hold());
    expect(foe.flashlight).toBe(true);
    expect(known()).toEqual([true, true, true, true]);
    served.step(hold(cmd({ aimAngle: Math.PI / 2, buttons: BUTTON.Flashlight })));
    served.step(hold());
    expect(foe.flashlight).toBe(false);
    expect(known()).toEqual([false, false, false, false]);
    // It fires: in the frame of its shot it is there, with what it holds — and gone when the flash is.
    served.step(hold(cmd({ aimAngle: Math.PI / 2, buttons: BUTTON.Fire })));
    expect(known()).toEqual([true, true, true, true]);
    expect(inFrame(served.frame(me.id), foe.id)).toMatchObject({ x: foe.x, y: foe.y, exposure: 1, lit: true });
    served.run(ticks(DARK_SIGHT.muzzle) + 3, () => hold());
    expect(known()).toEqual([false, false, false, false]);
    // Walking up to it: within the range its light gives it, it is there.
    me.x = foe.x - (sightInLight(foe.exposure) - 0.2);
    served.step(hold());
    expect(known()).toEqual([true, true, true, true]);
  });

  test("a device's eye holds to it too: a viewer sees a body only as far as its light shows it, unless it sees in the dark", () => {
    const sim = yard();
    const foe = addAt(sim, 30.5, 6.5, { team: 1 });
    runTicks(sim, 1);
    const eye = { x: 20.5, y: 6.5, z: 1.6, facing: 0, arc: Math.PI, range: 40, owner: -1, team: 0 };
    expect(viewerSees(sim, eye, foe)).toBe(false);
    expect(viewerSees(sim, { ...eye, night: true }, foe)).toBe(true);
    expect(viewerSees(sim, { ...eye, x: foe.x - 5.5 }, foe)).toBe(true);
    foe.flashlight = true;
    runTicks(sim, 1);
    expect(viewerSees(sim, eye, foe)).toBe(true);
  });
});

describe("by day nothing changes", () => {
  test("everyone alive is in full light, nobody is judged, and a body is seen as far as the screen and the line allow", () => {
    for (const sim of [yard({}), at(12, 0), at(18, 0.2), at(0, 1)]) {
      const me = addAt(sim, 20.5, 6.5, { team: 0, aim: 0 });
      const foes = [3, 8, 12.5].map((d) => addAt(sim, 20.5 + d, 6.5, { team: 1, aim: Math.PI }));
      const served = serve(sim, [me.id]);
      served.step();
      expect(darkSightRange(sim.rules)).toBe(Number.POSITIVE_INFINITY);
      const vis = new Visibility();
      vis.update(sim, me.id);
      for (const f of foes) {
        expect([f.exposure, f.lit]).toEqual([1, false]);
        expect([canSee(sim, me, f), vis.canSeeSoldier(f.x, f.y, eyeHeight(f), f.id), inFrame(served.frame(me.id), f.id) !== undefined]).toEqual([true, true, true]);
      }
      // A torch, a shot: no light is judged by day, and nothing is lit.
      foes[0]!.flashlight = true;
      runTicks(sim, 1, () => new Map([[me.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire })]]));
      expect([me.lit, me.exposure, foes[0]!.lit, foes[0]!.exposure]).toEqual([false, 1, false, 1]);
    }
  });
});
