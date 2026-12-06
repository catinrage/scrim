/**
 * Unit tests for JSON Map Schema v2, map validation, and Scrim's In-Game Map
 * Editor state operations (M12). Pure Bun tests — no browser required.
 */
import { describe, expect, test } from "bun:test";
import { Camera } from "../src/client/camera";
import { applyLiveTiles, moveLivePropOn } from "../src/client/live-edit";
import { EditorCamera, editorCameraHeight, MAX_VIEW_HEIGHT, MIN_VIEW_HEIGHT, overlayToWorld, projectToOverlay } from "../src/editor/camera-controller";
import { editorGroundFor, formatClockHour } from "../src/editor/live-bridge";
import { DEFAULT_EDITOR_MAP_ID, RACK_WEAPONS, resolveEditorMap } from "../src/editor/palette";
import { livePropIndex } from "../src/editor/selection";
import { EditorState, MAX_UNDO } from "../src/editor/state";
import { DEPOT } from "../src/maps/depot";
import { DUST_STRIKE } from "../src/maps/dust-strike";
import { DUST_YARD } from "../src/maps/dust-yard";
import { decodeRle, encodeRle, JSON_MAP_VERSION, parseJsonMap, serializeMapDef, validateMapDef } from "../src/maps/json-map";
import { TEST_YARD } from "../src/maps/test-yard";
import { LevelTextures, WALLDIST_RES } from "../src/render/level-textures";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { FLOOR, SOLID, TILE_FLAG, WALL, type MapDef } from "../src/sim/map-types";
import { initialState, reduce, shellData } from "../src/ui/shell/model";
import { fakeGl, type GlCall } from "./fake-gl";

describe("JSON Map Schema v2 (src/maps/json-map.ts)", () => {
  test("RLE encodes and decodes runs compactly and rejects malformed runs", () => {
    const src = new Uint8Array([0, 0, 0, 1, 2, 2, 3, 0, 0, 0, 0]);
    const rle = encodeRle(src);
    expect(rle).toEqual([[0, 3], 1, [2, 2], 3, [0, 4]]);
    expect([...decodeRle(rle, src.length, 3, "solid")]).toEqual([...src]);

    expect(() => decodeRle([[4, 2]], 2, 3, "solid")).toThrow(/out of range/);
    expect(() => decodeRle([[0, 5]], 4, 3, "solid")).toThrow(/exceeds grid size/);
    expect(() => decodeRle([[0, 2]], 4, 3, "solid")).toThrow(/decoded 2 tiles, expected 4/);
    expect(() => decodeRle("bad", 4, 3, "solid")).toThrow(/must be an array/);
  });

  test("round-trips shipped maps (Dust Yard, Dust Strike, Depot, Test Yard) losslessly through JSON v2", () => {
    for (const original of [TEST_YARD, DUST_YARD, DUST_STRIKE, DEPOT]) {
      const jsonObj = serializeMapDef(original);
      expect(jsonObj.version).toBe(JSON_MAP_VERSION);
      expect(jsonObj.id).toBe(original.id);
      expect(jsonObj.name).toBe(original.name);

      const raw = JSON.stringify(jsonObj);
      const restoredDef = parseJsonMap(raw);
      const before = parseMap(original);
      const after = parseMap(restoredDef);

      expect(after.w).toBe(before.w);
      expect(after.h).toBe(before.h);
      expect([...after.solid]).toEqual([...before.solid]);
      expect([...after.height]).toEqual([...before.height]);
      expect([...after.floor]).toEqual([...before.floor]);
      expect([...after.wall]).toEqual([...before.wall]);
      expect([...after.flags]).toEqual([...before.flags]);

      expect(after.spawns.length).toBe(before.spawns.length);
      expect(after.spawns.map((s) => [s.x, s.y, s.team])).toEqual(before.spawns.map((s) => [s.x, s.y, s.team]));
      expect(after.props.length).toBe(before.props.length);
      expect(after.dummies.length).toBe(before.dummies.length);
      expect(after.waypoints.length).toBe(before.waypoints.length);
      expect(after.entities.length).toBe(before.entities.length);
    }
  });

  test("separates lamps into the dedicated lamps array while preserving non-lamp props", () => {
    const json = serializeMapDef(DUST_YARD);
    expect(json.lamps.length).toBeGreaterThan(0);
    expect(json.lamps.every((l) => ["lantern", "floodlight", "streetlight", "bulkhead"].includes(l.kind))).toBe(true);
    expect((json.props ?? []).length).toBeGreaterThan(0);
    expect((json.props ?? []).some((p) => p.prop === "rack")).toBe(true);
    expect((json.props ?? []).some((p) => p.prop === "lantern")).toBe(false);
  });

  test("parseJsonMap rejects invalid schema versions, bad types, out-of-bounds placements, and prototype pollution", () => {
    const base = serializeMapDef(TEST_YARD);

    expect(() => parseJsonMap("{not valid json")).toThrow(/JSON syntax error/);
    expect(() => parseJsonMap({ ...base, version: 1 })).toThrow(/unsupported version/);
    expect(() => parseJsonMap({ ...base, version: 99 })).toThrow(/unsupported version/);
    expect(() => parseJsonMap({ ...base, id: "" })).toThrow(/id must be a non-empty/);
    expect(() => parseJsonMap({ ...base, w: 0 })).toThrow(/w must be an integer/);
    expect(() => parseJsonMap({ ...base, spawns: [{ x: 999, y: 1, team: 0 }] })).toThrow(/out of map bounds/);
    expect(() => parseJsonMap({ ...base, lamps: [{ kind: "laser-disco", x: 2, y: 2 }] })).toThrow(/not a valid lamp kind/);
    expect(() => parseJsonMap({ ...base, entities: [{ kind: "ufo", x: 2, y: 2, angle: 0 }] })).toThrow(/unknown/);
    expect(() => parseJsonMap('{"__proto__":{"polluted":true},"version":2}')).toThrow(/reserved key/);
  });
});

