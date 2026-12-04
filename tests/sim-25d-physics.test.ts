/**
 * Track 3A (fix-25d-physics): regression tests for unified 2.5D blockers, roofs
 * on sloped rays and blastTiles, finite-top solid low props, movement resolution
 * during stun/vehicle shove, and enclosed-passenger (`s.hidden`) damage rules.
 */
import { describe, expect, test } from "bun:test";
import { startArea } from "../src/sim/areas/area";
import { floodHas } from "../src/sim/areas/flood";
import { BUTTON } from "../src/sim/command";
import { AT_BLAST } from "../src/sim/content/deployables";
import { FLASHBANG_POP, HE_BLAST } from "../src/sim/content/projectiles";
import { RPG_BLAST } from "../src/sim/content/arsenal/launchers";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus, blindness, deafness, STUNNED, statusAmount } from "../src/sim/damage/status";
import { tileHp } from "../src/sim/damage/tiles";
import { GameMap } from "../src/sim/game-map";
import { traceLine } from "../src/sim/hitscan";
import { clearLine, lineOfSight, tilesClear } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { COVERED_ROOF_HEIGHT } from "../src/sim/map-types";
import { canSee, playerView, viewSeesPoint, viewSeesSoldier } from "../src/sim/perception";
import { blast } from "../src/sim/projectiles/blast";
import { blastReaches } from "../src/sim/projectiles/blast-reach";
import { popFlash } from "../src/sim/projectiles/flash";
import { trySpawnProjectile } from "../src/sim/projectiles/projectile";
import { roofBetween } from "../src/sim/roofs";
import { Sim } from "../src/sim/sim";
import { takeSeat } from "../src/sim/seats/seats";
import { bodyTop, eyeHeight } from "../src/sim/stance";
import { AIM_HEIGHT, EYE_HEIGHT } from "../src/sim/types";
import { lineBlockers } from "../src/sim/world/blockers";
import { buildSim, builder, putUp } from "./build-fixtures";
import { ARCADE, droneSim, fly, flyFor, launchKit, pilotAt } from "./drone-fixtures";
import { bolt, openPortals, PORTAL_YARD } from "./portal-fixtures";
import { addAt, arm, cmd, of, runTicks } from "./sim-fixtures";
import { drive, holdFor, pressUse, vehicleSim, wrecks } from "./vehicle-fixtures";

const ROOF = COVERED_ROOF_HEIGHT;

/** Open 24×16 yard with a covered arcade strip (x 8–15, y 5–9) and a barrel/well/rack/sign row. */
const PROP_ROOF_DATA = parseMap({
  id: "test-25d-physics",
  name: "2.5D Physics Yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHH",
    "HA.....................H",
    "H......................H",
    "H......................H",
    "H......................H",
    "H.......--------.......H",
    "H.......--------.......H",
    "H.......--------.......H",
    "H.......--------.......H",
    "H.......--------.......H",
    "H......................H",
    "H......................H",
    "H......................H",
    "H......................H",
    "H.....................BH",
    "HHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  props: [
    { prop: "barrel", x: 10.5, y: 12.5 },
    { prop: "well", x: 14.5, y: 12.5 },
    { prop: "rack", x: 18.5, y: 12.5 },
    { prop: "sign", x: 6.5, y: 12.5 },
    { prop: "palm", x: 4.5, y: 3.5 },
  ],
});

const openSim = (rules: Record<string, unknown> = {}): Sim =>
  new Sim(PROP_ROOF_DATA, { seed: 7, rules: { botsAi: false, godMode: false, friendlyFire: true, fogOfWar: true, ...rules } });

