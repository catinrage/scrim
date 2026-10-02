/**
 * Buildings, batch 3 — walls and ground (docs/plan/milestones/buildings.md), on Dust Yard: `build-ground`.
 * `GROUND_ONLY` (comma-separated part names) runs a part of it; `GROUND_ONLY=measure` is the one measurement.
 */
import type { Page } from "playwright-core";
import { reopen, run, warmUp, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

/** Open sand in the courtyard's south-west, in the afternoon sun. */
const SUNNY = { x: 17.5, y: 15.5 } as const;

/** Run the game `seconds` on (the local player's command overridden by `cmd`); nobody keeps a spawn's shield: it is no part of a still. */
const hold = (page: Page, seconds: number, cmd: Record<string, unknown> | null = null): Promise<unknown> =>
  run(
    page,
    `(() => { const g = __scrim.game; const before = g.forced; ${cmd ? `g.forced = { ...before, ...${js(cmd)} };` : ""} try { for (let t = 0; t < ${seconds} - 1e-9; t += 1 / 64) { for (const s of g.sim.state.soldiers) s.spawnGuard = 0; g.advance(1 / 64, false); } } finally { g.forced = before; } g.render(); })()`,
  );

async function still(page: Page, time: string | number, settings: Record<string, unknown> = {}): Promise<void> {
  await run(
    page,
    `(() => { const g = __scrim.game; g.restart(); for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); g.puppets.clear(); Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: false, infiniteAmmo: false, moonlight: 1, ...${js(settings)} }); g.applySettings(); __scrim.timeOfDay(${js(time)}); __scrim.ext.build.clear(); __scrim.ext.build.menu(false); __scrim.ext.build.plan(null); __scrim.camera(null); __scrim.setAim(null); })()`,
  );
}

const place = (page: Page, def: string, x: number, y: number, turn = 0, progress = 1): Promise<unknown> => run(page, `__scrim.ext.build.place(${js(def)}, ${x}, ${y}, ${turn}, ${progress})`);

/** Hurt building `id` so that it has `share` of its hit points left. */
const hurtTo = (page: Page, id: number, share: number): Promise<unknown> =>
  run(page, `(() => { const e = __scrim.ext.build.list().find((b) => b.id === ${id}); if (!e) return; const s = __scrim.game.sim; const w = s.world.get(${id}); w.hp = Math.max(1, w.hp * ${share}); for (const o of s.state.owned) if (o.owner === ${id}) { const c = s.state.tiles.find((t) => t.i === o.i); if (c) c.hp = w.hp; } })()`);

/** The north of the courtyard (open sand, rows 10–12, x 28–43): each of them close, by day, to look the models over. */
async function probe(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  const only = (process.env.GROUND_PROBE ?? "bags,wall,things").split(",");
  await still(page, 14.5, { buildCaps: false });
  await run(page, `__scrim.teleport(25.5, 14.5)`);
  await run(page, `__scrim.setAim(30, 11)`);
  if (only.includes("bags")) {
    // Sandbags along y 11: five whole (two shot up), one half built, two staked out; a wrecked one's heap beyond.
    const bags: number[] = [];
    for (let i = 0; i < 5; i++) bags.push((await place(page, "sandbags", 28.5 + i, 11.5)) as number);
    await hurtTo(page, bags[2]!, 0.2);
    await hurtTo(page, bags[3]!, 0.6);
    await place(page, "sandbags", 33.5, 11.5, 0, 0.5);
    await place(page, "sandbags", 34.5, 11.5, 0, 0);
    const gone = (await place(page, "sandbags", 35.5, 11.5)) as number;
    await run(page, `__scrim.ext.build.hurt(${gone}, 9999)`);
    await run(page, `__scrim.camera(${js({ x: 32, y: 11.5, viewHeight: 5 })})`);
    await hold(page, 0.3);
    await warmUp(page);
    await snap("probe-bags");
    await run(page, "__scrim.ext.build.clear()");
  }
  if (only.includes("wall")) {
    // A wall along y 11: two whole (one blasted), the gate, one more, one in its shuttering, one staked, a heap.
    const wall: number[] = [];
    for (const tx of [28, 29]) wall.push((await place(page, "blast-wall", tx + 0.5, 11.5)) as number);
    await hurtTo(page, wall[1]!, 0.25);
    await place(page, "team-gate", 30.5, 11.5, 1);
    await place(page, "blast-wall", 31.5, 11.5);
    await place(page, "blast-wall", 32.5, 11.5, 0, 0.5);
    await place(page, "blast-wall", 33.5, 11.5, 0, 0);
    const gone = (await place(page, "blast-wall", 34.5, 11.5)) as number;
    await run(page, `__scrim.ext.build.hurt(${gone}, 9999)`);
    await run(page, `__scrim.camera(${js({ x: 31.5, y: 11.5, viewHeight: 5.5 })})`);
    await hold(page, 0.3);
    await warmUp(page);
    await snap("probe-wall");
    await run(page, "__scrim.ext.build.clear()");
  }
  if (only.includes("things")) {
    // Wire, the tower, the pads.
    for (let i = 0; i < 4; i++) await place(page, "barbed-wire", 28.5 + i, 10.5);
    await place(page, "watchtower", 35, 11, 0);
    await place(page, "pad-entrance", 29.5, 12.5);
    await place(page, "pad-exit", 31.5, 12.5);
    await run(page, `__scrim.camera(${js({ x: 32, y: 11.4, viewHeight: 5.5 })})`);
    await hold(page, 0.3);
    await warmUp(page);
    await snap("probe-things");
    await run(page, "__scrim.ext.build.clear()");
  }
}

/** A soldier of `team` standing at (x, y) facing `aim`, driven as a puppet: its id. */
const stand = (page: Page, name: string, team: number, x: number, y: number, aim: number): Promise<number> =>
  run(page, `(() => { const g = __scrim.game; const s = g.sim.addSoldier({ name: ${js(name)}, team: ${team}, isBot: true, x: ${x}, y: ${y}, aim: ${aim} }); g.puppets.set(s.id, { aimAngle: ${aim}, aimDist: 4 }); return s.id; })()`) as Promise<number>;

/** Puppet `id`'s command from now on. */
const puppet = (page: Page, id: number, cmd: Record<string, unknown>): Promise<unknown> => run(page, `__scrim.game.puppets.set(${id}, ${js(cmd)})`);

/** The plan of building `def` as a command carries it. */
const planOf = async (page: Page, def: string): Promise<{ def: number; turn: number }> => {
  const index = (await run(page, `(__scrim.ext.build.plan(${js(def)}), __scrim.ext.build.state().def)`)) as number;
  await run(page, `__scrim.ext.build.plan(null)`);
  return { def: index, turn: 0 };
};

const FIRE = 1;
const USE = 8;
const WALK = 16;
const CROUCH = 2048;
const north = -Math.PI / 2;
const south = Math.PI / 2;
/** The middle of the courtyard's south: open sand under the evening sun (rows 22–26, x 26–36). */
const ROW = 22.5;

/** A sandbag line half built at golden hour: three tiles whole, one going up under a kneeling builder, three staked out. */
async function bagsGolden(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "golden", { buildCaps: false });
  await run(page, `__scrim.teleport(26.6, 24.4)`);
  await run(page, `__scrim.setAim(31, 22.2)`);
  for (const tx of [28, 29, 30]) await place(page, "sandbags", tx + 0.5, ROW);
  for (const tx of [31, 32, 33, 34]) await place(page, "sandbags", tx + 0.5, ROW, 0, 0);
  const builder = await stand(page, "Builder", 0, 31.5, 21.1, south);
  await run(page, `__scrim.arm("builder-kit", null, ${builder})`);
  const plan = await planOf(page, "sandbags");
  await hold(page, 0.6);
  await puppet(page, builder, { aimAngle: south, aimDist: 1.4, buttons: FIRE, build: plan });
  await hold(page, 1.0);
  const list = JSON.parse((await run(page, "JSON.stringify(__scrim.ext.build.list().map((b) => +b.progress.toFixed(2)))")) as string) as number[];
  console.log(`[build-ground] the line: ${js(list)}`);
  await run(page, `__scrim.camera(${js({ x: 31.2, y: 22.5, viewHeight: 6.4 })})`);
  await hold(page, 0.03);
  await warmUp(page);
  await snap("sandbags-half-built-golden");
}