describe("Map Validator (validateMapDef)", () => {
  test("passes shipped playable maps with accurate stats", () => {
    for (const def of [TEST_YARD, DUST_YARD, DUST_STRIKE]) {
      const res = validateMapDef(def);
      expect({ map: def.id, valid: res.valid, errors: res.errors }).toEqual({ map: def.id, valid: true, errors: [] });
      expect(res.stats.spawnsByTeam[0]).toBeGreaterThan(0);
      expect(res.stats.spawnsByTeam[1]).toBeGreaterThan(0);
    }
  });

  test("detects missing spawns and missing team spawns", () => {
    const noSpawns: MapDef = {
      id: "empty-spawns",
      name: "No Spawns",
      map: ["######", "#....#", "#....#", "######"],
    };
    const r0 = validateMapDef(noSpawns);
    expect(r0.valid).toBe(false);
    expect(r0.errors.some((e) => e.code === "no-spawns")).toBe(true);

    const onlyA: MapDef = {
      id: "only-a",
      name: "Only A",
      map: ["######", "#A...#", "#....#", "######"],
    };
    const r1 = validateMapDef(onlyA);
    expect(r1.valid).toBe(false);
    expect(r1.errors.some((e) => e.code === "missing-team-spawn")).toBe(true);
  });

  test("detects blocked spawns inside solid walls", () => {
    const blocked: MapDef = {
      id: "blocked-spawn",
      name: "Blocked Spawn",
      map: ["######", "#!...#", "#...B#", "######"],
      legend: {
        "!": { tile: { solid: "wall" }, marker: { kind: "spawn", team: 0 } },
      },
    };
    const res = validateMapDef(blocked);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "spawn-blocked")).toBe(true);
  });

  test("detects unreachable teams split by a solid wall", () => {
    const split: MapDef = {
      id: "split-arena",
      name: "Split Arena",
      map: ["#########", "#.A.#.B.#", "#...#...#", "#########"],
    };
    const res = validateMapDef(split);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "teams-unreachable")).toBe(true);
    expect(res.errors.some((e) => e.code === "spawn-unreachable")).toBe(true);
  });

  test("detects out-of-bounds props, entities, and invalid regions", () => {
    const oob: MapDef = {
      id: "oob-test",
      name: "OOB Test",
      map: ["######", "#A..B#", "######"],
      props: [{ prop: "barrel", x: 50, y: 1 }],
      entities: [{ kind: "site", x: 2.5, y: 1.5, angle: 0, params: { w: 2, h: 2 } }],
    };
    const res = validateMapDef(oob);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "out-of-bounds")).toBe(true);
  });
});

