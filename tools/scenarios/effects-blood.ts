/**
 * `blood-walls` (effects track): blood on the wall behind a body. Viper is
 * placed right in front of a sandstone wall, a crate stack and a low wall on
 * Dust Yard and shot by the carbine, the Longshot and the Scattergun, at golden
 * hour and at night; frames just before and after each tracer arrives, as the
 * drips run and once the blood has dried, from the game's camera and in
 * close-ups (the camera pinned low, so the face is seen at a slant); then a
 * burst and an HE into a clean wall (the same layer's bullet holes and soot).
 * It fails if a wall behind a body gets no spatter, if a mark lands on a face
 * that does not face the shot, if blood lands on a wall's top (a regression: a
 * body's pool once painted the top of the wall it fell against), or if a burst
 * into a wall leaves no holes.
 */
import type { Page } from "playwright-core";
import { fail, run } from "./common";
import { arm, eventCount, js, pin, still, stepUntil, unpin, warmUp } from "./effects-kit";

const FIRE = 1;
const VIPER = `__scrim.game.sim.state.soldiers.find((s) => s.isBot)`;
type Snap = (name: string) => Promise<void>;

/** Stand Viper at (x, y) facing `aim`, alive, with `hp` (1000: it lives through the stage). */
async function placeViper(page: Page, x: number, y: number, aim: number, hp = 1000): Promise<void> {
  await run(page, `(() => { const b = ${VIPER}; b.alive = true; b.x = ${x}; b.y = ${y}; b.vx = 0; b.vy = 0; b.aim = ${aim}; b.hp = ${hp}; b.armour = 0; b.respawnTimer = 0; __scrim.game.interp.reset(); })()`);
}

/** Stand the player at (x, y) aiming at (ax, ay) with `gun` drawn. */
async function shooter(page: Page, x: number, y: number, ax: number, ay: number, gun: string): Promise<void> {
  await run(page, `__scrim.teleport(${x}, ${y})`);
  await run(page, `__scrim.setAim(${ax}, ${ay})`);
  await arm(page, gun);
  await run(page, "__scrim.debugStep(0.3)");
}

const splashCount = async (page: Page): Promise<number> => (await run(page, "__scrim.ext.effects.stats().wallSplashes || 0")) as number;
const facesMarked = async (page: Page): Promise<number> => (await run(page, "__scrim.game.renderer.decals.faces.slots.size")) as number;

/**
 * Fire one round: a frame when it leaves the muzzle (its tracer in flight, nothing on the wall yet), then one
 * the moment its hit shows (the tracer arrived). Returns how many splashes it made.
 */
async function shootAndLand(page: Page, snap: Snap, label: string): Promise<number> {
  const shots = await eventCount(page, "shot");
  const before = await splashCount(page);
  await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 2, { buttons: FIRE });
  await snap(`${label}-shot`);
  await stepUntil(page, `(fx().wallSplashes || 0) > ${before}`, 0.5);
  await snap(`${label}-landed`);
  return (await splashCount(page)) - before;
}

/** Step a standing Viper 3 m aside (so the wall behind it shows) while `fn` runs, then put it back. */
async function withoutViper(page: Page, fn: () => Promise<void>): Promise<void> {
  const back = (await run(page, `(() => { const b = ${VIPER}; if (!b.alive) return null; const at = [b.x, b.y]; b.x -= 3; __scrim.game.interp.reset(); return at; })()`)) as [number, number] | null;
  await fn();
  if (back) await run(page, `(() => { const b = ${VIPER}; b.x = ${back[0]}; b.y = ${back[1]}; __scrim.game.interp.reset(); })()`);
}

/**
 * A close-up of a face (close-ups only: the camera pinned 4.5 m up, so walls lean far out and the face is seen
 * at a slant): over the open floor 1.6 m in front of the face point (x, y). (nx, ny): its outward normal.
 */
async function faceView(page: Page, snap: Snap, name: string, x: number, y: number, nx: number, ny: number): Promise<void> {
  await withoutViper(page, async () => {
    await run(page, `__scrim.camera(${js({ x: x + nx * 1.6, y: y + ny * 1.6, viewHeight: 6.5, height: 4.5 })})`);
    await stepUntil(page, "false", 0.02);
    // The HUD's crosshair and tags would sit over the face.
    await run(page, `document.getElementById("ui").style.visibility = "hidden"`);
    await snap(name);
    await run(page, `document.getElementById("ui").style.visibility = ""`);
  });
}

/** The game's camera pinned over (x, y) at `viewHeight`, Viper stepped aside: what the wall behind it shows. */
async function revealed(page: Page, snap: Snap, name: string, x: number, y: number, viewHeight = 7): Promise<void> {
  await withoutViper(page, async () => {
    await pin(page, x, y, viewHeight);
    await stepUntil(page, "false", 0.02);
    await snap(name);
  });
}

