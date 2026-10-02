/**
 * Arcana, batch 3 — nature and death, on Dust Yard (fog of war off, bots still): two stills an item, its effect at
 * its best moments.
 *
 *   starfall-fall:    dusk — a friend's meteor a quarter of a second off the ground: the fireball and its tail of
 *                     flame and sparks, its light on the sand, the shadow gathered and the ground glowing where it
 *                     will strike; in front, the Starfall Scroll open in the player's hands, its mark laid on the
 *                     ground before it
 *   starfall-crater:  golden hour, six seconds after the player's own strike — read and cast for real —:
 *                     the crater burnt into the sand, its heart still molten, the fires it left burning round it
 *   bloodthirst-hand:  the Bloodthirst Blade in the hand, close: the horned guard, the dark blade and its edge, the
 *                     fuller alight
 *   bloodthirst-motes: dusk — its third slash just landed: the motes of the second strung out from the foe's wound
 *                     across to the wielder, whose chest pulses as they arrive, the third's leaving the wound
 *   mirror-hand:      the Mirror Ward up before its bearer, close: its three panes of silvered glass in their gilt
 *                     frame, the eye and the seam of light on its face
 *   mirror-tracer:    dusk, slow motion — a rifleman's tracer round has just met the ward, held turned: the streak
 *                     coming in from the left, the glint on the glass, and the same round's next leg leaving the
 *                     plate at the mirrored angle
 *   bones-rising:     dusk — the Bonecaller held out, its call just done: where the enemy's body lay a skeleton is
 *                     half way up off the floor in a ring of green light, motes climbing round it
 *   bones-hunt:       a few seconds on: the skeleton, on its feet — a skull, ribs, bare limbs, the caller's ring
 *                     round its feet —, at the next enemy with its knife
 *   thorn-growing:    golden hour — the seed thrown for real, split 0.55 s ago: the first tiles of the ring standing,
 *                     the next ones half up, earth thrown aside, leaves in the air
 *   thorn-cover:      the hedge grown, a friend crouched inside it; an enemy 7 m off firing at him: its rounds
 *                     stopping in the thorns
 *
 * ARCANA_DRY=1: the run and its log, no stills (the shaders built, the systems run: any console error fails it).
 * ARCANA_ITEM=<starfall|bloodthirst|…>: that item's stills alone.
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { FIRE, hold, stepUntil, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, put, recruit, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** What stands where, and what was heard of (the run's log). */
async function logState(page: Page, label: string): Promise<void> {
  const s = await run(page, `JSON.stringify(__scrim.game.sim.state.soldiers.map((s) => ({ id: s.id, x: +s.x.toFixed(2), y: +s.y.toFixed(2), hp: s.hp })))`);
  console.log(`[arcana-nature] ${label}: ${s}`);
}

/** How many entities of `kind` (and definition `def`, if given) are in the world. */
const count = (page: Page, kind: string, def = ""): Promise<unknown> => run(page, `__scrim.game.sim.state.entities.filter((e) => e.kind === "${kind}" && ("${def}" === "" || e.def === "${def}")).length`);

