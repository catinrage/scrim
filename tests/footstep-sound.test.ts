/**
 * Footsteps are heard, never drawn (the owner, 2026-10-06: "remove those [circles], and only play the sound (3D), so a
 * player can tell by listening alone that someone is coming close, and from which direction"):
 *
 * - a running step rings nowhere, whoever made it — its event, or a server's `sound` of it; a shot still rings, and
 *   the local player's own noise (Heist's meter) is still drawn;
 * - somebody else's step is played where it lands, all round the head: an HRTF panner by the way it lies, the
 *   listener facing the screen's top; nearer is louder, clear to about 22 m, gone past 32; behind a wall muffled and
 *   still played; the local player's own stays centred;
 * - a running enemy in the fog is sent as the sound of his steps, never his body, and played; walking and crouching
 *   send nothing.
 */
import { describe, expect, test } from "bun:test";
import { AudioDirector } from "../src/audio/director";
import type { Cue } from "../src/audio/cue-table";
import type { Voice } from "../src/audio/engine";
import { WALL_CUTOFF, WALL_GAIN } from "../src/audio/spatial";
import type { ClientContext } from "../src/client/system";
import { BUTTON } from "../src/sim/command";
import type { SimEventMap } from "../src/sim/events";
import { SOUNDS } from "../src/sim/perception/hearing";
import { Sim } from "../src/sim/sim";
import { PING_RINGS, UiEvents, type Listener } from "../src/ui/ui-events";
import { fakeCore, type FakeContext, type FakeNode } from "./audio-fake";
import { EAST, got, inFrame, serve, VIEW_YARD, WEST } from "./interest-fixtures";
import { addAt, cmd } from "./sim-fixtures";

const ENEMY = 77;
const step = (x: number, y: number, soldierId = ENEMY): SimEventMap["step"] => ({ soldierId, x, y, foot: 0, surface: "sand", speed: 4.7, loud: true });
const shot = (x: number, y: number): SimEventMap["shot"] => ({ soldierId: ENEMY, weapon: "carbine", x, y, z: 1.2, angle: 0, burst: 1, mag: 20 });

describe("a footstep draws no ring", () => {
  test("the hearing table says so of a running step (its `ring` false); a shot, a blast and a noise ring", () => {
    expect(SOUNDS.step.ring).toBe(false);
    expect(PING_RINGS).toEqual({ shot: true, blast: true, step: false, noise: true });
  });

  test("an enemy's step out of sight — its event, or the sound a server sends of it — draws none; a shot from there does; my own steps still feed my noise ring", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
    const listener: Listener = { localId: me.id, soundPings: true, ownNoise: true, ear: () => ({ x: me.x, y: me.y }), canSee: () => false, canSeeSoldier: () => false };
    const ui = new UiEvents(sim, listener);
    sim.events.emit("step", step(WEST.x, WEST.y - 5));
    sim.events.emit("sound", { of: "step", x: WEST.x, y: WEST.y - 6, z: 0, by: -1, foot: 1, surface: "sand", speed: 4.7 });
    expect(ui.newPings).toEqual([]);
    sim.events.emit("shot", shot(WEST.x, WEST.y - 5));
    expect(ui.newPings.map((p) => p.kind)).toEqual(["shot"]);
    // (Heist's meter: the local player's own loud step is drawn at its true reach.)
    sim.events.emit("step", step(me.x, me.y, me.id));
    expect(ui.newOwn).toHaveLength(1);
    ui.dispose();
  });
});

/** A director on a fake context, its ear at `ear`, keeping every step it plays. */
function ears(sim: Sim, localId: number, ear: { x: number; y: number }) {
  const { core, ctx } = fakeCore();
  const director = new AudioDirector(core);
  director.attach({ localId, sim, settings: { slowMotion: 1 }, weather: { ground: null } } as unknown as ClientContext);
  Object.assign(director as unknown as { lx: number; ly: number }, { lx: ear.x, ly: ear.y });
  const steps: { cue: Cue; v: Voice }[] = [];
  const play = director.play.bind(director);
  director.play = (cue) => {
    const v = play(cue);
    if (v && cue.name === "step") steps.push({ cue, v });
    return v;
  };
  return { director, ctx: ctx as FakeContext, steps };
}

/** How a step's voice was placed: its low-pass, its panner (an HRTF one's position, or a stereo pan) and its gain. */
function placed(v: Voice) {
  const lp = (v.input as unknown as FakeNode).to[0] as FakeNode;
  const pan = lp.to[0] as FakeNode;
  return {
    cutoff: lp.param("frequency").value,
    kind: pan.kind,
    model: pan.panningModel,
    rolloff: pan.rolloffFactor,
    x: pan.kind === "panner" ? pan.param("positionX").value : NaN,
    z: pan.kind === "panner" ? pan.param("positionZ").value : NaN,
    gain: (v.out as unknown as FakeNode).param("gain").value,
  };
}

