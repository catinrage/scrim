/**
 * Heist Security Pass (M14): sweeping security cameras (deterministic pan, LOS/smoke/darkness
 * compliance, suspicion -> alarm on linger, fuse-box power-down), breakable side-room glass
 * windows (smashing into passable floor + loud guard-drawing noise ring), and Heist HUD
 * camera-lock / spotted warning indicator.
 */
import { describe, expect, test } from "bun:test";
import { DEPOT, DEPOT_SPOTS } from "../src/maps/depot";
import { heistHud } from "../src/client/looks/mode-hud-heist";
import { cameraWarnHtml } from "../src/ui/stealth-hud";
import { spawnArea } from "../src/sim/areas/area";
import { BUTTON } from "../src/sim/command";
import { AREAS } from "../src/sim/content";
import { SMOKE_AREA } from "../src/sim/content/areas";
import { applyDamage } from "../src/sim/damage/damage";
import { CAMERA, cameraLockOf, camerasPowered, shatterWindow, WINDOW, WINDOW_DEF } from "../src/sim/heist/security";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_MODE, HEIST_PHASE, HEIST_SIDE } from "../src/sim/heist/types";
import { LAMP, lampsOn, setLamps } from "../src/sim/lamps/lamps";
import { SOLID, TILE_FLAG } from "../src/sim/map-types";
import { createMatch } from "../src/sim/recipe";
import { TICK_RATE } from "../src/sim/types";
import { cmd, of, runTicks } from "./sim-fixtures";

function startDepot(guardsAi = 0) {
  return createMatch({
    map: DEPOT,
    mode: HEIST_MODE,
    bots: [0, 9],
    seed: 0x14a157,
    options: { players: [{ name: "Thief", team: HEIST_SIDE.Thieves }], modeOptions: { guardsAi, policeTime: 90, shuffle: 0 } },
  });
}

describe("Heist Security Pass — Sweeping Security Cameras", () => {
  test("Depot mounts 4 security cameras that pan deterministically and stay identical across identical seeds", () => {
    const a = startDepot(0);
    const b = startDepot(0);
    const stA = heistOf(a.sim.state)!;
    const stB = heistOf(b.sim.state)!;
    expect(stA.cameras.length).toBe(4);
    const yaw0 = stA.cameras.map((c) => c.yaw);
    runTicks(a.sim, TICK_RATE * 2);
    runTicks(b.sim, TICK_RATE * 2);
    const yaw2A = stA.cameras.map((c) => c.yaw);
    const yaw2B = stB.cameras.map((c) => c.yaw);
    expect(yaw2A).toEqual(yaw2B);
    expect(yaw2A.some((y, i) => Math.abs(y - yaw0[i]!) > 0.05)).toBe(true);
  });

  test("camera detects a lit thief lingering in its beam: raises suspicion then triggers the alarm, and shows HUD warning", () => {
    const { sim } = startDepot(0);
    const st = heistOf(sim.state)!;
    const thief = sim.state.soldiers.find((s) => s.team === HEIST_SIDE.Thieves)!;
    // Forecourt camera is at (47.5, 18.2) facing south over the lit parking bays.
    const cam = st.cameras[0]!;
    cam.sweep = 0;
    cam.yaw = Math.PI / 2;
    cam.angle = Math.PI / 2;
    // Put thief directly in the camera's lit cone on the forecourt.
    thief.x = cam.x;
    thief.y = cam.y + 4.0;
    thief.flashlight = true;

    // Advance partway (~0.75 s) -> lock builds past warnAt -> suspicion raised, HUD shows camera warning, not yet full alarm.
    const log1 = runTicks(sim, Math.round(TICK_RATE * 0.75));
    const lockMid = cameraLockOf(st, thief.id);
    expect(lockMid).toBeGreaterThanOrEqual(CAMERA.warnAt);
    expect(lockMid).toBeLessThan(1);
    expect(st.suspicions.some((s) => s.why === "camera")).toBe(true);
    expect(st.phase).toBe(HEIST_PHASE.Stealth);

    const hud = heistHud(sim.state, thief.id);
    expect(hud?.cameraLock?.spotted).toBe(true);
    expect(hud?.alert?.title).toBe("Camera");
    expect(cameraWarnHtml(hud!.cameraLock!)).toContain("Camera spotted");
    expect(of(log1, "noise").some((n) => n.source === "security-camera")).toBe(true);

    // Continue lingering past lockTime -> triggers full alarm + police.
    runTicks(sim, Math.round(TICK_RATE * 0.9));
    expect(st.phase).toBe(HEIST_PHASE.Alarm);
    expect(st.alarms).toBeGreaterThanOrEqual(1);
    expect(st.policeAt).toBeGreaterThan(0);
  });

  test("camera never sees through solid walls or dense smoke clouds", () => {
    // Wall test: put thief on the OTHER side of the office wall behind camera 0 (inside Office B).
    const { sim } = startDepot(0);
    const st = heistOf(sim.state)!;
    const thief = sim.state.soldiers.find((s) => s.team === HEIST_SIDE.Thieves)!;
    const cam = st.cameras[0]!;
    cam.sweep = 0;
    cam.yaw = Math.PI / 2;
    cam.angle = Math.PI / 2;
    thief.x = cam.x;
    thief.y = cam.y - 2.0; // north of wall, inside office
    thief.flashlight = true;
    runTicks(sim, TICK_RATE * 2);
    expect(cam.lock).toBe(0);
    expect(st.phase).toBe(HEIST_PHASE.Stealth);

    // Smoke test: move thief into the beam, place dense smoke between camera and thief.
    thief.x = cam.x;
    thief.y = cam.y + 5.0;
    const cloud = spawnArea(
      sim,
      AREAS.get(SMOKE_AREA.id),
      { x: cam.x, y: cam.y + 2.5, owner: thief.id, team: thief.team, item: "world", source: -1 },
    );
    // Swell smoke immediately so it blocks sight.
    cloud.age = SMOKE_AREA.swell + 0.5;
    cloud.strength = 1;
    runTicks(sim, TICK_RATE * 2);
    expect(cam.lock).toBe(0);
    expect(st.phase).toBe(HEIST_PHASE.Stealth);
  });

  test("pulling the fuse box powers down all security cameras and stops detection", () => {
    const { sim } = startDepot(0);
    const st = heistOf(sim.state)!;
    const thief = sim.state.soldiers.find((s) => s.team === HEIST_SIDE.Thieves)!;
    const cam = st.cameras[0]!;
    cam.sweep = 0;
    cam.yaw = Math.PI / 2;
    cam.angle = Math.PI / 2;
    thief.x = cam.x;
    thief.y = cam.y + 4.0;
    thief.flashlight = true;

    // Cut all lamps via LAMP.Cut (same bit the Depot fuse box toggles).
    expect(camerasPowered(sim)).toBe(true);
    setLamps(sim, lampsOn(sim.map, ""), LAMP.Cut, true);
    expect(camerasPowered(sim)).toBe(false);

    runTicks(sim, TICK_RATE * 2);
    expect(st.cameras.every((c) => !c.powered)).toBe(true);
    expect(cam.lock).toBe(0);
    expect(st.phase).toBe(HEIST_PHASE.Stealth);
  });
});