/** Sandbags under fire: a defender crouched behind them, the rounds meant for him tearing the bags; one tile gone. */
async function bagsShot(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, 15.5, { buildCaps: false });
  await run(page, `__scrim.teleport(28.2, 24.6)`);
  await run(page, `__scrim.setAim(31, 21)`);
  const bags: number[] = [];
  for (const tx of [28, 29, 30, 31, 32, 33]) bags.push((await place(page, "sandbags", tx + 0.5, ROW)) as number);
  await hurtTo(page, bags[1]!, 0.5);
  await hurtTo(page, bags[2]!, 0.12);
  await hurtTo(page, bags[3]!, 0.3);
  await run(page, `__scrim.ext.build.hurt(${bags[4]!}, 9999)`);
  const def = await stand(page, "Raider", 0, 30.6, 23.45, north);
  await puppet(page, def, { aimAngle: north, aimDist: 4, buttons: CROUCH });
  const foe = await stand(page, "Trooper", 1, 30.1, 19.5, south);
  await run(page, `__scrim.arm("ak47", null, ${foe})`);
  await hold(page, 0.5);
  await puppet(page, foe, { aimAngle: Math.atan2(23.45 - 19.5, 30.6 - 30.1), aimDist: 4, buttons: FIRE });
  await run(page, `__scrim.camera(${js({ x: 30.8, y: 21.9, viewHeight: 6.4 })})`);
  await hold(page, 0.42);
  await warmUp(page);
  await snap("sandbags-shot-up");
}