describe("Map Editor State (src/editor/state.ts)", () => {
  test("creates a valid, immediately playable blank map", () => {
    const ed = new EditorState(24, 16, "Desert Box");
    expect(ed.w).toBe(24);
    expect(ed.h).toBe(16);
    expect(ed.id).toBe("desert-box");
    expect(ed.solid[ed.index(0, 0)]).toBe(SOLID.Tall);
    expect(ed.solid[ed.index(12, 8)]).toBe(SOLID.Floor);

    const validation = ed.validate();
    expect(validation.valid).toBe(true);
    const parsed = parseMap(ed.toMapDef());
    expect(parsed.w).toBe(24);
    expect(parsed.h).toBe(16);
    expect(parsed.spawns.length).toBe(4);
  });

  test("supports brush painting (1x1, 2x2, 3x3) across height, floor, wall, and covered roof layers", () => {
    const ed = new EditorState(16, 16);

    // 1x1 solid wall
    ed.layer = "solid";
    ed.solidValue = SOLID.Low;
    ed.wallValue = WALL.sandbag;
    ed.brushSize = 1;
    expect(ed.paintAt(5, 5)).toBe(true);
    expect(ed.solid[ed.index(5, 5)]).toBe(SOLID.Low);
    expect(ed.wall[ed.index(5, 5)]).toBe(WALL.sandbag);

    // 3x3 floor paint
    ed.layer = "floor";
    ed.floorValue = FLOOR.asphalt;
    ed.brushSize = 3;
    expect(ed.paintAt(8, 8)).toBe(true);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        expect(ed.floor[ed.index(8 + dx, 8 + dy)]).toBe(FLOOR.asphalt);
      }
    }

    // 2x2 covered roof flag
    ed.layer = "covered";
    ed.coveredValue = true;
    ed.brushSize = 2;
    expect(ed.paintAt(6, 6)).toBe(true);
    expect((ed.flags[ed.index(6, 6)]! & TILE_FLAG.Covered) !== 0).toBe(true);
    expect((ed.flags[ed.index(7, 7)]! & TILE_FLAG.Covered) !== 0).toBe(true);

    // Eyedropper samples tile back into brush values
    ed.solidValue = SOLID.Floor;
    ed.wallValue = WALL.sandstone;
    const sampled = ed.eyedrop(5, 5);
    expect(sampled).toMatchObject({ solid: SOLID.Low, wall: WALL.sandbag });
    expect(ed.solidValue as number).toBe(SOLID.Low);
    expect(ed.wallValue as number).toBe(WALL.sandbag);
  });

  test("supports rectangle fill and bounded flood fill", () => {
    const ed = new EditorState(16, 16);
    ed.layer = "solid";
    ed.solidValue = SOLID.Wall;
    // Draw a vertical divider from y=1..14 at x=8
    expect(ed.paintRect(8, 14, 8, 1)).toBe(true);
    expect(ed.validate().valid).toBe(false); // Split Team A and Team B!

    // Flood-fill floor on left side only (x=2, y=2)
    ed.layer = "floor";
    ed.floorValue = FLOOR.stone;
    const count = ed.floodFill(2, 2);
    expect(count).toBe(7 * 14);
    expect(ed.floor[ed.index(2, 2)]).toBe(FLOOR.stone);
    expect(ed.floor[ed.index(10, 2)]).toBe(FLOOR.sand);
  });

  test("places and removes spawns, lamps, racks, doors, crates, and regions", () => {
    const ed = new EditorState(24, 18);

    ed.entityKind = "lantern";
    expect(ed.placeEntity(10, 8)).toBe(true);
    expect(ed.lamps.length).toBe(1);
    expect(ed.lamps[0]!.kind).toBe("lantern");

    ed.entityKind = "rack";
    ed.entityWeapon = "longshot";
    expect(ed.placeEntity(6, 8)).toBe(true);
    expect(ed.props.some((p) => p.prop === "rack" && p.weapon === "longshot")).toBe(true);

    ed.entityKind = "door";
    ed.entityDoorDef = "steel-door";
    expect(ed.placeEntity(12, 8)).toBe(true);
    expect(ed.entities.some((e) => e.kind === "door" && e.params?.def === "steel-door")).toBe(true);

    ed.entityKind = "site";
    ed.entityLabel = "A";
    ed.entityRegionW = 6;
    ed.entityRegionH = 6;
    expect(ed.placeEntity(16, 9)).toBe(true);
    expect(ed.entities.some((e) => e.kind === "site" && e.params?.name === "A")).toBe(true);

    // Map remains valid and round-trips through JSON v2
    expect(ed.validate().valid).toBe(true);
    const json = JSON.stringify(ed.toJsonMap());
    const ed2 = new EditorState(8, 8);
    ed2.loadFromJson(json);
    expect(ed2.lamps.length).toBe(1);
    expect(ed2.props.length).toBe(1);
    expect(ed2.entities.length).toBe(2);

    // Removal by world coordinates
    expect(ed.removeEntityAt(10.5, 8.5)).toBe(true);
    expect(ed.lamps.length).toBe(0);
  });

  test("undo and redo restore tiles and entities cleanly and cap at MAX_UNDO (100)", () => {
    const ed = new EditorState(16, 16);
    ed.layer = "floor";
    ed.floorValue = FLOOR.brick;

    ed.pushUndo();
    ed.paintAt(4, 4);
    expect(ed.floor[ed.index(4, 4)]).toBe(FLOOR.brick);
    expect(ed.canUndo).toBe(true);
    expect(ed.canRedo).toBe(false);

    expect(ed.undo()).toBe(true);
    expect(ed.floor[ed.index(4, 4)]).toBe(FLOOR.sand);
    expect(ed.canUndo).toBe(false);
    expect(ed.canRedo).toBe(true);

    expect(ed.redo()).toBe(true);
    expect(ed.floor[ed.index(4, 4)]).toBe(FLOOR.brick);

    // New edit clears redo stack.
    ed.undo();
    ed.floorValue = FLOOR.grass;
    ed.pushUndo();
    ed.paintAt(5, 5);
    expect(ed.canRedo).toBe(false);

    // Undo stack caps at MAX_UNDO (100).
    for (let i = 0; i < MAX_UNDO + 25; i++) {
      ed.pushUndo();
      ed.floor[ed.index(2, 2)] = (i % 10) as typeof FLOOR.sand;
    }
    expect(ed.undoCount).toBe(MAX_UNDO);
  });

  test("shell model emits openEditor effect without disturbing existing menu entries", () => {
    const data = shellData(true);
    const step = reduce(initialState(), { type: "openEditor" }, data);
    expect(step.effects).toContainEqual({ type: "openEditor" });
  });
});

