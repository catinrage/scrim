/**
 * Dust Strike as Strike's map (src/maps/dust-strike; the vocabulary is
 * sim/map-regions.ts, what Strike asks of a map sim/strike/map.ts): the sites
 * a screen wide, their squares painted and open; each side's buy zone under
 * its spawns; every floor tile in a named place, every place reached from
 * every spawn. And its timings, measured by the path the bots plan
 * (`botGrid` + A*) at a rifle's run: the defenders on either site in 6–8 s,
 * 9–11 s between the sites, the attackers at a site's nearest way in a
 * second or two (three at most) after the defenders are on it.
 */
import { describe, expect, test } from "bun:test";
import { mapSuits, STRIKE_MODES } from "../src/maps";
import { AREAS, BUY_ZONES, CALLOUTS, DUST_STRIKE, ENTRANCES, SIDE, SITES, STRIKE_SPOTS, type AreaName, type SiteName } from "../src/maps/dust-strike";
import { inRegion, placeAt, regionsOf, siteNamed } from "../src/sim/map-regions";
import { TILE_FLAG } from "../src/sim/map-types";
import { buyZoneAt, sideSpawns, siteAt, sitesOf, STRIKE_SIDE, strikeMapProblems } from "../src/sim/strike/map";
import { attackers, data, defenders, grid, map, run, sideTo, siteCentre, tile, tilesOf, TOLERANCE, walk, within, type Box, type Point } from "./dust-strike-kit";

describe("Dust Strike's sites and places", () => {
  test("each site's square lies inside its site, a screen wide, open floor nearly all of it, painted with its line and its letter", () => {
    const home: Record<SiteName, Box> = { A: AREAS.aSite, B: AREAS.bCourt };
    for (const name of Object.keys(SITES) as SiteName[]) {
      const zone = SITES[name];
      const site = home[name];
      // The whole site fits the default view (27 × 15 tiles); the square is ten tiles or more each way.
      expect({ name, w: site.x1 - site.x0, h: site.y1 - site.y0 }).toEqual({ name, w: 15, h: 15 });
      expect({ name, inside: zone.x0 >= site.x0 && zone.y0 >= site.y0 && zone.x1 <= site.x1 && zone.y1 <= site.y1 }).toEqual({ name, inside: true });
      expect(Math.min(zone.x1 - zone.x0, zone.y1 - zone.y0)).toBeGreaterThanOrEqual(10);
      const tiles = tilesOf(zone);
      const open = tiles.filter((t) => grid.isWalkable(t.x, t.y));
      expect({ name, open: open.length >= tiles.length * 0.75 }).toEqual({ name, open: true });
      for (const t of tiles.filter((u) => map.isWalkable(u.x, u.y))) expect({ name, at: `${t.x},${t.y}`, line: (map.flagsAt(t.x, t.y) & TILE_FLAG.Bay) !== 0 }).toEqual({ name, at: `${t.x},${t.y}`, line: true });
      const letter = tiles.filter((t) => (map.flagsAt(t.x, t.y) & TILE_FLAG.Paint) !== 0).length;
      expect({ name, letter }).toEqual({ name, letter: name === "A" ? 14 : 16 });
      // A way in for each side, and more than one for the attackers' foe to watch.
      expect(Object.keys(ENTRANCES[name]).length).toBeGreaterThanOrEqual(3);
      for (const [way, p] of Object.entries(ENTRANCES[name])) expect({ name, way, inside: within(p, site) && grid.isWalkable(tile(p).tx, tile(p).ty) }).toEqual({ name, way, inside: true });
    }
    // The sites do not touch, nor a buy zone.
    expect(SITES.A.x0).toBeGreaterThan(SITES.B.x1 + 20);
    for (const z of Object.values(BUY_ZONES)) for (const s of Object.values(SITES)) expect(z.x0 < s.x1 && s.x0 < z.x1 && z.y0 < s.y1 && s.y0 < z.y1).toBe(false);
  });

  test("every named place is open floor, and reached from every spawn of both sides", () => {
    const places: [string, Point][] = [
      ...Object.entries(STRIKE_SPOTS),
      ...(Object.keys(SITES) as SiteName[]).map((s): [string, Point] => [`site ${s}`, siteCentre(s)]),
      ...(Object.keys(ENTRANCES) as SiteName[]).flatMap((s) => Object.entries(ENTRANCES[s]).map(([way, p]): [string, Point] => [`${s} ${way}`, p])),
    ];
    for (const [name, p] of places) {
      expect({ name, open: grid.isWalkable(tile(p).tx, tile(p).ty) }).toEqual({ name, open: true });
      for (const s of [...attackers, ...defenders]) expect({ name, from: `${s.x},${s.y}`, reached: Number.isFinite(walk(s, p)) }).toEqual({ name, from: `${s.x},${s.y}`, reached: true });
    }
    // Every ground of the plan holds a waypoint or a spawn: the bots go everywhere.
    for (const name of Object.keys(AREAS) as AreaName[]) {
      const visited = [...data.waypoints, ...data.spawns].some((w) => within(w, AREAS[name]));
      expect({ name, visited }).toEqual({ name, visited: true });
    }
    for (const w of data.waypoints) expect({ at: `${w.x},${w.y}`, open: grid.isWalkable(tile(w).tx, tile(w).ty) }).toEqual({ at: `${w.x},${w.y}`, open: true });
  });
});