/** The wall broken by a blast: two rockets into its middle, the dust still in the air. */
async function wallBlast(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, 16.5, { buildCaps: false });
  await run(page, `__scrim.teleport(27.3, 25)`);
  await run(page, `__scrim.setAim(31, 22)`);
  for (let tx = 27; tx <= 35; tx++) await place(page, "blast-wall", tx + 0.5, ROW);
  await stand(page, "Raider", 0, 29.4, 24.7, north);
  await run(page, `__scrim.camera(${js({ x: 31.4, y: 22.3, viewHeight: 7 })})`);
  await hold(page, 0.3);
  // A rocket into one tile, then one into the next: a gap two tiles wide, its neighbours cracked.
  await run(page, `__scrim.ext.areas.blast(31.5, 21.9, "rpg-rocket", 0.6)`);
  await hold(page, 0.7);
  await run(page, `__scrim.ext.areas.blast(32.5, 21.9, "rpg-rocket", 0.6)`);
  await hold(page, 0.42);
  const left = (await run(page, "__scrim.ext.build.list().length")) as number;
  console.log(`[build-ground] the wall: ${left} of 9 tiles stand`);
  await warmUp(page);
  await snap("wall-blasted");
}

/** The wall by night: a floodlight on one side of it, its shadow on the other — and what is cast, in its shuttering. */
async function wallNight(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "night", { moonlight: 0.5, buildCaps: false });
  await run(page, `__scrim.teleport(31.8, 24.7)`);
  await run(page, `__scrim.setAim(30.6, 26.4)`);
  for (let tx = 29; tx <= 33; tx++) await place(page, "blast-wall", tx + 0.5, ROW);
  await place(page, "blast-wall", 34.5, ROW, 0, 0.55);
  await place(page, "blast-wall", 35.5, ROW, 0, 0);
  // The lamp north-west of it, aimed down along its face and across it.
  await place(page, "floodlight", 27.5, 19.5, 2);
  await stand(page, "Trooper", 1, 31.4, 20.4, 0.4);
  await run(page, `__scrim.camera(${js({ x: 31.6, y: 22, viewHeight: 8.5 })})`);
  await hold(page, 4);
  await warmUp(page);
  await snap("wall-night-shadow");
}