describe("Heist Security Pass — Breakable Glass Windows", () => {
  test("Depot places 4 breakable side-room windows; smashing one opens the sill tile and emits a loud guard-drawing noise", () => {
    const { sim } = startDepot(1);
    const windows = sim.world.all(WINDOW);
    expect(windows.length).toBe(4);

    const w = windows[0]!;
    expect(w.broken).toBe(false);
    expect(sim.map.solidAt(w.tx, w.ty)).toBe(SOLID.Low);

    // Move thief next to the window and press E to smash it.
    const thief = sim.state.soldiers.find((s) => s.team === HEIST_SIDE.Thieves)!;
    thief.x = w.x;
    thief.y = w.y + 1.0;
    const log = runTicks(sim, 2, () => new Map([[thief.id, cmd({ buttons: BUTTON.Use })]]));

    expect(w.broken).toBe(true);
    expect(sim.map.solidAt(w.tx, w.ty)).toBe(SOLID.Floor);
    expect((sim.map.flagsAt(w.tx, w.ty) & TILE_FLAG.Rubble) !== 0).toBe(true);

    const noises = of(log, "noise").filter((n) => n.source === "window");
    expect(noises.length).toBe(1);
    expect(noises[0]!.reach).toBe(WINDOW_DEF.shatterNoise);
    expect(of(log, "heist").some((e) => e.what === "window" && e.note === "shatter")).toBe(true);

    // Second window can also be shattered via weapon/melee damage.
    const w2 = windows[1]!;
    applyDamage(sim, w2.id, {
      damage: 25,
      type: "blunt",
      attackerId: thief.id,
      byId: -1,
      source: "sap",
      x: w2.x,
      y: w2.y,
      z: 1.0,
      angle: 0,
      penetration: 0,
      fromAbove: false,
    });
    expect(w2.broken).toBe(true);
    expect(sim.map.solidAt(w2.tx, w2.ty)).toBe(SOLID.Floor);

    // Shattering an already broken window is a no-op.
    expect(shatterWindow(sim, w, thief.id)).toBe(false);
    expect(DEPOT_SPOTS.fuseBox.x).toBeGreaterThan(0);
  });
});