/** A meteor of soldier `by`'s on its way down to (x, y) from the west, as a call makes it (60 m up, 16 m back, there in 2.5 s). */
const callDown = (page: Page, by: number, x: number, y: number): Promise<unknown> =>
  run(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${by}); __scrim.ext.projectiles.launch({ soldierId: ${by}, def: "starfall-meteor", item: "starfall-scroll", owner: ${by}, team: s.team, x: ${x} - 16, y: ${y}, z: 60, vx: 16 / 2.5, vy: 0, vz: -60 / 2.5, angle: 0 }); })()`,
  );

async function starfall(page: Page, snap: Snap, me: number): Promise<void> {
  // Dusk. The player in front with the scroll up (its mark on the ground before it); a friend's meteor coming in
  // from the west along the square's south edge.
  await run(page, `__scrim.timeOfDay(18.6)`);
  const friend = await recruit(page, 0, "Kestrel");
  await put(page, friend, 33.0, 20.3, 0, "starfall-scroll");
  await put(page, me, 35.4, 23.2, 0.1, "starfall-scroll");
  await hold(page, 0.5, { aimAngle: 0.1, aimDist: 2.6 });
  await callDown(page, friend, 40.4, 20.4);
  await hold(page, 2.5 - 0.25, { aimAngle: 0.1, aimDist: 2.6 });
  console.log(`[arcana-nature] meteors in the air: ${await count(page, "projectile", "starfall-meteor")}`);
  await logState(page, "fall");
  await frameAt(page, snap, "starfall-fall", [37.6, 21.8, 7.5]);
  // Golden hour: the fires out; then the player's own, read and cast for real, six seconds after it struck.
  await hold(page, 1, { aimAngle: 0.1, aimDist: 2.6 });
  await run(page, `__scrim.game.sim.removeSoldier(${friend})`);
  await run(page, `__scrim.timeOfDay("golden")`);
  await put(page, me, 45.2, 20.2, Math.PI, "starfall-scroll");
  await hold(page, 14, { aimAngle: Math.PI, aimDist: 6.6 });
  await hold(page, 0.84, { buttons: FIRE, aimAngle: Math.PI, aimDist: 6.6 });
  // (The scroll put away: its mark with it.)
  await run(page, `__scrim.arm("carbine", { reserve: 90 }, ${me})`);
  await hold(page, 2.5 + 6, { aimAngle: Math.PI, aimDist: 6.6 });
  console.log(`[arcana-nature] fires burning: ${await count(page, "area", "starfall-fire")}`);
  await logState(page, "crater");
  await frameAt(page, snap, "starfall-crater", [40.2, 20.4, 8.5]);
}

async function bloodthirst(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay("golden")`);
  // (Turned north-east: its blade clear of the long shadow its holder throws.)
  await put(page, me, 31.5, 22.6, -0.8, "bloodthirst-blade");
  await hold(page, 0.5, { aimAngle: -0.8 });
  await frameAt(page, snap, "bloodthirst-hand", [31.85, 22.3, 2.2]);
  // A foe a step off, with health to spare; three slashes, the third just landed.
  await run(page, `__scrim.timeOfDay(18.7)`);
  const foe = await recruit(page, 1, "Viper");
  await put(page, foe, 32.8, 22.95, Math.PI);
  await run(page, `(() => { const g = __scrim.game; g.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; }); g.sim.soldier(${foe}).hp = 400; g.sim.soldier(${me}).hp = 30; })()`);
  const aim = Math.atan2(22.95 - 22.6, 32.8 - 31.5);
  await hold(page, 0.3, { aimAngle: aim, aimDist: 1.3 });
  await hold(page, 0.55 * 2 + 0.09, { buttons: FIRE, aimAngle: aim, aimDist: 1.3 });
  const s = await run(page, `JSON.stringify(__scrim.game.sim.state.soldiers.map((s) => ({ id: s.id, hp: s.hp })))`);
  console.log(`[arcana-nature] after three slashes: ${s}`);
  await frameAt(page, snap, "bloodthirst-motes", [32.1, 22.8, 3.2]);
  await run(page, `__scrim.game.sim.removeSoldier(${foe})`);
}

/** The local player, standing at (x, y), aims along `angle` — its rig too (it faces the cursor, not its command: the aim point is put there). */
const face = (page: Page, x: number, y: number, angle: number): Promise<unknown> => run(page, `__scrim.setAim(${x + Math.cos(angle) * 3}, ${y + Math.sin(angle) * 3})`);