describe("a footstep is played all round the head", () => {
  const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
  const me = addAt(sim, 12.5, 16.5, { team: 0, name: "me" });

  test("the listener faces the screen's top with the camera above: right is right, screen-up ahead", () => {
    const { ctx, director } = ears(sim, me.id, me);
    const l = ctx.listener;
    expect([l.forwardX.value, l.forwardY.value, l.forwardZ.value, l.upX.value, l.upY.value, l.upZ.value]).toEqual([0, 0, -1, 0, 1, 0]);
    director.detach();
  });

  test("one to my right pans right, to my left left; one up the screen is ahead, one down it behind — through an HRTF panner that adds no fall-off", () => {
    const { director, steps } = ears(sim, me.id, me);
    for (const [dx, dy] of [[8, 0], [-8, 0], [0, -8], [0, 8]] as const) sim.events.emit("step", step(me.x + dx, me.y + dy));
    director.detach();
    const [right, left, ahead, behind] = steps.map((s) => placed(s.v));
    for (const p of [right, left, ahead, behind]) expect(p).toMatchObject({ kind: "panner", model: "HRTF", rolloff: 0 });
    expect([right!.x, right!.z]).toEqual([1, 0]);
    expect([left!.x, left!.z]).toEqual([-1, 0]);
    // (Web Audio's listener faces −z: ahead is −z, behind +z.)
    expect([ahead!.x, ahead!.z]).toEqual([0, -1]);
    expect([behind!.x, behind!.z]).toEqual([0, 1]);
    // The same distance, the same loudness, wherever it lies.
    expect(new Set([right, left, ahead, behind].map((p) => p!.gain.toFixed(6))).size).toBe(1);
  });

  test("nearer is louder: clear at 22 m, fading past 25, gone at 33 (as CS's)", () => {
    const ear = { x: 2.5, y: 30.5 };
    const { director, steps } = ears(sim, me.id, ear);
    for (const d of [5, 15, 22, 27, 33]) sim.events.emit("step", step(ear.x + d, ear.y));
    director.detach();
    const gains = steps.map((s) => placed(s.v).gain);
    expect(gains).toHaveLength(4);
    for (let i = 1; i < gains.length; i++) expect(gains[i]!).toBeLessThan(gains[i - 1]!);
    expect(gains[2]!).toBeGreaterThan(0.1);
    expect(gains[3]!).toBeLessThan(gains[2]! * 0.5);
  });

  test("one behind a wall is muffled and quieter, and still played", () => {
    const { director, steps } = ears(sim, me.id, WEST);
    // Ten metres off either way: behind the yard's tall wall (x 24), and in the open up the screen.
    sim.events.emit("step", step(EAST.x, EAST.y));
    sim.events.emit("step", step(WEST.x, WEST.y - 10));
    director.detach();
    expect(steps).toHaveLength(2);
    const [walled, open] = steps.map((s) => placed(s.v));
    expect(walled!.cutoff).toBeLessThanOrEqual(WALL_CUTOFF);
    expect(open!.cutoff).toBeGreaterThan(WALL_CUTOFF * 2);
    expect(walled!.gain).toBeCloseTo(open!.gain * WALL_GAIN, 6);
    expect(walled).toMatchObject({ kind: "panner", x: 1, z: 0 });
  });

  test("my own step stays centred (a stereo pan, no HRTF)", () => {
    const { director, steps } = ears(sim, me.id, me);
    sim.events.emit("step", step(me.x, me.y, me.id));
    director.detach();
    expect(steps.map((s) => placed(s.v).kind)).toEqual(["stereoPanner"]);
  });
});

describe("a running enemy in the fog", () => {
  /** Me west of the yard's tall wall, an enemy behind it: out of each other's sight. */
  function fogged() {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
    const enemy = addAt(sim, EAST.x, EAST.y + 3, { team: 1, name: "enemy" });
    const served = serve(sim, [me.id]);
    served.step();
    /** A second of the enemy moving up the screen, `buttons` held: the sounds of his steps I am sent, and his steps whole. */
    const move = (buttons = 0) => {
      const sounds: SimEventMap["sound"][] = [];
      let whole = 0;
      let body = 0;
      for (let i = 0; i < 60; i++) {
        served.step(new Map([[enemy.id, cmd({ moveY: -1, buttons, aimAngle: -Math.PI / 2 })]]));
        const f = served.frame(me.id);
        sounds.push(...got(f, "sound").filter((e) => e.of === "step"));
        whole += got(f, "step").length;
        if (inFrame(f, enemy.id)) body++;
      }
      return { sounds, whole, body };
    };
    return { sim, me, enemy, served, move };
  }

  test("running, he is sent as the sound of his steps — never his body —; walking or crouched, as nothing", () => {
    const { move } = fogged();
    const run = move();
    expect(run.sounds.length).toBeGreaterThanOrEqual(2);
    expect(run.sounds.every((s) => s.by === -1)).toBe(true);
    expect([run.whole, run.body]).toEqual([0, 0]);
    expect(move(BUTTON.Walk).sounds).toEqual([]);
    expect(move(BUTTON.Crouch).sounds).toEqual([]);
  });

  test("a step is sent as far as the audio makes it out (about 27 m), not past it", () => {
    const { sim, me, enemy, served } = fogged();
    // (His body stays behind the wall: what is sent is decided by how far the step is from my ear, walls or none.)
    const sentAt = (d: number): number => {
      sim.emit("step", { soldierId: enemy.id, x: me.x + d, y: me.y, foot: 0, surface: "sand", speed: 4.7, loud: true });
      served.step();
      return got(served.frame(me.id), "sound").length;
    };
    expect(sentAt(25)).toBe(1);
    expect(sentAt(29)).toBe(0);
  });

  test("what I am sent is played where he is, all round the head, with no body of his in my world", () => {
    const { me, move } = fogged();
    const { sounds } = move();
    // My client's world: me alone (his body is never sent).
    const client = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const mine = addAt(client, me.x, me.y, { team: 0, name: "me" });
    const { director, steps } = ears(client, mine.id, mine);
    for (const s of sounds) client.events.emit("sound", s);
    director.detach();
    expect(steps.length).toBe(sounds.length);
    for (const { v } of steps) {
      const p = placed(v);
      // Behind the wall to my right (east): muffled, from the right.
      expect(p).toMatchObject({ kind: "panner", model: "HRTF" });
      expect(p.x).toBeGreaterThan(0.8);
      expect(p.cutoff).toBeLessThanOrEqual(WALL_CUTOFF);
    }
  });
});