describe("what Dust Strike marks out for Strike", () => {
  /** A region's ground as the rectangle it was placed over (a box along the grid). */
  const boxOf = (r: { x: number; y: number; halfLength: number; halfWidth: number }): Box => ({ x0: r.x - r.halfLength, y0: r.y - r.halfWidth, x1: r.x + r.halfLength, y1: r.y + r.halfWidth });
  /** A rectangle of the plan as its four numbers alone. */
  const plain = (r: Box): Box => ({ x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 });

  test("all Strike asks of a map: spawns for five a side and more, each side's buy zone under its spawns, two sites, sound regions", () => {
    expect(strikeMapProblems(data)).toEqual([]);
    // So it names Strike's modes: the menu offers it for a match of Strike and for its practice (and for the deathmatches).
    for (const mode of STRIKE_MODES) expect({ mode, suits: mapSuits(DUST_STRIKE, mode) }).toEqual({ mode, suits: true });
    expect([mapSuits(DUST_STRIKE, "tdm"), mapSuits(DUST_STRIKE, "dm"), mapSuits(DUST_STRIKE, "sandbox"), mapSuits(DUST_STRIKE, "heist")]).toEqual([true, true, false, false]);
    expect([sideSpawns(data, STRIKE_SIDE.Attackers).length, sideSpawns(data, STRIKE_SIDE.Defenders).length]).toEqual([10, 10]);
    expect([SIDE.attackers, SIDE.defenders]).toEqual([STRIKE_SIDE.Attackers, STRIKE_SIDE.Defenders]);
    // A buy zone a side, its yard: every spawn of it stands in its own, none in the other's.
    const zones = regionsOf(data, "buy-zone");
    expect(zones.map((z) => ({ group: z.group, ground: boxOf(z) }))).toEqual([
      { group: SIDE.attackers, ground: plain(BUY_ZONES.attackers) },
      { group: SIDE.defenders, ground: plain(BUY_ZONES.defenders) },
    ]);
    for (const s of attackers) expect([buyZoneAt(data, SIDE.attackers, s.x, s.y)?.group, buyZoneAt(data, SIDE.defenders, s.x, s.y)]).toEqual([SIDE.attackers, null]);
    for (const s of defenders) expect([buyZoneAt(data, SIDE.defenders, s.x, s.y)?.group, buyZoneAt(data, SIDE.attackers, s.x, s.y)]).toEqual([SIDE.defenders, null]);
  });

  test("the sites are A and B, each the square painted on it — and nowhere else", () => {
    expect(sitesOf(data).map((s) => s.name)).toEqual(["A", "B"]);
    for (const name of Object.keys(SITES) as SiteName[]) {
      const z = SITES[name];
      expect(boxOf(siteNamed(data, name)!)).toEqual(plain(z));
      expect(siteAt(data, siteCentre(name).x, siteCentre(name).y)?.name).toBe(name);
    }
    // The bomb is planted on the painted square: every floor tile a site holds carries its line, and no other does.
    for (let y = 0; y < data.h; y++) {
      for (let x = 0; x < data.w; x++) {
        if (!map.isWalkable(x, y)) continue;
        const at = `${x},${y}`;
        expect({ at, site: siteAt(data, x + 0.5, y + 0.5) !== null }).toEqual({ at, site: (map.flagsAt(x, y) & TILE_FLAG.Bay) !== 0 });
      }
    }
    // Neither site lies in a buy zone.
    for (const s of sitesOf(data)) for (const z of regionsOf(data, "buy-zone")) expect(inRegion(z, s.x, s.y)).toBe(false);
  });

  test("every floor tile has a name; the smallest place over a point is its name; the places a call needs are all there", () => {
    const nameless: string[] = [];
    for (let y = 0; y < data.h; y++) for (let x = 0; x < data.w; x++) if (map.isWalkable(x, y) && !placeAt(data, x + 0.5, y + 0.5)) nameless.push(`${x},${y}`);
    expect(nameless).toEqual([]);
    const names = new Set(regionsOf(data, "callout").map((c) => c.name));
    expect(regionsOf(data, "callout").length).toBe(CALLOUTS.length);
    for (const name of ["Attackers' spawn", "Defenders' spawn", "Long", "Long doors", "Pit", "A ramp", "A site", "Short", "Catwalk", "Mid", "Mid doors", "Upper tunnels", "Lower tunnels", "B site", "B window", "B doors"]) {
      expect({ name, placed: names.has(name) }).toEqual({ name, placed: true });
    }
    const called = (p: Point): string | undefined => placeAt(data, p.x, p.y)?.name;
    expect([called(STRIKE_SPOTS.attackers), called(STRIKE_SPOTS.defenders), called(STRIKE_SPOTS.pit), called(STRIKE_SPOTS.long), called(STRIKE_SPOTS.beforeLongDoors)]).toEqual(["Attackers' spawn", "Defenders' spawn", "Pit", "Long", "Long doors"]);
    expect([called(siteCentre("A")), called(siteCentre("B")), called(ENTRANCES.A.ramp), called(ENTRANCES.A.short), called(ENTRANCES.B.doors), called(ENTRANCES.B.window), called(ENTRANCES.B.tunnels)]).toEqual(["A site", "B site", "A site", "A site", "B doors", "B window", "Tunnel mouth"]);
    expect([called(STRIKE_SPOTS.midDoors), called(STRIKE_SPOTS.mid), called(STRIKE_SPOTS.topMid), called(STRIKE_SPOTS.ctMid), called(STRIKE_SPOTS.catwalk), called(STRIKE_SPOTS.upperTunnels), called(STRIKE_SPOTS.lowerTunnels)]).toEqual(["Mid doors", "Mid", "Top mid", "Defenders' mid", "Catwalk", "Upper tunnels", "Lower tunnels"]);
  });

  test("every named place holds floor a bot can stand on, reached from every spawn of both sides", () => {
    for (const c of regionsOf(data, "callout")) {
      const floor = tilesOf({ x0: Math.floor(c.x - c.halfLength), y0: Math.floor(c.y - c.halfWidth), x1: Math.ceil(c.x + c.halfLength), y1: Math.ceil(c.y + c.halfWidth) }).filter((t) => grid.isWalkable(t.x, t.y) && inRegion(c, t.x + 0.5, t.y + 0.5));
      expect({ name: c.name, floor: floor.length > 0 }).toEqual({ name: c.name, floor: true });
      // The floor tile nearest its middle: where a bot told to go there goes.
      const to = floor.reduce((best, t) => (Math.hypot(t.x + 0.5 - c.x, t.y + 0.5 - c.y) < Math.hypot(best.x + 0.5 - c.x, best.y + 0.5 - c.y) ? t : best));
      for (const s of [...attackers, ...defenders]) expect({ name: c.name, from: `${s.x},${s.y}`, reached: Number.isFinite(walk(s, { x: to.x + 0.5, y: to.y + 0.5 })) }).toEqual({ name: c.name, from: `${s.x},${s.y}`, reached: true });
    }
  });
});