describe("Scrim Hammer: Select / Move / Rotate / Inspector (src/editor/selection.ts)", () => {
  test("picks point objects over overlapping regions and supports smooth & tile-snapped movement", () => {
    const ed = new EditorState(24, 18);
    // Place a bomb site region centered at (12.5, 9.5) and a lantern inside it.
    ed.entityKind = "site";
    ed.entityLabel = "A";
    ed.entityRegionW = 8;
    ed.entityRegionH = 6;
    ed.placeEntity(12, 9);

    ed.entityKind = "lantern";
    ed.placeEntity(12, 9);

    // Clicking on the lantern inside the site picks the lantern first.
    const hitLamp = ed.selectAt(12.5, 9.5);
    expect(hitLamp).toEqual({ kind: "lamp", index: 0 });
    expect(ed.inspectSelected()).toMatchObject({ title: "Lamp · lantern", lampKind: "lantern", x: 12.5, y: 9.5 });

    // Smooth move (unsnapped) keeps sub-tile precision.
    expect(ed.moveSelected(14.23, 7.68, false, true)).toBe(true);
    expect(ed.lamps[0]).toMatchObject({ x: 14.23, y: 7.68 });

    // Snapped move snaps to tile center.
    expect(ed.moveSelected(14.8, 7.1, true, true)).toBe(true);
    expect(ed.lamps[0]).toMatchObject({ x: 14.5, y: 7.5 });

    // Clicking inside the site away from the lantern selects the region.
    const hitSite = ed.selectAt(10.2, 9.2);
    expect(hitSite).toEqual({ kind: "entity", index: 0 });
    expect(ed.inspectSelected()).toMatchObject({ entityKind: "site", label: "A", w: 8, h: 6 });

    // Undo restores the previous lamp position.
    expect(ed.undo()).toBe(true);
    expect(ed.lamps[0]).toMatchObject({ x: 14.23, y: 7.68 });
  });

  test("rotates, edits inspector properties, and deletes spawns, lamps, racks, doors, and regions", () => {
    const ed = new EditorState(24, 18);

    // Lamp: rotate + switch kind + scale.
    ed.entityKind = "lantern";
    ed.placeEntity(10, 8);
    expect(ed.rotateSelected(Math.PI / 2)).toBe(true);
    expect(ed.lamps[0]!.rot).toBeCloseTo(Math.PI / 2, 4);
    expect(ed.updateSelected({ lampKind: "floodlight", scale: 1.4 })).toBe(true);
    expect(ed.lamps[0]).toMatchObject({ kind: "floodlight", scale: 1.4 });
    expect(ed.inspectSelected()?.lightRadius).toBeCloseTo(11 * 1.4, 2);

    // Weapon rack: change weapon via Inspector (from RACK_WEAPONS catalog).
    ed.entityKind = "rack";
    ed.placeEntity(6, 8);
    const chosenWeapon = RACK_WEAPONS[0]!.id;
    expect(ed.updateSelected({ weapon: chosenWeapon })).toBe(true);
    expect(ed.props[0]).toMatchObject({ prop: "rack", weapon: chosenWeapon });

    // Door: switch wooden -> steel + rotate.
    ed.entityKind = "door";
    ed.entityDoorDef = "wooden-door";
    ed.placeEntity(12, 8);
    expect(ed.updateSelected({ doorDef: "steel-door" })).toBe(true);
    expect(ed.rotateSelected(Math.PI / 2)).toBe(true);
    expect(ed.entities[0]).toMatchObject({ kind: "door", params: { def: "steel-door" } });
    expect(ed.entities[0]!.angle).toBeCloseTo(Math.PI / 2, 4);

    // Spawn: switch team A -> team B.
    const spawnRef = ed.selectAt(ed.spawns[0]!.x, ed.spawns[0]!.y);
    expect(spawnRef?.kind).toBe("spawn");
    expect(ed.updateSelected({ team: 1 })).toBe(true);
    expect(ed.spawns[0]!.team).toBe(1);

    // livePropIndex matches toMapDef prop layout (lamps first, then props).
    const parsed = parseMap(ed.toMapDef());
    const lampIdx = livePropIndex(ed, { kind: "lamp", index: 0 });
    const rackIdx = livePropIndex(ed, { kind: "prop", index: 0 });
    expect(lampIdx).toBe(0);
    expect(rackIdx).toBe(1);
    expect(parsed.props[lampIdx!]!.kind).toBe("floodlight");
    expect(parsed.props[rackIdx!]!.kind).toBe("rack");

    // Delete selected object clears selection and supports undo.
    ed.selected = { kind: "lamp", index: 0 };
    expect(ed.deleteSelected()).toBe(true);
    expect(ed.lamps.length).toBe(0);
    expect(ed.selected).toBeNull();
    expect(ed.undo()).toBe(true);
    expect(ed.lamps.length).toBe(1);
  });

  test("toPreviewMapDef stays parse-safe even when all spawns are temporarily removed, and resolveEditorMap defaults to Dust Yard", () => {
    const ed = new EditorState(16, 16);
    ed.spawns.length = 0;
    expect(ed.validate().valid).toBe(false);
    // Live preview map still parses cleanly without throwing.
    const preview = parseMap(ed.toPreviewMapDef());
    expect(preview.w).toBe(16);
    expect(preview.h).toBe(16);
    expect(preview.spawns.length).toBe(1);

    expect(resolveEditorMap().id).toBe(DEFAULT_EDITOR_MAP_ID);
    expect(resolveEditorMap("harbor").id).toBe("harbor");
    expect(resolveEditorMap("frostpeak").id).toBe("frostpeak");
    expect(resolveEditorMap("nonexistent-map").id).toBe(DEFAULT_EDITOR_MAP_ID);
  });
});