/** The game's own camera: following the player, leaning toward the aim, the default view height. */
async function playView(page: Page, snap: Snap, name: string): Promise<void> {
  await unpin(page);
  await stepUntil(page, "false", 0.5);
  await snap(name);
}

/** Every blood stamp handed to the renderer (window.__blood): floor marks (x, y, z) and face marks (their face). */
const RECORD = `(() => {
  window.__blood = [];
  const r = __scrim.game.renderer; const render = r.render.bind(r);
  r.render = (view) => {
    for (const s of view.decals) if ([0, 4, 6, 7, 8].includes(s.kind)) window.__blood.push({ kind: s.kind, x: s.x, y: s.y, z: s.z, face: s.face ? { tx: s.face.tx, ty: s.face.ty, side: s.face.side, dry: !!s.face.dry } : null });
    render(view);
  };
})()`;

/** No floor blood on a wall's top (or off the floor it was made on); face marks only on `faces` (tile x, y, side). */
async function checkBlood(page: Page, label: string, faces: readonly (readonly [number, number, number])[]): Promise<void> {
  const r = JSON.parse(
    (await run(
      page,
      `(() => { const m = __scrim.game.sim.map; const ok = ${js(faces.map((f) => f.join(",")))};
        const b = window.__blood; window.__blood = [];
        const floor = b.filter((s) => !s.face);
        const tops = floor.filter((s) => s.z >= 2 || m.groundAt(s.x, s.y) !== s.z).length;
        const wrong = b.filter((s) => s.face && !s.face.dry && !ok.includes([s.face.tx, s.face.ty, s.face.side].join(","))).map((s) => s.face);
        return JSON.stringify({ floor: floor.length, face: b.length - floor.length, tops, wrong }); })()`,
    )) as string,
  ) as { floor: number; face: number; tops: number; wrong: unknown[] };
  console.log(`[blood] ${label}: ${js(r)}`);
  if (r.tops > 0) fail(`${label}: ${r.tops} blood marks on a wall's top or off their floor`);
  if (r.wrong.length > 0) fail(`${label}: marks on faces the spray never faced: ${js(r.wrong)}`);
}