describe("Dust Strike's timings (the bots' paths, at a run)", () => {
  const toA = sideTo(defenders, siteCentre("A"));
  const toB = sideTo(defenders, siteCentre("B"));

  test("a defender is on either site in 6–8 s, and goes from one to the other in 9–11 s", () => {
    for (const t of [toA, toB]) {
      expect(t).toBeGreaterThanOrEqual(6 - TOLERANCE);
      expect(t).toBeLessThanOrEqual(8 + TOLERANCE);
    }
    const between = run(siteCentre("A"), siteCentre("B"));
    expect(between).toBeGreaterThanOrEqual(9 - TOLERANCE);
    expect(between).toBeLessThanOrEqual(11 + TOLERANCE);
    // Each way: the same road.
    expect(run(siteCentre("B"), siteCentre("A"))).toBeCloseTo(between, 6);
  });

  test("an attacker reaches a site's nearest way in a second or two after a defender is on it — three at most, never before", () => {
    const first = (site: SiteName): number => Math.min(...Object.values(ENTRANCES[site]).map((p) => sideTo(attackers, p)));
    for (const [site, defended] of [["A", toA], ["B", toB]] as const) {
      const lead = first(site) - defended;
      expect({ site, soon: lead >= 1 - TOLERANCE, late: lead <= 3 }).toEqual({ site, soon: true, late: true });
    }
    // Five a side start from the first five spawns of each: the defenders are still there first.
    for (const site of ["A", "B"] as const) {
      const five = Math.min(...Object.values(ENTRANCES[site]).map((p) => sideTo(attackers.slice(0, 5), p))) - sideTo(defenders.slice(0, 5), siteCentre(site));
      expect({ site, soon: five >= 1 - TOLERANCE, late: five <= 3 }).toEqual({ site, soon: true, late: true });
    }
    // The nearest ways are the attackers' own: the short way's head, the tunnels' mouth.
    expect(sideTo(attackers, ENTRANCES.A.short)).toBeLessThan(sideTo(attackers, ENTRANCES.A.ramp));
    expect(sideTo(attackers, ENTRANCES.A.short)).toBeLessThan(sideTo(attackers, ENTRANCES.A.street));
    expect(sideTo(attackers, ENTRANCES.B.tunnels)).toBeLessThan(sideTo(attackers, ENTRANCES.B.doors));
  });

  test("Long is the long way: the attackers come through its doors as a defender reaches the ramp's foot; the middle's doors are the defenders' first", () => {
    const doors = sideTo(attackers, STRIKE_SPOTS.beforeLongDoors);
    const foot = sideTo(defenders, STRIKE_SPOTS.aLong);
    expect(doors - foot).toBeGreaterThanOrEqual(-TOLERANCE);
    expect(doors - foot).toBeLessThanOrEqual(2 + TOLERANCE);
    expect(sideTo(attackers, ENTRANCES.A.ramp) - sideTo(attackers, ENTRANCES.A.short)).toBeGreaterThan(3);
    expect(sideTo(defenders, STRIKE_SPOTS.ctMid)).toBeLessThan(sideTo(attackers, STRIKE_SPOTS.midDoors));
  });

  test("no spawn is a bad one or a head start: every defender is on a site in 6–8 s, each side's slowest within three seconds of its quickest", () => {
    for (const site of Object.keys(SITES) as SiteName[]) {
      const d = defenders.map((s) => run(s, siteCentre(site)));
      for (const t of d) expect({ site, soon: t >= 6 - TOLERANCE, late: t <= 8 + TOLERANCE }).toEqual({ site, soon: true, late: true });
      expect(Math.max(...d) - Math.min(...d)).toBeLessThan(3);
      const a = attackers.map((s) => Math.min(...Object.values(ENTRANCES[site]).map((p) => run(s, p))));
      expect(Math.max(...a) - Math.min(...a)).toBeLessThan(3.5);
    }
  });
});

