/**
 * How the SMGs feel (sim/content/arsenal/smgs.ts; their numbers:
 * sim-smgs.test.ts): the MP5-SD is quiet — its shots are the silenced ones,
 * the player's sound pings and the bots hear them only close by — and the
 * family's balance against the Carbine is CS2's: deadly close and on the run,
 * weak far (a still target, twelve shooters, the median time to kill).
 */
import { describe, expect, test } from "bun:test";
import { SENSES, silencedShot } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { SMGS } from "../src/sim/content/arsenal/smgs";
import { PING_REACH, PING_REACH_SILENCED, UiEvents, type Listener } from "../src/ui/ui-events";
import { addAt, arm, cmd, of, rangeSim, runTicks } from "./sim-fixtures";

const IDS = SMGS.map((d) => d.id);
const UP = -Math.PI / 2;
/** ms a test of many whole fights may take: they run in about a second, several on a loaded machine. */
const SIM_HEAVY = 30_000;

describe("the MP5-SD is quiet", () => {
  /** Does a bot `d` m off, facing away, go to look when the player fires one round of `id` at the wall? */
  function heard(id: string, d: number): boolean {
    const sim = rangeSim({ rules: { botsCrouch: false } });
    const s = addAt(sim, 3.5, 4.5, { aim: UP });
    const bot = addAt(sim, 3.5 + d, 4.5, { team: 1, isBot: true, aim: 0 });
    arm(sim, s, id);
    const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "shot")).toHaveLength(1);
    return bot.bot!.mode === "search";
  }

  test("its shots are the silenced ones (by its tags; a gun with modes by the mode it fired in)", () => {
    expect(silencedShot({ weapon: "mp5sd" })).toBe(true);
    for (const id of IDS.filter((x) => x !== "mp5sd")) expect(silencedShot({ weapon: id })).toBe(false);
    expect(silencedShot({ weapon: "no-such-gun" })).toBe(false);
  });

  test("the player's sound pings show its shots only as close as the bots hear them; any other gun's from far off", () => {
    const sim = rangeSim();
    const me = addAt(sim, 3.5, 4.5);
    const unseen: Listener = { localId: me.id, soundPings: true, ear: () => ({ x: me.x, y: me.y }), canSee: () => false, canSeeSoldier: () => false };
    const ui = new UiEvents(sim, unseen);
    let source = 70;
    const pinged = (weapon: string, d: number): boolean => {
      const before = ui.counts.pings;
      sim.events.emit("shot", { soldierId: source++, weapon, x: me.x + d, y: me.y, z: 1.3, angle: Math.PI, burst: 0, mag: 20 });
      return ui.counts.pings > before;
    };
    expect(PING_REACH_SILENCED).toBe(SENSES.hearSilenced);
    expect(pinged("mp5sd", PING_REACH_SILENCED - 2)).toBe(true);
    expect(pinged("mp5sd", PING_REACH_SILENCED + 4)).toBe(false);
    expect(pinged("mp9", PING_REACH_SILENCED + 4)).toBe(true);
    // (As far as the range is long: a shot is made out much further — PING_REACH.shot.)
    expect(PING_REACH.shot).toBeGreaterThan(44);
    expect(pinged("mp9", 44)).toBe(true);
  });

  test("bots hear its shots only close by; any other gun's from three times as far", () => {
    expect(SENSES.hearSilenced).toBeLessThan(SENSES.hearShot / 2);
    expect(heard("mp5sd", SENSES.hearSilenced - 2)).toBe(true);
    expect(heard("mp5sd", SENSES.hearSilenced + 4)).toBe(false);
    for (const id of IDS.filter((x) => x !== "mp5sd")) expect({ id, heard: heard(id, SENSES.hearSilenced + 4) }).toEqual({ id, heard: true });
  });
});

describe("balance: deadly close and on the run, weak far (a still target, twelve shooters, the median)", () => {
  /** Seconds until a still target `d` m off dies (Infinity: not in 4 s): `burst` rounds then 0.3 s rest (0: hold), running sideways or not. */
  function ttk(id: string, d: number, o: { burst?: number; run?: boolean }, k: number): number {
    const sim = rangeSim({ seed: 3, rules: { infiniteAmmo: true } });
    for (let j = 0; j < k; j++) addAt(sim, 1.5, 1.5 + (j % 6));
    const s = addAt(sim, 3.5, o.run ? 2 : 4.5, { aim: 0 });
    const t = addAt(sim, 3.5 + d, 4.5, { team: 1, aim: Math.PI });
    arm(sim, s, id);
    const burst = o.burst ?? 0;
    const lead = o.run ? 32 : 0;
    let fired = 0;
    let rest = 0;
    let mark = 0;
    for (let i = 0; i < 4 * 64 + lead; i++) {
      const aim = Math.atan2(t.y - s.y, t.x - s.x);
      const firing = i >= lead && (burst === 0 || rest <= 0);
      const move = o.run ? (Math.floor(i / 64) % 2 === 0 ? 1 : -1) : 0;
      const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: aim, aimDist: Math.hypot(t.x - s.x, t.y - s.y), moveY: move, buttons: firing ? BUTTON.Fire : 0 })]]));
      fired += of(log, "shot").length;
      if (burst > 0) {
        if (rest > 0) rest--;
        else if (fired - mark >= burst) {
          mark = fired;
          rest = Math.round(0.3 * 64);
        }
      }
      if (!t.alive) return (i + 1 - lead) / 64;
    }
    return Infinity;
  }
  const median = (id: string, d: number, o: { burst?: number; run?: boolean }): number => {
    const xs = Array.from({ length: 12 }, (_, k) => ttk(id, d, o, k)).sort((a, b) => a - b);
    return (xs[5]! + xs[6]!) / 2;
  };

  test("a spray kills within 0.3 s at 4 m", () => {
    for (const id of IDS) expect({ id, fast: median(id, 4, {}) <= 0.3 }).toEqual({ id, fast: true });
  }, SIM_HEAVY);

  test("running sideways at full speed, each kills a target 8 m off faster than the Carbine does", () => {
    const carbine = median("carbine", 8, { run: true });
    for (const id of IDS) expect({ id, faster: median(id, 8, { run: true }) < carbine }).toEqual({ id, faster: true });
  }, SIM_HEAVY);

  test("at 30 m the Carbine's bursts kill faster than any SMG's", () => {
    const carbine = median("carbine", 30, { burst: 3 });
    for (const id of IDS) expect({ id, slower: median(id, 30, { burst: 3 }) > carbine }).toEqual({ id, slower: true });
  }, SIM_HEAVY);
});