/** The gate half open: a friend coming through it, an enemy outside. */
async function gateHalf(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "golden", { buildCaps: false });
  await run(page, `__scrim.teleport(28.4, 24.8)`);
  await run(page, `__scrim.setAim(31.5, 22)`);
  for (let tx = 28; tx <= 35; tx++) if (tx !== 31) await place(page, "blast-wall", tx + 0.5, ROW);
  await place(page, "team-gate", 31.5, ROW, 1);
  await stand(page, "Trooper", 1, 33.5, 20.5, 2.45);
  const mate = await stand(page, "Raider", 0, 31.5, 25.2, north);
  await run(page, `__scrim.camera(${js({ x: 31.5, y: 22.4, viewHeight: 6.2 })})`);
  await hold(page, 0.3);
  await puppet(page, mate, { aimAngle: north, aimDist: 4, moveY: -1, buttons: WALK });
  // Tick by tick until its leaves are half apart.
  let open = 0;
  for (let i = 0; i < 200 && open < 0.5; i++) {
    await hold(page, 1 / 64);
    open = (await run(page, `(__scrim.ext.build.list().find((b) => b.def === "team-gate")?.work[0]?.open ?? 0)`)) as number;
  }
  console.log(`[build-ground] the gate: ${open.toFixed(2)} open`);
  await warmUp(page);
  await snap("gate-half-open");
}

/** The gate shut by night, with the fog of war: its lamps, and nothing seen of what stands beyond it. */
async function gateNight(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "night", { moonlight: 0.6, fogOfWar: true, buildCaps: false });
  await run(page, `__scrim.teleport(30.4, 24.6)`);
  await run(page, `__scrim.setAim(31.5, 21)`);
  for (let tx = 27; tx <= 36; tx++) if (tx !== 31) await place(page, "blast-wall", tx + 0.5, ROW);
  await place(page, "team-gate", 31.5, ROW, 1);
  await stand(page, "Trooper", 1, 31.8, 20.6, south);
  await stand(page, "Trooper", 1, 29.6, 20.2, 1.2);
  await run(page, `__scrim.camera(${js({ x: 31.5, y: 22.6, viewHeight: 7 })})`);
  await hold(page, 0.6);
  await warmUp(page);
  await snap("gate-shut-night-fog");
}

/** Wire: an enemy pushing through a belt of it, slowed and cut, a defender firing over it. */
async function wire(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, 16.2, { buildCaps: false });
  await run(page, `__scrim.teleport(29.2, 25.3)`);
  await run(page, `__scrim.setAim(31.2, 21.4)`);
  for (let tx = 27; tx <= 35; tx++) await place(page, "barbed-wire", tx + 0.5, ROW);
  for (let tx = 29; tx <= 33; tx++) await place(page, "barbed-wire", tx + 0.5, ROW + 1);
  const foe = await stand(page, "Trooper", 1, 31.4, 20.4, south);
  await run(page, `__scrim.arm("builder-kit")`);
  await run(page, `__scrim.arm("ak47")`);
  await run(page, `__scrim.camera(${js({ x: 31.3, y: 22.9, viewHeight: 6 })})`);
  await hold(page, 0.3);
  await puppet(page, foe, { aimAngle: south, aimDist: 4, moveY: 1 });
  await hold(page, 1.25);
  const s = JSON.parse((await run(page, `JSON.stringify((() => { const s = __scrim.game.sim.soldier(${foe}); return { y: +s.y.toFixed(2), status: s.status.map((x) => x.id) }; })())`)) as string);
  console.log(`[build-ground] in the wire: ${js(s)}`);
  await warmUp(page);
  await snap("wire-snared");
}

/**
 * The tower with the player on it, the fog of war on: a wall 2.2 m tall a metre in front of it, and what he gains
 * over it, looking down the yard — the floor beyond the 8.6 m the wall still hides of it, and whoever stands further
 * than 2.4 m behind the wall: three seen, a fourth close under the wall who is not.
 */