async function mirror(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay("golden")`);
  await put(page, me, 31.5, 22.6, 0.5, "mirror-ward");
  await face(page, 31.5, 22.6, 0.5);
  await hold(page, 0.8, { aimAngle: 0.5 });
  await frameAt(page, snap, "mirror-hand", [31.8, 22.8, 2.4]);
  // Dusk. A rifleman 5.5 m to the west fires at the ward, held turned 0.4 rad off him: the frame is taken as his
  // first bright tracer round's next leg is two metres off the glass (a quarter speed: the streaks hold still enough).
  await run(page, `__scrim.timeOfDay(18.7)`);
  const turn = Math.PI - 0.4;
  const foe = await recruit(page, 1, "Viper");
  await put(page, foe, 30.0, 22.0, 0);
  await put(page, me, 35.5, 22.0, turn, "mirror-ward");
  await face(page, 35.5, 22.0, turn);
  await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
  await hold(page, 0.6, { aimAngle: turn });
  await run(
    page,
    `(() => { const g = __scrim.game; window.__ward = { bright: 0, reflects: 0, legs: [] };
      g.sim.events.on("reflect", () => { window.__ward.reflects++; });
      g.sim.events.on("bullet", (e) => { window.__ward.legs.push([+e.x0.toFixed(2), +e.y0.toFixed(2), +e.x1.toFixed(2), +e.y1.toFixed(2), e.tracer ? 1 : 0, e.after ?? 0]); if (e.tracer && e.mirror !== undefined) window.__ward.bright++; });
      g.puppets.set(${foe}, { aimAngle: 0, buttons: ${FIRE} }); __scrim.slowMotion(0.25); })()`,
  );
  await stepUntil(page, "window.__ward.bright > 0", 6, { aimAngle: turn });
  await run(page, `__scrim.game.puppets.set(${foe}, { aimAngle: 0 })`);
  await hold(page, 5 / 64, { aimAngle: turn });
  console.log(`[arcana-nature] the ward: ${await run(page, "JSON.stringify(window.__ward)")}`);
  await logState(page, "tracer");
  await frameAt(page, snap, "mirror-tracer", [33.4, 22.9, 5.4]);
  await run(page, `(() => { __scrim.slowMotion(1); __scrim.setAim(null); __scrim.game.puppets.delete(${foe}); __scrim.game.sim.removeSoldier(${foe}); })()`);
}

async function bones(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay(18.6)`);
  // An enemy four metres east, shot down for real (it falls away from the player); then the wand, and the call.
  const viper = await recruit(page, 1, "Viper");
  await put(page, viper, 34.4, 22.4, Math.PI);
  await put(page, me, 30.6, 22.6, 0, "carbine");
  const aim = Math.atan2(22.4 - 22.6, 34.4 - 30.6);
  await face(page, 30.6, 22.6, aim);
  await run(page, `(() => { const g = __scrim.game; g.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; }); g.sim.soldier(${viper}).hp = 5; g.settings.godMode = false; g.applySettings(); })()`);
  await hold(page, 0.2, { aimAngle: aim, aimDist: 3.8 });
  await stepUntil(page, `!__scrim.game.sim.soldier(${viper}).alive`, 2, { buttons: FIRE, aimAngle: aim, aimDist: 3.8 });
  await run(page, `(() => { const g = __scrim.game; g.settings.godMode = true; g.applySettings(); __scrim.arm("bonecaller", {}, ${me}); window.__bones = { raised: 0, stabs: 0 }; g.sim.events.on("raise", () => { window.__bones.raised++; }); g.sim.events.on("melee", () => { window.__bones.stabs++; }); })()`);
  // (The body down; the aim on where it stood.)
  await run(page, `__scrim.setAim(34.4, 22.4)`);
  await hold(page, 1.1, { aimAngle: aim, aimDist: 3.8 });
  await stepUntil(page, "window.__bones.raised > 0", 2, { buttons: FIRE, aimAngle: aim, aimDist: 3.8 });
  // Half way up.
  await hold(page, 0.5, { aimAngle: aim, aimDist: 3.8 });
  console.log(`[arcana-nature] raised: ${await run(page, "JSON.stringify(__scrim.game.sim.state.soldiers.map((s) => ({ id: s.id, team: s.team, alive: s.alive, summon: s.summon, x: +s.x.toFixed(2), y: +s.y.toFixed(2) })))")}`);
  await frameAt(page, snap, "bones-rising", [32.6, 22.6, 4.6]);
  // The next enemy, held still two steps off; the bots think: the skeleton goes for it.
  await run(page, `__scrim.game.sim.removeSoldier(${viper})`);
  const cobra = await recruit(page, 1, "Cobra");
  await put(page, cobra, 36.6, 23.6, Math.PI);
  await run(page, `(() => { const g = __scrim.game; g.sim.soldier(${cobra}).spawnGuard = 0; g.sim.soldier(${cobra}).hp = 400; g.puppets.set(${cobra}, { aimAngle: Math.PI }); Object.assign(g.settings, { botsAi: true }); g.applySettings(); })()`);
  await stepUntil(page, "window.__bones.stabs > 0", 5, { aimAngle: aim, aimDist: 3.8 });
  await hold(page, 0.12, { aimAngle: aim, aimDist: 3.8 });
  await logState(page, "hunt");
  await frameAt(page, snap, "bones-hunt", [35.6, 23.2, 3.4]);
  await run(page, `(() => { const g = __scrim.game; __scrim.setAim(null); g.puppets.delete(${cobra}); g.sim.removeSoldier(${cobra}); Object.assign(g.settings, { botsAi: false }); g.applySettings(); })()`);
}

/** Button bit: crouch (sim/command.ts BUTTON.Crouch). */
const CROUCH = 1 << 11;