describe("Scrim Hammer: Live LevelTextures Sync & Camera Projection", () => {
  test("live tile edits update GameMap + LevelTextures with targeted sub-rect GPU uploads", () => {
    const ed = new EditorState(20, 16);
    const map = new GameMap(parseMap(ed.toPreviewMapDef()));
    const { gl, calls } = fakeGl();
    const textures = new LevelTextures(gl, map.tiles, { deferDistances: false });
    textures.sync(gl);
    calls.length = 0;

    // Paint a single tall concrete wall tile and sync into GameMap + LevelTextures via applyLiveTiles.
    ed.layer = "solid";
    ed.solidValue = SOLID.Tall;
    ed.wallValue = WALL.concrete;
    ed.brushSize = 1;
    const updates = ed.paintAtCollect(10, 8);
    expect(updates.length).toBe(1);

    let clearedDecals = 0;
    const target = { map, textures, clearDecals: () => { clearedDecals++; } };
    expect(applyLiveTiles(target, updates)).toBe(1);
    expect(clearedDecals).toBe(1);
    textures.sync(gl);

    const uploads = calls.filter((c: GlCall) => c.name === "texSubImage2D");
    // 1x1 tile texture upload + 5x5 tile wallDist patch upload (NOT full-map upload).
    expect(uploads.length).toBe(2);
    expect(uploads[0]!.args.slice(2, 6)).toEqual([10, 8, 1, 1]);
    expect(uploads[1]!.args.slice(2, 6)).toEqual([8 * WALLDIST_RES, 6 * WALLDIST_RES, 5 * WALLDIST_RES, 5 * WALLDIST_RES]);

    // Floor-only edit uploads ONLY the 1x1 tile texture (zero wallDist rebuild!).
    calls.length = 0;
    ed.layer = "floor";
    ed.floorValue = FLOOR.grass;
    const floorUpdates = ed.paintAtCollect(5, 5);
    expect(applyLiveTiles(target, floorUpdates)).toBe(1);
    textures.sync(gl);

    const floorUploads = calls.filter((c: GlCall) => c.name === "texSubImage2D");
    expect(floorUploads.length).toBe(1);
    expect(floorUploads[0]!.args.slice(2, 6)).toEqual([5, 5, 1, 1]);

    // Live prop move updates prop placement coordinates & rotation in place.
    ed.entityKind = "lantern";
    ed.placeEntity(7, 7);
    const propMap = new GameMap(parseMap(ed.toPreviewMapDef()));
    expect(moveLivePropOn({ map: propMap }, 0, 9.25, 6.5, 1.25)).toBe(true);
    expect(propMap.data.props[0]).toMatchObject({ x: 9.25, y: 6.5, rot: 1.25 });
    textures.dispose(gl);
  });

  test("camera projection aligns offset .ed-viewport 1:1 with full-window #view and preserves cursor anchor on zoom", () => {
    const cam = new Camera();
    const viewRect = { left: 0, top: 0, width: 1600, height: 900 };
    const overlayRect = { left: 200, top: 44, width: 1180, height: 830 };
    cam.aspect = viewRect.width / viewRect.height;
    cam.override = { x: 20, y: 15, viewHeight: 24, height: editorCameraHeight(24) };

    // Round-trip world -> overlay -> world on floor plane (z=0) and wall top (z=2.2).
    for (const [wx, wy, z] of [[20, 15, 0], [12.5, 9.25, 0], [28, 21, 2.2]] as const) {
      const ov = projectToOverlay(cam, viewRect, overlayRect, wx, wy, z);
      const back = overlayToWorld(cam, viewRect, overlayRect, ov.x, ov.y, z);
      expect(back.x).toBeCloseTo(wx, 5);
      expect(back.y).toBeCloseTo(wy, 5);
    }

    // EditorCamera zoom keeps world point under cursor anchored and clamps viewHeight within [MIN, MAX].
    const ec = new EditorCamera();
    ec.setMapBounds(40, 30);
    ec.restore({ x: 20, y: 15, viewHeight: 30 });
    const before = ec.overlayToWorld(420, 260, 0);
    ec.zoomBy(-2, 420, 260);
    expect(ec.targetViewHeight).toBeLessThan(30);
    expect(ec.targetViewHeight).toBeGreaterThanOrEqual(MIN_VIEW_HEIGHT);
    // After smoothing completes, the zoomed-in world point under (420, 260) matches `before`.
    for (let i = 0; i < 120; i++) ec.update(1 / 60);
    const after = ec.overlayToWorld(420, 260, 0);
    expect(after.x).toBeCloseTo(before.x, 1);
    expect(after.y).toBeCloseTo(before.y, 1);

    ec.zoomBy(100, 420, 260);
    expect(ec.targetViewHeight).toBeLessThanOrEqual(MAX_VIEW_HEIGHT);

    // Environment formatting & immediate ground response.
    expect(formatClockHour(18)).toBe("18:00");
    expect(formatClockHour(6.5)).toBe("06:30");
    expect(formatClockHour(0)).toBe("00:00");
    expect(editorGroundFor("rain").puddles).toBeGreaterThan(0.4);
    expect(editorGroundFor("snow").snowCover).toBeGreaterThan(0.5);
    expect(editorGroundFor("clear")).toEqual({ wet: 0, puddles: 0, snowCover: 0 });
  });
});