export async function bloodWalls(page: Page, snap: Snap): Promise<void> {
  await still(page, "golden");
  await run(page, RECORD);
  // 1. A sandstone wall (the grenade yard's, x = 52..55, y = 39): its south face takes the spray; Viper 0.15 m
  //    in front of it. The carbine square on (Viper lives), then at a slant, then the Longshot (it dies: the
  //    user's report of a body shot against a wall).
  await placeViper(page, 53.5, 40.45, -Math.PI / 2);
  await shooter(page, 53.5, 44.5, 53.5, 40.45, "carbine");
  await warmUp(page);
  await pin(page, 53.5, 42.5, 7);
  await snap("sandstone-before");
  if ((await shootAndLand(page, snap, "sandstone-carbine")) < 1) fail("the carbine's hit left nothing on the sandstone wall behind Viper");
  await stepUntil(page, "false", 1.6);
  await snap("sandstone-carbine-drips");
  await revealed(page, snap, "sandstone-carbine-revealed", 53.5, 42.5);
  await faceView(page, snap, "sandstone-carbine-close", 53.5, 40, 0, 1);
  await placeViper(page, 52.5, 40.45, -Math.PI / 2);
  await shooter(page, 49.3, 43.9, 52.5, 40.45, "carbine");
  await pin(page, 52, 42.5, 7);
  if ((await shootAndLand(page, snap, "sandstone-slant")) < 1) fail("a slanting carbine hit left nothing on the sandstone wall");
  await stepUntil(page, "false", 1.6);
  await faceView(page, snap, "sandstone-slant-close", 52.8, 40, 0, 1);
  await placeViper(page, 54.7, 40.45, -Math.PI / 2, 100);
  await shooter(page, 54.4, 44.5, 54.7, 40.45, "longshot");
  await pin(page, 54, 42.5, 7);
  if ((await shootAndLand(page, snap, "sandstone-longshot")) < 1) fail("the Longshot's hit left nothing on the sandstone wall");
  await stepUntil(page, "false", 1.6);
  await snap("sandstone-longshot-drips");
  await faceView(page, snap, "sandstone-longshot-close", 54.2, 40, 0, 1);
  await playView(page, snap, "sandstone-play-view");
  await stepUntil(page, "false", 22);
  await faceView(page, snap, "sandstone-dried-close", 53.6, 40, 0, 1);
  await revealed(page, snap, "sandstone-dried", 53.8, 42.5);
  await checkBlood(page, "sandstone", [
    [52, 39, 3],
    [53, 39, 3],
    [54, 39, 3],
    [55, 39, 3],
  ]);
  // 2. A crate stack (x = 15, y = 13, 2.2 m): its south face; the Scattergun from 4 m, then the carbine.
  await placeViper(page, 15.5, 14.45, -Math.PI / 2);
  await shooter(page, 15.5, 18.5, 15.5, 14.45, "scattergun");
  await pin(page, 15.5, 16.5, 7);
  if ((await shootAndLand(page, snap, "crates-scattergun")) < 1) fail("the Scattergun's pellets left nothing on the crate stack");
  await stepUntil(page, "false", 1.2);
  await faceView(page, snap, "crates-scattergun-close", 15.5, 14, 0, 1);
  await placeViper(page, 15.5, 14.45, -Math.PI / 2);
  await shooter(page, 15.2, 18.5, 15.5, 14.45, "carbine");
  await pin(page, 15.5, 16.5, 7);
  await shootAndLand(page, snap, "crates-carbine");
  await stepUntil(page, "false", 1.6);
  await revealed(page, snap, "crates-revealed", 15.5, 16.5);
  await faceView(page, snap, "crates-carbine-close", 15.5, 14, 0, 1);
  await checkBlood(page, "crates", [
    [14, 13, 3],
    [15, 13, 3],
    [16, 13, 3],
  ]);
  // 3. A low wall (x = 18..20, y = 18, 0.95 m): chest-high spray passes over it; its top and the top of its
  //    north face take what comes down.
  await placeViper(page, 19.5, 17.62, Math.PI / 2);
  await shooter(page, 19.5, 13.5, 19.5, 17.62, "carbine");
  await pin(page, 19.5, 16, 7);
  await shootAndLand(page, snap, "low-wall-carbine");
  await stepUntil(page, "false", 1.6);
  await revealed(page, snap, "low-wall-carbine-revealed", 19.5, 16);
  await faceView(page, snap, "low-wall-carbine-close", 19.5, 18, 0, -1);
  await checkBlood(page, "low wall", [
    [18, 18, 2],
    [19, 18, 2],
    [20, 18, 2],
  ]);
  // 4. Night: the L wall's west face (x = 38), the carbine then the Longshot.
  await run(page, `__scrim.timeOfDay("night")`);
  await placeViper(page, 37.6, 13.5, Math.PI);
  await shooter(page, 32.5, 13.5, 37.6, 13.5, "carbine");
  await stepUntil(page, "false", 1);
  await pin(page, 35.5, 13.5, 7);
  await snap("night-before");
  await shootAndLand(page, snap, "night-carbine");
  await stepUntil(page, "false", 1.6);
  await snap("night-carbine-drips");
  await shooter(page, 32.5, 13.2, 37.6, 13.5, "longshot");
  await placeViper(page, 37.6, 13.5, Math.PI);
  await shootAndLand(page, snap, "night-longshot");
  await stepUntil(page, "false", 1.6);
  await snap("night-longshot-drips");
  await revealed(page, snap, "night-revealed", 35.5, 13.5);
  await faceView(page, snap, "night-close", 38, 13.5, -1, 0);
  await checkBlood(page, "night", [
    [38, 12, 0],
    [38, 13, 0],
    [38, 14, 0],
  ]);
  // 5. The same layer holds bullet holes and blast soot: a carbine burst into a clean wall (the grenade yard's
  //    east wall, its west face at x = 60), then an HE going off 0.7 m in front of it.
  await run(page, `__scrim.timeOfDay("golden")`);
  await placeViper(page, 50.5, 41.5, 0);
  await shooter(page, 55.5, 45.4, 60, 45.2, "carbine");
  const marks = (await run(page, "__scrim.ext.effects.stats().wallMarks")) as number;
  await stepUntil(page, `(fx().events.shot || 0) >= ${(await eventCount(page, "shot")) + 6}`, 3, { buttons: FIRE });
  await stepUntil(page, "false", 0.3);
  const holes = ((await run(page, "__scrim.ext.effects.stats().wallMarks")) as number) - marks;
  if (holes < 3) fail(`a burst into a wall left ${holes} holes`);
  await faceView(page, snap, "holes-close", 60, 45.2, -1, 0);
  await run(page, `__scrim.game.sim.events.emit("explode", { grenadeId: 9998, ownerId: __scrim.game.localId, x: 59.3, y: 45.6, z: 0, radius: 4.5 })`);
  await stepUntil(page, "false", 4);
  await faceView(page, snap, "soot-close", 60, 45.4, -1, 0);
  await pin(page, 57.5, 45.2, 7);
  await stepUntil(page, "false", 0.02);
  await snap("holes-soot");
  console.log(`[blood] faces marked: ${await facesMarked(page)}; splashes ${await splashCount(page)}; holes ${holes}; decals ${js(await run(page, "__scrim.ext.effects.stats().decals"))}`);
  await unpin(page);
}