async function thorn(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay("golden")`);
  // The seed thrown for real at a spot six metres east; the frame half a second after it splits.
  await put(page, me, 29.5, 23.0, 0, "thornseed");
  await run(page, `__scrim.setAim(35.5, 23.0)`);
  await hold(page, 0.3, { aimAngle: 0, aimDist: 6 });
  await hold(page, 0.3, { buttons: FIRE, aimAngle: 0, aimDist: 6 });
  const hedge = `__scrim.game.sim.state.entities.find((e) => e.kind === "area" && e.def === "thorn-hedge")`;
  await stepUntil(page, `${hedge} !== undefined`, 4, { aimAngle: 0, aimDist: 6 });
  // (The thrower's hands on a rifle from here: no next seed's arc over the picture.)
  await run(page, `(() => { __scrim.arm("carbine", { reserve: 90 }, ${me}); __scrim.setAim(null); })()`);
  console.log(`[arcana-nature] the hedge: ${await run(page, `JSON.stringify((({ x, y, age }) => ({ x: +x.toFixed(2), y: +y.toFixed(2), age }))(${hedge}))`)}`);
  const [hx, hy] = (await run(page, `(() => { const a = ${hedge}; return [a.x, a.y]; })()`)) as [number, number];
  const t0 = (await run(page, "performance.now()")) as number;
  await hold(page, 0.55, { aimAngle: 0, aimDist: 6 });
  // (A ring of timed tiles rising: what a frame of it costs, drawn — the level's textures follow each change.)
  console.log(`[arcana-nature] 0.55 s of growing (35 ticks, one frame drawn): ${Math.round(((await run(page, "performance.now()")) as number) - t0)} ms; tiles owned: ${await run(page, "__scrim.game.sim.state.owned.length")}`);
  await frameAt(page, snap, "thorn-growing", [hx, hy + 0.2, 6.4]);
  // Grown. A friend crouched inside it, an enemy seven metres west firing at him (the thrower out of the way).
  await hold(page, 1.2, { aimAngle: 0, aimDist: 6 });
  await run(page, `__scrim.teleport(${hx + 4}, ${hy + 6.5}, ${me})`);
  const friend = await recruit(page, 0, "Kestrel");
  const foe = await recruit(page, 1, "Viper");
  await put(page, friend, hx - 0.6, hy, Math.PI);
  await put(page, foe, hx - 7.5, hy + 0.3, 0);
  await run(
    page,
    `(() => { const g = __scrim.game; g.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; });
      g.puppets.set(${friend}, { aimAngle: Math.PI, buttons: ${CROUCH} }); g.puppets.set(${foe}, { aimAngle: Math.atan2(-0.3, 6.9), buttons: ${CROUCH} }); })()`,
  );
  await hold(page, 0.7, { aimAngle: 0, aimDist: 6 });
  await run(page, `__scrim.game.puppets.set(${foe}, { aimAngle: Math.atan2(-0.3, 6.9), buttons: ${CROUCH | FIRE} })`);
  await hold(page, 0.62, { aimAngle: 0, aimDist: 6 });
  await logState(page, "cover");
  console.log(`[arcana-nature] the hedge's tiles: ${await run(page, "JSON.stringify(__scrim.game.sim.state.tiles.map((c) => c.hp))")}`);
  await frameAt(page, snap, "thorn-cover", [hx - 3.2, hy + 0.2, 6.6]);
  await run(page, `(() => { const g = __scrim.game; __scrim.setAim(null); g.puppets.delete(${friend}); g.puppets.delete(${foe}); g.sim.removeSoldier(${friend}); g.sim.removeSoldier(${foe}); })()`);
}

export const ARCANA_NATURE_SCENARIOS: Scenarios = {
  "arcana-nature": async (page, shoot) => {
    const snap: Snap = process.env.ARCANA_DRY ? async () => {} : shoot;
    const [me] = await stage(page, { time: process.env.ARCANA_TIME ?? "golden", ai: false, fog: false, god: true });
    await hud(page, false);
    await warmUp(page);
    await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
    const only = process.env.ARCANA_ITEM;
    if (!only || only === "starfall") await starfall(page, snap, me!);
    if (!only || only === "bloodthirst") await bloodthirst(page, snap, me!);
    if (!only || only === "mirror") await mirror(page, snap, me!);
    if (!only || only === "bones") await bones(page, snap, me!);
    if (!only || only === "thorn") await thorn(page, snap, me!);
  },
};