async function towerFog(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, 15.2, { fogOfWar: true, buildCaps: false });
  // The tower in the yard's west, facing east; the wall north to south a metre in front of it.
  const tower = (await place(page, "watchtower", 16, 15, 0)) as number;
  for (let ty = 11; ty <= 17; ty++) await place(page, "blast-wall", 18.5, ty + 0.5, 1);
  await run(page, `__scrim.teleport(16.6, 15)`);
  await run(page, `(() => { const me = __scrim.game.sim.soldier(__scrim.game.localId); me.perch = ${tower}; me.lift = 1.2; })()`);
  await run(page, `__scrim.setAim(31, 15.4)`);
  const west = Math.PI;
  await stand(page, "Trooper", 1, 23.6, 16.3, west);
  await stand(page, "Trooper", 1, 30.4, 13.4, 2.8);
  await stand(page, "Trooper", 1, 36.2, 16.8, west);
  await stand(page, "Trooper", 1, 20.4, 14.4, west);
  await run(page, `__scrim.camera(${js({ x: 27.2, y: 15.2, viewHeight: 16.2 })})`);
  await hold(page, 0.6);
  const seen = JSON.parse((await run(page, `JSON.stringify((() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); return { eye: g.visibility.eyeZ, sees: g.sim.state.soldiers.filter((s) => s.team !== me.team).map((s) => [s.x, g.visibility.canSeeSoldier(s.x, s.y, undefined, s.id)]) }; })())`)) as string);
  console.log(`[build-ground] on the tower: ${js(seen)}`);
  await warmUp(page);
  await snap("tower-sees-over-wall-fog");
}

/**
 * The tower close, at golden hour: a man on its deck, another on its ladder; its shadow — four legs, the deck, the
 * parapet, the ladder — on the sand beside it.
 */
async function towerClose(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "golden", { buildCaps: false });
  // Facing west: its ladder on the east, toward the picture's middle.
  const tower = (await place(page, "watchtower", 28, 22, 2)) as number;
  await run(page, `__scrim.teleport(27.7, 21.8)`);
  await run(page, `(() => { const me = __scrim.game.sim.soldier(__scrim.game.localId); me.perch = ${tower}; me.lift = 1.2; })()`);
  await run(page, `__scrim.setAim(23, 20.5)`);
  const mate = await stand(page, "Raider", 0, 29.55, 22.05, Math.PI);
  await run(page, `__scrim.camera(${js({ x: 29.7, y: 23.3, viewHeight: 6.6 })})`);
  await hold(page, 0.3);
  await puppet(page, mate, { aimAngle: Math.PI, aimDist: 3, buttons: USE });
  await hold(page, 0.45);
  await warmUp(page);
  await snap("tower-close-golden");
}

/** The pads by night: someone on the entrance as it counts, the exit waiting. */
async function padsCharge(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, "night", { moonlight: 0.55, buildCaps: false });
  await run(page, `__scrim.teleport(27.2, 24.6)`);
  await run(page, `__scrim.setAim(30, 23)`);
  await place(page, "pad-entrance", 29.5, 22.5);
  await place(page, "pad-exit", 34.5, 23.5);
  const rider = await stand(page, "Raider", 0, 29.5, 22.5, 0.2);
  await run(page, `__scrim.camera(${js({ x: 31.6, y: 23, viewHeight: 5.6 })})`);
  await hold(page, 0.86);
  const st = await run(page, `JSON.stringify(__scrim.ext.build.list()[0].work[0])`);
  console.log(`[build-ground] the entrance: ${st} for ${rider}`);
  await warmUp(page);
  await snap("pads-counting-night");
  // … and as he arrives.
  await hold(page, 0.2);
  await warmUp(page);
  await snap("pads-arrival-night");
}

/**
 * One measurement (no still): on Dust Valley, the frame a tile is laid in and the frame one breaks in, against the
 * frames round them — each a whole frame, the GPU's work waited for. `GROUND_ONLY=measure`.
 */