describe("Issue 1: unified 2.5D OBB blockers", () => {
  test("vehicles, wrecks, and solid object buildings block sight under the 2.5D rule; open buildings and own seat do not", () => {
    const sim = openSim();
    // Intact Humvee (1.85 m tall) at (12, 3), facing east (hl=2.45, hw=1.15).
    const humvee = sim.spawnVehicle("humvee", 12, 3, 0)!;
    const north = addAt(sim, 12, 1.3, { team: 0 });
    const south = addAt(sim, 12, 4.7, { team: 1 });
    expect(canSee(sim, north, south)).toBe(false);
    expect(canSee(sim, south, north)).toBe(false);
    expect(viewSeesSoldier(sim, playerView(sim, north.id), south)).toBe(false);
    // The Humvee's own center is still seen by the player's fog-of-war view (no self-occlusion).
    expect(viewSeesPoint(sim, playerView(sim, north.id), humvee.x, humvee.y, 0.9)).toBe(true);

    // Driver seated inside the Humvee ignores its own hull when looking out.
    const driver = addAt(sim, 12, 1.3, { team: 0 });
    expect(takeSeat(sim, driver, humvee, 0)).toBe(true);
    expect(canSee(sim, driver, south)).toBe(true);
    expect(viewSeesSoldier(sim, playerView(sim, driver.id), south)).toBe(true);

    // Pickup: tall cab (1.8 m) blocks standing LOS; low bonnet (1.0 m) clears standing LOS but blocks crouched LOS (0.75 m).
    const sim2 = openSim();
    sim2.spawnVehicle("pickup", 12, 3, 0);
    const cabN = addAt(sim2, 12, 1.3, { team: 0 });
    const cabS = addAt(sim2, 12, 4.7, { team: 1 });
    expect(canSee(sim2, cabN, cabS)).toBe(false);
    // Front bonnet is at x = 12 + (2.65 - 0.75) = 13.9.
    const bonN = addAt(sim2, 14.0, 1.3, { team: 0 });
    const bonS = addAt(sim2, 14.0, 4.7, { team: 1 });
    expect(canSee(sim2, bonN, bonS)).toBe(true);
    bonN.crouch = 1;
    bonS.crouch = 1;
    expect(canSee(sim2, bonN, bonS)).toBe(false);

    // Wreck (Humvee wreck = 1.5725 m): standing eyes (1.6 m) see over it; crouched eyes (0.75 m) and chest lines (1.2 m) are blocked.
    const sim3 = openSim();
    const doomed = sim3.spawnVehicle("humvee", 12, 3, 0)!;
    blast(sim3, { id: -1, owner: -1, team: -1, item: "at-mine", x: doomed.x, y: doomed.y, z: 0 }, AT_BLAST);
    expect(wrecks(sim3)).toHaveLength(1);
    const wN = addAt(sim3, 12, 1.3, { team: 0 });
    const wS = addAt(sim3, 12, 4.7, { team: 1 });
    expect(canSee(sim3, wN, wS)).toBe(true);
    expect(clearLine(sim3.map, wN.x, wN.y, AIM_HEIGHT, wS.x, wS.y, AIM_HEIGHT, undefined, lineBlockers(sim3.world))).toBe(false);
    wN.crouch = 1;
    wS.crouch = 1;
    expect(canSee(sim3, wN, wS)).toBe(false);
    expect(viewSeesPoint(sim3, playerView(sim3, wN.id), doomed.x, doomed.y, 0.6)).toBe(true);

    // Solid object buildings: Watchtower (2.1 m) blocks standing LOS; Supply Depot (1.3 m) blocks crouched LOS; open Med Tent blocks neither.
    const bsim = buildSim({ rules: { fogOfWar: true } });
    const own = builder(bsim, 3.5, 20.5);
    putUp(bsim, "watchtower", own, 12, 12);
    const tW = addAt(bsim, 10, 12, { team: 0 });
    const tE = addAt(bsim, 14, 12, { team: 1 });
    expect(canSee(bsim, tW, tE)).toBe(false);

    putUp(bsim, "supply-depot", own, 20, 12);
    const sN = addAt(bsim, 20, 10.5, { team: 0 });
    const sS = addAt(bsim, 20, 13.5, { team: 1 });
    expect(canSee(bsim, sN, sS)).toBe(true);
    sN.crouch = 1;
    sS.crouch = 1;
    expect(canSee(bsim, sN, sS)).toBe(false);

    putUp(bsim, "med-tent", own, 28, 12);
    const mN = addAt(bsim, 28, 9.5, { team: 0 });
    const mS = addAt(bsim, 28, 14.5, { team: 1 });
    mN.crouch = 1;
    mS.crouch = 1;
    expect(canSee(bsim, mN, mS)).toBe(true);
  });

  test("HE blasts are blocked by vehicles, wrecks, and solid buildings, while still damaging the targeted hull itself", () => {
    const sim = openSim();
    const humvee = sim.spawnVehicle("humvee", 12, 3, 0)!;
    const shielded = addAt(sim, 12, 1.3, { team: 1 });
    const exposed = addAt(sim, 12, 5.2, { team: 1 });
    const hp0 = humvee.hp;
    blast(sim, { id: 901, owner: -1, team: -1, item: "he", x: 12, y: 4.5, z: 0 }, HE_BLAST);
    expect(shielded.hp).toBe(100);
    expect(exposed.hp).toBeLessThan(100);
    expect(humvee.hp).toBeLessThan(hp0);
    expect(blastReaches(sim.map, 12, 4.5, 0.2, 12, 1.3, 1.0, undefined, lineBlockers(sim.world))).toBe(false);

    // Wreck blocks HE blast too.
    const sim2 = openSim();
    const target = sim2.spawnVehicle("humvee", 12, 3, 0)!;
    blast(sim2, { id: -1, owner: -1, team: -1, item: "at-mine", x: target.x, y: target.y, z: 0 }, AT_BLAST);
    const behindWreck = addAt(sim2, 12, 1.3, { team: 1 });
    blast(sim2, { id: 902, owner: -1, team: -1, item: "he", x: 12, y: 4.5, z: 0 }, HE_BLAST);
    expect(behindWreck.hp).toBe(100);

    // Solid object building (Watchtower) blocks HE blast; open Med Tent does not.
    const bsim = buildSim();
    const own = builder(bsim, 3.5, 20.5);
    const tower = putUp(bsim, "watchtower", own, 12, 12);
    const behindTower = addAt(bsim, 12, 10.3, { team: 1 });
    const towerHp0 = tower.hp;
    blast(bsim, { id: 903, owner: -1, team: -1, item: "he", x: 12, y: 13.4, z: 0 }, HE_BLAST);
    expect(behindTower.hp).toBe(100);
    expect(tower.hp).toBeLessThan(towerHp0);

    putUp(bsim, "med-tent", own, 26, 12);
    const inTent = addAt(bsim, 26, 10.2, { team: 1 });
    blast(bsim, { id: 904, owner: -1, team: -1, item: "he", x: 26, y: 13.8, z: 0 }, HE_BLAST);
    expect(inTent.hp).toBeLessThan(100);
  });

  test("flashbang skips hidden passengers inside enclosed hulls, is blocked by solid hulls, and is blocked by roofs", () => {
    const sim = openSim();
    const humvee = sim.spawnVehicle("humvee", 12, 3, 0)!;
    const inside = addAt(sim, 12, 1.3, { team: 0 });
    expect(takeSeat(sim, inside, humvee, 0)).toBe(true);
    expect(inside.hidden).toBe(true);
    const behind = addAt(sim, 12, 1.3, { team: 1, aim: Math.PI / 2 });
    const open = addAt(sim, 15, 4.7, { team: 1, aim: Math.PI });
    popFlash(sim, { id: 905, owner: -1, team: -1, item: "flash", x: 12, y: 4.7, z: 0 }, FLASHBANG_POP);
    // Enclosed passenger is neither blinded nor deafened nor dazed.
    expect(blindness(inside)).toBe(0);
    expect(deafness(inside)).toBe(0);
    expect(statusAmount(inside, "dazed")).toBe(0);
    // Soldier behind the Humvee is shielded from the flash's light.
    expect(blindness(behind)).toBe(0);
    // Soldier in the open is blinded.
    expect(blindness(open)).toBeGreaterThan(0.3);

    // Flash popping on top of the covered arcade roof does NOT blind soldiers underneath it.
    const sim2 = openSim();
    const underDirect = addAt(sim2, 11.5, 7.5, { team: 1, aim: 0 });
    const underOffset = addAt(sim2, 13.5, 7.5, { team: 1, aim: Math.PI });
    popFlash(sim2, { id: 906, owner: -1, team: -1, item: "flash", x: 11.5, y: 7.5, z: ROOF }, FLASHBANG_POP);
    expect(blindness(underDirect)).toBe(0);
    expect(blindness(underOffset)).toBe(0);
  });

  test("hitsBodies:false projectiles (portal bolt, wisp orb) collide with solid OBB hulls while still passing through soldiers", () => {
    // Portal bolt fired north toward W1 wall (y=5) with a Humvee parked in between: must fizzle on the Humvee, not open on the wall!
    const sim = new Sim(PORTAL_YARD, { seed: 5 });
    sim.spawnVehicle("humvee", 8.3, 8.5, 0);
    bolt(sim, 1, 0, 8.3, 12, -Math.PI / 2);
    const log = runTicks(sim, 128);
    expect(openPortals(sim)).toHaveLength(0);
    const fizzle = of(log, "portalFizzle");
    expect(fizzle).toHaveLength(1);
    expect(fizzle[0]!.y).toBeGreaterThan(9.2);

    // Portal bolt still passes straight through a standing soldier to open on the wall behind them.
    const sim2 = new Sim(PORTAL_YARD, { seed: 5 });
    const shooter = addAt(sim2, 8.3, 12, { team: 0, aim: -Math.PI / 2 });
    arm(sim2, shooter, "portal-gun");
    addAt(sim2, 8.3, 8.5, { team: 1 });
    bolt(sim2, shooter.id, 0, 8.3, 12, -Math.PI / 2);
    runTicks(sim2, 128);
    expect(openPortals(sim2)).toHaveLength(1);
    expect(openPortals(sim2)[0]!.y).toBe(5);

    // Wisp orb (hitsBodies: false, skips off obstacles) bounces off a Humvee instead of flying through it.
    const sim3 = openSim();
    const hv = sim3.spawnVehicle("humvee", 12, 3, 0)!;
    const orb = trySpawnProjectile(sim3, {
      def: "wisp-orb",
      owner: -1,
      team: 0,
      item: "wisp",
      x: 12,
      y: 4.9,
      z: 1.0,
      vx: 0,
      vy: -8,
      vz: 0,
    })!;
    runTicks(sim3, 12);
    // Bounced back south instead of passing north through the Humvee (y < 3).
    expect(orb.y).toBeGreaterThan(hv.y + 1.0);
    expect(orb.vy).toBeGreaterThan(0);
  });

  test("melee swings cannot cleave through solid vehicles or object buildings, while still hitting the hull itself", () => {
    // Solid building (supply depot: hw=0.5 -> y in [11.5, 12.5], height=1.3 m > machete height 1.15 m).
    const bsim = buildSim();
    const own = builder(bsim, 3.5, 20.5);
    const depot = putUp(bsim, "supply-depot", own, 12, 12);
    const slasher = addAt(bsim, 12, 12.8, { team: 1, primary: null });
    arm(bsim, slasher, "machete");
    const victim = addAt(bsim, 12, 11.2, { team: 0 });
    const depotHp0 = depot.hp;
    runTicks(bsim, 4, (i) => new Map([[slasher.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 1.6, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(victim.hp).toBe(100);
    expect(depot.hp).toBeLessThan(depotHp0);

    // Humvee corner: attacker and victim 1.55 m apart across the vehicle's corner; blade hits Humvee, not victim!
    const sim = openSim();
    const humvee = sim.spawnVehicle("humvee", 12, 3, 0)!; // x in [9.55, 14.45], y in [1.85, 4.15]
    const attacker = addAt(sim, 14.2, 4.45, { team: 0, primary: null });
    arm(sim, attacker, "machete");
    const behind = addAt(sim, 14.8, 3.3, { team: 1 }); // straight line crosses the corner (14.45, 4.15)
    const hp0 = humvee.hp;
    const aim = Math.atan2(behind.y - attacker.y, behind.x - attacker.x);
    runTicks(sim, 4, (i) => new Map([[attacker.id, cmd({ aimAngle: aim, aimDist: 1.3, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(behind.hp).toBe(100);
    expect(humvee.hp).toBeLessThan(hp0);
  });

  test("areas flood respects solid object buildings and tall hulls (smoke stops at tall hulls, fire stops at all solid boxes, open tent passes both)", () => {
    const sim = openSim();
    // Humvee parked across x=9.5..14.5, y=1.85..4.15 (blocks tiles x=10..14, y=2..3).
    sim.spawnVehicle("humvee", 12, 3, 0);
    const smoke = startArea(sim, "smoke", { owner: -1, team: -1, item: "smoke", source: -1, x: 12.5, y: 5.5 });
    expect(floodHas(smoke.flood, 12, 5)).toBe(true);
    // Tile inside the tall Humvee hull is NOT flooded by smoke.
    expect(floodHas(smoke.flood, 12, 3)).toBe(false);

    // Fire pool stops at low solid building (supply depot, 1.3 m), whereas smoke flows over it; open med-tent lets fire in.
    const bsim = buildSim();
    const own = builder(bsim, 3.5, 20.5);
    putUp(bsim, "supply-depot", own, 12.5, 12.5);
    const fire = startArea(bsim, "fire", { owner: -1, team: -1, item: "molotov", source: -1, x: 12.5, y: 14.5 });
    expect(floodHas(fire.flood, 12, 14)).toBe(true);
    expect(floodHas(fire.flood, 12, 12)).toBe(false);
    const cloud = startArea(bsim, "smoke", { owner: -1, team: -1, item: "smoke", source: -1, x: 12.5, y: 14.5 });
    expect(floodHas(cloud.flood, 12, 12)).toBe(true);

    putUp(bsim, "med-tent", own, 24.5, 12.5);
    const tentFire = startArea(bsim, "fire", { owner: -1, team: -1, item: "molotov", source: -1, x: 24.5, y: 14.5 });
    expect(floodHas(tentFire.flood, 24, 12)).toBe(true);
  });
});

describe("Issue 2: roofs on sloped lines, shots, LOS, and blastTiles", () => {
  test("roofBetween handles exact COVERED_ROOF_HEIGHT boundary symmetrically", () => {
    const map = new GameMap(PROP_ROOF_DATA);
    expect(roofBetween(map, 11.5, 7.5, ROOF, 11.5, 7.5, 1.0)).toBe(true);
    expect(roofBetween(map, 11.5, 7.5, 1.0, 11.5, 7.5, ROOF)).toBe(true);
    expect(roofBetween(map, 11.5, 7.5, ROOF, 12.5, 7.5, ROOF)).toBe(false);
    // Vertical clearLine across roof is blocked both ways.
    expect(clearLine(map, 11.5, 7.5, ROOF, 11.5, 7.5, 1.0)).toBe(false);
    expect(clearLine(map, 11.5, 7.5, 1.0, 11.5, 7.5, ROOF)).toBe(false);
  });

  test("sloped traceLine / clearLine / lineOfSight stop at covered roofs and clear open sky outside the eaves", () => {
    const map = new GameMap(PROP_ROOF_DATA);
    // Under arcade (11.5, 7.5, 1.2) aiming up to (13.5, 7.5, 4.0): crosses z=2.5 over covered tile (12, 7).
    const up = traceLine(map, 11.5, 7.5, 1.2, 1, 0, (4.0 - 1.2) / 2, 2);
    expect(up).not.toBeNull();
    expect(up!.z).toBeCloseTo(ROOF, 9);
    expect(up!.nz).toBe(-1);
    expect(lineOfSight(map, [], 11.5, 7.5, 13.5, 7.5, 1.6, 4.0)).toBe(false);

    // Coming down from above (11.5, 7.5, 4.0) into covered floor (13.5, 7.5, 1.2): hits roof top (nz = 1).
    const down = traceLine(map, 11.5, 7.5, 4.0, 1, 0, (1.2 - 4.0) / 2, 2);
    expect(down).not.toBeNull();
    expect(down!.z).toBeCloseTo(ROOF, 9);
    expect(down!.nz).toBe(1);

    // Same slope over open ground (y = 2.5, outside the arcade): clear.
    expect(traceLine(map, 11.5, 2.5, 1.2, 1, 0, (4.0 - 1.2) / 2, 2)).toBeNull();
    expect(lineOfSight(map, [], 11.5, 2.5, 13.5, 2.5, 1.6, 4.0)).toBe(true);
  });

  test("a shooter under an arcade roof cannot hit a hovering drone through the roof", () => {
    const sim = droneSim({ rules: { godMode: false, botsAi: false } });
    const midX = (ARCADE.x0 + ARCADE.x1) / 2;
    const midY = (ARCADE.y0 + ARCADE.y1) / 2;
    const pilot = pilotAt(sim, ARCADE.x0 - 4, midY, 0);
    const drone = launchKit(sim, pilot);
    flyFor(sim, pilot, fly(pilot, 0, 0), 4);
    drone.x = midX;
    drone.y = midY;
    drone.vx = 0;
    drone.vy = 0;
    flyFor(sim, pilot, fly(pilot, 0, 0), 0.1);

    const shooter = addAt(sim, midX + 1.5, midY, { team: 1, primary: "carbine" });
    const hp0 = drone.hp;
    const log = runTicks(sim, 1, () =>
      new Map([
        [pilot.id, fly(pilot, 0, 0)],
        [shooter.id, cmd({ aimAngle: Math.PI, aimDist: 1.5, aimZ: drone.z, buttons: BUTTON.Fire })],
      ]),
    );
    expect(drone.hp).toBe(hp0);
    expect(of(log, "hit")).toEqual([]);
    const imp = of(log, "impact")[0];
    expect(imp).toBeDefined();
    expect(imp!.z).toBeCloseTo(ROOF, 6);
    expect(imp!.nz).toBe(-1);
  });

  test("blastTiles: an explosion on top of a covered roof does not damage breakable walls underneath it", () => {
    const sim = openSim();
    const own = addAt(sim, 4.5, 7.5, { team: 0 });
    // Put breakable blast-walls (2.2 m) and sandbags (0.95 m) underneath the covered arcade strip.
    putUp(sim, "blast-wall", own, 10.5, 7.5);
    putUp(sim, "blast-wall", own, 12.5, 7.5);
    putUp(sim, "sandbags", own, 11.5, 8.5);
    const hpDirect = tileHp(sim, 10, 7);
    const hpAdj = tileHp(sim, 12, 7);
    const hpBags = tileHp(sim, 11, 8);
    expect(hpDirect).toBeGreaterThan(0);
    expect(hpAdj).toBeGreaterThan(0);
    expect(hpBags).toBeGreaterThan(0);

    // RPG blast on top of the roof directly above (10, 7) (tests both d <= FACE_GAP and d > FACE_GAP!).
    blast(sim, { id: 910, owner: -1, team: -1, item: "rpg7", x: 10.5, y: 7.5, z: ROOF }, RPG_BLAST);
    expect(tileHp(sim, 10, 7)).toBe(hpDirect);
    expect(tileHp(sim, 12, 7)).toBe(hpAdj);
    expect(tileHp(sim, 11, 8)).toBe(hpBags);

    // Sanity check: the same RPG blast UNDER the roof DOES damage the walls and sandbags.
    blast(sim, { id: 911, owner: -1, team: -1, item: "rpg7", x: 11.5, y: 7.5, z: 0.5 }, RPG_BLAST);
    expect(tileHp(sim, 10, 7)).toBeLessThan(hpDirect);
    expect(tileHp(sim, 12, 7)).toBeLessThan(hpAdj);
    expect(tileHp(sim, 11, 8)).toBeLessThan(hpBags);
  });
});

describe("Issue 3: solid low props (map.posts) respect finite top height in 2.5D lines", () => {
  test("barrels, wells, racks, and signs let standing lines clear while blocking crouched shots, low LOS, sloped cover lines, and floor blasts", () => {
    const sim = openSim();
    const map = sim.map;
    // map.stems stays strictly tall stems (only the palm here).
    expect(map.stems).toHaveLength(1);

    const lowProps: readonly [string, number, number][] = [
      ["barrel", 10.5, 0.92],
      ["well", 14.5, 0.85],
      ["rack", 18.5, 0.84],
      ["sign", 6.5, 1.13],
    ];
    for (const [name, px, top] of lowProps) {
      // Standing eye (1.6 m) and standing shot (1.2 m) pass over every low prop.
      expect({ name, standEye: clearLine(map, px, 11.0, EYE_HEIGHT, px, 14.0, EYE_HEIGHT) }).toEqual({ name, standEye: true });
      expect({ name, standShot: clearLine(map, px, 11.0, AIM_HEIGHT, px, 14.0, AIM_HEIGHT) }).toEqual({ name, standShot: true });
      // Crouched eye (0.75 m) and crouched shot (0.65 m) are blocked below `top`.
      expect({ name, crouchEye: clearLine(map, px, 11.0, 0.75, px, 14.0, 0.75) }).toEqual({ name, crouchEye: false });
      expect({ name, crouchShot: clearLine(map, px, 11.0, 0.65, px, 14.0, 0.65) }).toEqual({ name, crouchShot: false });
      // Just above top passes; just below top stops.
      expect({ name, above: clearLine(map, px, 11.0, top + 0.02, px, 14.0, top + 0.02) }).toEqual({ name, above: true });
      expect({ name, below: clearLine(map, px, 11.0, top - 0.02, px, 14.0, top - 0.02) }).toEqual({ name, below: false });
      // Straight floor-to-low line is blocked by every low prop; wide props (barrel/well/rack) also block wrapped blasts.
      expect({ name, lowLine: clearLine(map, px, 11.6, 0.2, px, 13.4, 0.4) }).toEqual({ name, lowLine: false });
      if (name !== "sign") expect({ name, lowBlast: blastReaches(map, px, 11.6, 0.2, px, 13.4, 0.4) }).toEqual({ name, lowBlast: false });
      // tilesClear (TILES_ONLY) still ignores posts.
      expect({ name, tilesOnly: tilesClear(map, px, 11.0, px, 14.0) }).toEqual({ name, tilesOnly: true });
    }

    // Live crouched duel across the metal barrel at (10.5, 12.5): crouched rifle shot stops on the barrel!
    const a = addAt(sim, 10.5, 11.2, { team: 0, primary: "carbine" });
    const b = addAt(sim, 10.5, 13.8, { team: 1 });
    a.crouch = 1;
    b.crouch = 1;
    const log = runTicks(sim, 2, (i) =>
      new Map([
        [a.id, cmd({ aimAngle: Math.PI / 2, aimDist: 2.6, buttons: BUTTON.Crouch | (i === 0 ? BUTTON.Fire : 0) })],
        [b.id, cmd({ buttons: BUTTON.Crouch })],
      ]),
    );
    expect(b.hp).toBe(100);
    expect(of(log, "impact").some((im) => im.surface === "metal" && im.z < 0.92)).toBe(true);
  });
});

describe("Issue 4: movement resolution (stepHeld, vehicle shove) and s.hidden damage", () => {
  test("stepHeld: a stunned soldier sliding on ice stops against a Humvee, solid building, and enemy Team Gate", () => {
    const sim = buildSim({ rules: { buildCaps: false } });
    const own = builder(sim, 3.5, 20.5);
    // Lay slick frost pools along the three slide lanes so stunned soldiers slide right into each blocker.
    for (const y of [6, 12, 18.5]) {
      const ice = startArea(sim, "frost", { owner: -1, team: -1, item: "cryo", source: -1, x: 13.5, y }, { radius: 4, duration: 20 });
      ice.age = 1;
    }
    // 1) Humvee parked at (15, 6), facing north/south (hw=1.15 -> west edge at x=13.85).
    sim.spawnVehicle("humvee", 15, 6, Math.PI / 2);
    const s1 = addAt(sim, 12.8, 6, { team: 1 });
    s1.vx = 12;
    applyStatus(sim, s1, STUNNED, 1, { source: "taser", by: own.id, hold: 2 });

    // 2) Solid building (Watchtower, hl=0.9 -> west edge at x=14.1) at (15, 12).
    putUp(sim, "watchtower", own, 15, 12);
    const s2 = addAt(sim, 13.0, 12, { team: 1 });
    s2.vx = 12;
    applyStatus(sim, s2, STUNNED, 1, { source: "taser", by: own.id, hold: 2 });

    // 3) Open enemy Team Gate at (15, 18): friendly holds it open, enemy stunned soldier slides into it.
    putUp(sim, "team-gate", own, 15.5, 18.5);
    addAt(sim, 15.5, 19.6, { team: 0 });
    runTicks(sim, 30);
    const s3 = addAt(sim, 13.8, 18.5, { team: 1 });
    s3.vx = 12;
    applyStatus(sim, s3, STUNNED, 1, { source: "taser", by: own.id, hold: 2 });

    runTicks(sim, 40);
    expect(s1.x).toBeLessThan(15 - 1.15 - s1.radius + 0.05);
    expect(s2.x).toBeLessThan(15 - 0.9 - s2.radius + 0.05);
    expect(s3.x).toBeLessThan(15 - s3.radius + 0.05);
  });

  test("vehicles/collide: a vehicle shoving a soldier resolves against barrels, solid buildings, and other vehicles", () => {
    // 1) Soldier shoved toward a metal barrel (map.obstacles at 10.5, 12.5, r=0.38): never pushed inside the barrel!
    const sim1 = openSim();
    sim1.spawnVehicle("pickup", 5.5, 12.5, 0);
    const d1 = addAt(sim1, 5.5, 10.7, { team: 0 });
    pressUse(sim1, d1);
    const target1 = addAt(sim1, 9.7, 12.5, { team: 0 });
    holdFor(sim1, d1.id, drive(0.35), 2.2);
    const barrel = sim1.map.obstacles.find((o) => Math.abs(o.x - 10.5) < 0.01 && Math.abs(o.y - 12.5) < 0.01)!;
    expect(Math.hypot(target1.x - barrel.x, target1.y - barrel.y)).toBeGreaterThanOrEqual(barrel.r + target1.radius - 0.02);

    // 2) Soldier shoved toward a solid Watchtower at (18, 12) (west edge x = 17.1): never pushed inside the tower!
    const sim2 = buildSim({ rules: { friendlyFire: false } });
    const own = builder(sim2, 3.5, 20.5);
    putUp(sim2, "watchtower", own, 18, 12);
    sim2.spawnVehicle("humvee", 11, 12, 0);
    const d2 = addAt(sim2, 11, 10.1, { team: 0 });
    pressUse(sim2, d2);
    const target2 = addAt(sim2, 16.5, 12, { team: 0 });
    holdFor(sim2, d2.id, drive(0.4), 2.2);
    expect(target2.x).toBeLessThanOrEqual(18 - 0.9 - target2.radius + 0.05);

    // 3) Soldier shoved between two Humvees: never pushed inside the second Humvee!
    const sim3 = vehicleSim({ parked: false, rules: { friendlyFire: false } });
    sim3.spawnVehicle("humvee", 20, 30.5, 0);
    const parked = sim3.spawnVehicle("humvee", 27, 30.5, Math.PI / 2)!;
    const d3 = addAt(sim3, 20, 28.6, { team: 0 });
    pressUse(sim3, d3);
    const target3 = addAt(sim3, 25.3, 30.5, { team: 0 });
    holdFor(sim3, d3.id, drive(0.4), 2.2);
    expect(target3.x).toBeLessThanOrEqual(parked.x - 1.15 - target3.radius + 0.05);
  });

  test("damage: hidden passengers inside enclosed hulls ignore stray direct hits while still taking hull blasts, wrecks, and status pulses", () => {
    const sim = vehicleSim({ rules: { friendlyFire: true } });
    const humvee = sim.spawnVehicle("humvee", 20, 20, 0)!;
    const rider = addAt(sim, 20, 18, { team: 0 });
    expect(takeSeat(sim, rider, humvee, 0)).toBe(true);
    expect(rider.hidden).toBe(true);

    // Stray direct bullet/blade/blast/world blows on the hidden passenger are ignored.
    const strayBullet = applyDamage(sim, rider.id, { attackerId: -1, source: "carbine", damage: 30, angle: 0, x: rider.x, y: rider.y, z: 1, type: "bullet", penetration: 0.3, byId: -1, fromAbove: false });
    const strayBlast = applyDamage(sim, rider.id, { attackerId: -1, source: "he", damage: 50, angle: 0, x: rider.x, y: rider.y, z: 1, type: "explosive", penetration: 0.5, byId: 9999, fromAbove: false });
    expect(strayBullet).toBe(0);
    expect(strayBlast).toBe(0);
    expect(rider.hp).toBe(100);

    // Ongoing bleeding status pulse (pulse: true) STILL ticks inside the vehicle.
    applyStatus(sim, rider, "bleeding", 1, { source: "knife", by: -1, hold: 3 });
    runTicks(sim, 64 * 2);
    expect(rider.hp).toBeLessThan(100);
    const hpAfterBleed = rider.hp;

    // Hull-propagated blast share on the Humvee STILL hurts the passenger inside.
    blast(sim, { id: 920, owner: -1, team: -1, item: "rpg7", x: humvee.x, y: humvee.y + 1.4, z: 0.6 }, RPG_BLAST);
    expect(rider.hp).toBeLessThan(hpAfterBleed);

    // Wreck explosion STILL kills the passenger inside.
    blast(sim, { id: 921, owner: -1, team: -1, item: "at-mine", x: humvee.x, y: humvee.y, z: 0 }, AT_BLAST);
    expect(rider.alive).toBe(false);
    void bodyTop;
    void eyeHeight;
  });
});