async function measure(page: Page): Promise<void> {
  await reopen(page, "map=dust-valley");
  await still(page, 14, { buildCaps: false });
  const out = await run(
    page,
    `(() => {
      const g = __scrim.game; const gl = g.renderer.gl; const px = new Uint8Array(4);
      const frame = () => { const t = performance.now(); g.advance(1 / 64); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
      const me = g.sim.soldier(g.localId); const map = g.sim.map;
      // Open tiles in view of the player: a row east of it, a tile apart.
      const spots = [];
      for (let dy = 1; spots.length < 16 && dy < 6; dy++) for (let dx = -8; spots.length < 16 && dx <= 8; dx += 2) { const tx = Math.floor(me.x) + dx; const ty = Math.floor(me.y) + dy; if (map.inBounds(tx, ty) && !map.isSolid(tx, ty)) spots.push([tx + 0.5, ty + 0.5]); }
      for (let i = 0; i < 90; i++) frame();
      const plain = []; const lay = []; const brk = []; const ids = [];
      for (let i = 0; i < 120; i++) plain.push(frame());
      // What a first break-up costs once whatever breaks (its debris, its scorch, its smoke: built on first use) is paid
      // before the tiles are measured, by a blast in the open — and told by itself.
      __scrim.ext.areas.blast(me.x - 6, me.y - 3, "rpg-rocket", 0.6);
      const first = frame();
      for (let i = 0; i < 30; i++) frame();
      // (The sim's own part of each, the debug action, is timed by itself.)
      const sim = [];
      const timed = (fn) => { const t = performance.now(); const v = fn(); sim.push(performance.now() - t); return v; };
      for (const [x, y] of spots) { ids.push(timed(() => __scrim.ext.build.place("sandbags", x, y))); lay.push(frame()); for (let i = 0; i < 5; i++) plain.push(frame()); }
      const stood = __scrim.ext.build.list().length;
      for (const id of ids) { timed(() => __scrim.ext.build.hurt(id, 9999)); brk.push(frame()); for (let i = 0; i < 5; i++) plain.push(frame()); }
      const stat = (a) => { const s = [...a].sort((p, q) => p - q); return { median: +s[Math.floor(s.length / 2)].toFixed(2), p95: +s[Math.floor(s.length * 0.95)].toFixed(2), max: +s[s.length - 1].toFixed(2), n: s.length }; };
      const all = (a) => a.map((v) => Math.round(v));
      return JSON.stringify({ tiles: map.w + " x " + map.h, laid: stood, left: __scrim.ext.build.list().length, plain: stat(plain), lay: stat(lay), broke: stat(brk), sim: stat(sim), firstBlast: Math.round(first), series: { lay: all(lay), broke: all(brk) } });
    })()`,
  );
  console.log(`[build-ground] a tile laid and a tile broken on Dust Valley, ms a frame: ${out}`);
}

const PARTS: Readonly<Record<string, (page: Page, snap: (name: string) => Promise<void>) => Promise<void>>> = {
  measure,
  probe,
  "bags-golden": bagsGolden,
  "bags-shot": bagsShot,
  "wall-blast": wallBlast,
  "wall-night": wallNight,
  "gate-half": gateHalf,
  "gate-night": gateNight,
  wire,
  "tower-fog": towerFog,
  "tower-close": towerClose,
  pads: padsCharge,
};

/** The parts a run with no GROUND_ONLY shoots: the stills (not the probe, nor the measurement). */
const STILLS = Object.keys(PARTS).filter((k) => k !== "probe" && k !== "measure");

export const BUILD_GROUND_SCENARIOS: Scenarios = {
  async "build-ground"(page, snap) {
    const only = (process.env.GROUND_ONLY ?? "").split(",").filter(Boolean);
    for (const [name, part] of Object.entries(PARTS)) {
      if (only.length > 0 ? !only.includes(name) : !STILLS.includes(name)) continue;
      await part(page, snap);
    }
    await run(page, "__scrim.camera(null)");
  },
};
