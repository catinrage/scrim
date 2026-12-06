/**
 * Unit tests for Scrim Hammer Power Tools (`src/editor/`):
 * 1. Symmetry / Mirror Editing (`off`, `x`, `y`, `point180`) across brush, rect, flood-fill,
 *    erase, and entity placement (including automatic Team A ↔ B flip & Site A ↔ B flip).
 * 2. Multi-Select (`Shift+Click` toggle, `Shift+Drag` marquee box), group drag movement,
 *    multi-delete, and Copy / Paste / Duplicate (`Ctrl+C`/`V`/`D`) with full Undo/Redo.
 * 3. Expanded Placeables: vehicles (`pickup`, `humvee`, `quad`) and props/cover (`sandbag`,
 *    `awning`, `sign`, `vent`, `dome`, `crate`) with lossless JSON Map Schema v2 round-trip.
 */
import { describe, expect, test } from "bun:test";
import { parseJsonMap } from "../src/maps/json-map";
import { EditorState } from "../src/editor/state";
import {
  mirrorAngle,
  mirrorPoint,
  mirrorSiteLabel,
  mirrorTeam,
  mirrorTile,
  nextSymmetryMode,
  symmetryLabel,
} from "../src/editor/symmetry";
import { FLOOR, SOLID, WALL } from "../src/sim/map-types";

describe("Scrim Hammer Symmetry / Mirror Editing (src/editor/symmetry.ts & state.ts)", () => {
  test("cycles modes cleanly and computes exact mirrored tiles, points, angles, and teams", () => {
    expect(nextSymmetryMode("off")).toBe("x");
    expect(nextSymmetryMode("x")).toBe("y");
    expect(nextSymmetryMode("y")).toBe("point180");
    expect(nextSymmetryMode("point180")).toBe("off");
    expect(symmetryLabel("point180")).toBe("SYM: 180°");

    expect(mirrorTile(2, 3, 20, 16, "off")).toBeNull();
    expect(mirrorTile(2, 3, 20, 16, "x")).toEqual({ tx: 17, ty: 3 });
    expect(mirrorTile(2, 3, 20, 16, "y")).toEqual({ tx: 2, ty: 12 });
    expect(mirrorTile(2, 3, 20, 16, "point180")).toEqual({ tx: 17, ty: 12 });
    // Center tile on an odd-sized map mirrors onto itself -> deduped to null.
    expect(mirrorTile(5, 5, 11, 11, "point180")).toBeNull();

    expect(mirrorPoint(4.5, 6.5, 20, 16, "point180")).toEqual({ x: 15.5, y: 9.5 });
    expect(mirrorAngle(0, "x")).toBeCloseTo(Math.PI, 5);
    expect(mirrorAngle(Math.PI / 4, "y")).toBeCloseTo(-Math.PI / 4, 5);
    expect(mirrorAngle(0, "point180")).toBeCloseTo(Math.PI, 5);

    expect(mirrorTeam(0, "x")).toBe(1);
    expect(mirrorTeam(1, "point180")).toBe(0);
    expect(mirrorTeam(0, "off")).toBe(0);
    expect(mirrorSiteLabel("A", "point180")).toBe("B");
    expect(mirrorSiteLabel("B", "x")).toBe("A");
  });

  test("mirrors brush, rect, flood-fill, and erase across Mirror X, Mirror Y, and Point 180° with single-step undo", () => {
    const ed = new EditorState(20, 16, "Symmetry Arena");

    // Mirror X brush
    ed.symmetry = "x";
    ed.layer = "solid";
    ed.solidValue = SOLID.Wall;
    ed.wallValue = WALL.concrete;
    ed.pushUndo();
    const brushUpdates = ed.paintAtCollect(4, 5);
    expect(brushUpdates).toHaveLength(2);
    expect(ed.sampleTile(4, 5)!.solid).toBe(SOLID.Wall);
    expect(ed.sampleTile(15, 5)!.solid).toBe(SOLID.Wall);
    expect(ed.undo()).toBe(true);
    expect(ed.sampleTile(4, 5)!.solid).toBe(SOLID.Floor);
    expect(ed.sampleTile(15, 5)!.solid).toBe(SOLID.Floor);

    // Mirror Y rect
    ed.symmetry = "y";
    ed.layer = "floor";
    ed.floorValue = FLOOR.asphalt;
    const rectUpdates = ed.paintRectCollect(3, 2, 5, 3);
    expect(rectUpdates.length).toBe(12); // 3x2 + mirrored 3x2
    expect(ed.sampleTile(3, 2)!.floor).toBe(FLOOR.asphalt);
    expect(ed.sampleTile(3, 13)!.floor).toBe(FLOOR.asphalt);
    expect(ed.sampleTile(5, 12)!.floor).toBe(FLOOR.asphalt);

    // Point 180° flood-fill inside an enclosed 2x2 pocket
    ed.symmetry = "off";
    ed.layer = "solid";
    ed.solidValue = SOLID.Wall;
    ed.paintRect(2, 2, 5, 5);
    ed.solidValue = SOLID.Floor;
    ed.paintRect(3, 3, 4, 4);

    ed.symmetry = "point180";
    ed.layer = "floor";
    ed.floorValue = FLOOR.metal;
    const fillUpdates = ed.floodFillCollect(3, 3);
    expect(fillUpdates.length).toBeGreaterThanOrEqual(4);
    expect(ed.sampleTile(3, 3)!.floor).toBe(FLOOR.metal);
    expect(ed.sampleTile(16, 12)!.floor).toBe(FLOOR.metal);
    expect(ed.sampleTile(15, 12)!.floor).toBe(FLOOR.metal);
  });

  test("mirrors placed spawns (flipping Team A ↔ B), sites (A ↔ B), vehicles, and mirrored entity removal", () => {
    const ed = new EditorState(24, 16, "Strike Mirror");
    ed.spawns = [];
    ed.symmetry = "point180";

    // Placing Team A spawn automatically places mirrored Team B spawn with flipped facing.
    ed.entityKind = "spawn-a";
    ed.entityAngle = 0;
    expect(ed.placeEntity(3, 3)).toBe(true);
    expect(ed.spawns).toHaveLength(2);
    expect(ed.spawns[0]).toMatchObject({ x: 3.5, y: 3.5, team: 0 });
    expect(ed.spawns[1]).toMatchObject({ x: 20.5, y: 12.5, team: 1 });
    expect(ed.spawns[1]!.angle).toBeCloseTo(Math.PI, 4);

    // Placing Site A mirrors Site B automatically.
    ed.entityKind = "site";
    ed.entityLabel = "A";
    expect(ed.placeEntity(5, 4)).toBe(true);
    const sites = ed.entities.filter((e) => e.kind === "site");
    expect(sites).toHaveLength(2);
    expect(sites[0]!.params?.name).toBe("A");
    expect(sites[1]!.params?.name).toBe("B");
    expect(sites[1]!.x).toBeCloseTo(18.5, 4);
    expect(sites[1]!.y).toBeCloseTo(11.5, 4);

    // Erasing primary spawn removes mirrored spawn too in one undo step.
    expect(ed.removeEntityAt(3.5, 3.5, 0.9)).toBe(true);
    expect(ed.spawns).toHaveLength(0);
    expect(ed.undo()).toBe(true);
    expect(ed.spawns).toHaveLength(2);
  });
});

describe("Scrim Hammer Multi-Select, Marquee, Copy / Paste / Duplicate", () => {
  test("Shift+Click toggles selection, marquee selects box, drag moves group together, and Delete removes all", () => {
    const ed = new EditorState(32, 24, "Multi Select");
    ed.spawns = [];
    ed.lamps = [];
    ed.props = [];

    ed.entityKind = "lantern";
    ed.placeEntity(6, 6);
    ed.placeEntity(10, 6);
    ed.entityKind = "barrel";
    ed.placeEntity(8, 8);
    ed.entityKind = "spawn-a";
    ed.placeEntity(25, 18); // outside marquee

    // Shift+Click multi-select toggle
    ed.selected = null;
    ed.toggleSelectAt(6.5, 6.5);
    ed.toggleSelectAt(10.5, 6.5);
    expect(ed.selection).toHaveLength(2);
    ed.toggleSelectAt(6.5, 6.5); // removes first
    expect(ed.selection).toHaveLength(1);
    expect(ed.isSelected({ kind: "lamp", index: 1 })).toBe(true);

    // Marquee box selection picks both lamps + barrel, excluding distant spawn
    const boxed = ed.selectInBox(5, 5, 12, 10, false);
    expect(boxed).toHaveLength(3);
    expect(ed.isSelected({ kind: "spawn", index: 0 })).toBe(false);

    // Move entire multi-selection together by (+2, +3)
    expect(ed.moveSelectionBy(2, 3, false, true)).toBe(true);
    expect(ed.lamps[0]).toMatchObject({ x: 8.5, y: 9.5 });
    expect(ed.lamps[1]).toMatchObject({ x: 12.5, y: 9.5 });
    expect(ed.props[0]).toMatchObject({ x: 10.5, y: 11.5 });
    expect(ed.spawns[0]).toMatchObject({ x: 25.5, y: 18.5 }); // untouched

    // Undo restores all 3 positions in one step
    expect(ed.undo()).toBe(true);
    expect(ed.lamps[0]).toMatchObject({ x: 6.5, y: 6.5 });
    expect(ed.props[0]).toMatchObject({ x: 8.5, y: 8.5 });

    // Re-select and Delete all selected in one undoable step
    ed.selectInBox(5, 5, 12, 10, false);
    expect(ed.deleteSelected(true)).toBe(true);
    expect(ed.lamps).toHaveLength(0);
    expect(ed.props).toHaveLength(0);
    expect(ed.spawns).toHaveLength(1);
    expect(ed.selection).toHaveLength(0);

    expect(ed.undo()).toBe(true);
    expect(ed.lamps).toHaveLength(2);
    expect(ed.props).toHaveLength(1);
  });

  test("Copy, Paste, and Duplicate clamp cleanly inside map bounds with full Undo/Redo", () => {
    const ed = new EditorState(20, 16, "Clipboard Arena");
    ed.spawns = [];
    ed.lamps = [];
    ed.entities = [];

    ed.entityKind = "lantern";
    ed.placeEntity(18, 14);
    ed.entityKind = "quad";
    ed.placeEntity(17, 13);

    ed.selectInBox(16, 12, 19.5, 15.5, false);
    expect(ed.selection).toHaveLength(2);

    // Copy & Paste near right/bottom map edge -> clamped cleanly inside [0.25, w-0.25]
    expect(ed.copySelected()).toBe(2);
    const pasted = ed.pasteClipboard(5, 5, true);
    expect(pasted).toHaveLength(2);
    expect(ed.lamps).toHaveLength(2);
    expect(ed.entities.filter((e) => e.kind === "quad")).toHaveLength(2);
    for (const l of ed.lamps) {
      expect(l.x).toBeLessThanOrEqual(ed.w - 0.25);
      expect(l.y).toBeLessThanOrEqual(ed.h - 0.25);
    }

    // Undo removes pasted batch cleanly; Redo restores it
    expect(ed.undo()).toBe(true);
    expect(ed.lamps).toHaveLength(1);
    expect(ed.entities.filter((e) => e.kind === "quad")).toHaveLength(1);
    expect(ed.redo()).toBe(true);
    expect(ed.lamps).toHaveLength(2);

    // Re-select and duplicate immediately in one undoable step
    ed.selection = [{ kind: "lamp", index: 0 }, { kind: "entity", index: 0 }];
    const duped = ed.duplicateSelected(-3, -2, true);
    expect(duped).toHaveLength(2);
    expect(ed.lamps).toHaveLength(3);
    expect(ed.undo()).toBe(true);
    expect(ed.lamps).toHaveLength(2);
  });
});

describe("Scrim Hammer Expanded Placeables (Vehicles & Props/Cover) + JSON Map Schema v2", () => {
  test("places pickup, humvee, quad, sandbag, crate, awning, sign, vent, dome and round-trips through JSON v2", () => {
    const ed = new EditorState(32, 24, "Combined Arms Yard");

    ed.entityKind = "pickup";
    ed.entityAngle = Math.PI / 2;
    expect(ed.placeEntity(8, 8)).toBe(true);

    ed.entityKind = "humvee";
    ed.entityAngle = 0;
    expect(ed.placeEntity(16, 8)).toBe(true);

    ed.entityKind = "quad";
    ed.entityAngle = -Math.PI / 2;
    expect(ed.placeEntity(22, 8)).toBe(true);

    ed.entityKind = "sandbag";
    expect(ed.placeEntity(12, 12)).toBe(true);
    expect(ed.sampleTile(12, 12)).toMatchObject({ solid: SOLID.Low, wall: WALL.sandbag });

    ed.entityKind = "crate";
    expect(ed.placeEntity(13, 12)).toBe(true);
    expect(ed.sampleTile(13, 12)).toMatchObject({ solid: SOLID.Low, wall: WALL.crate });

    ed.entityKind = "sign";
    ed.entityLabel = "50";
    expect(ed.placeEntity(10, 15)).toBe(true);
    expect(ed.inspectSelected()).toMatchObject({ propKind: "sign", label: "50" });

    ed.entityKind = "awning";
    expect(ed.placeEntity(14, 15)).toBe(true);
    ed.entityKind = "vent";
    expect(ed.placeEntity(16, 15)).toBe(true);
    ed.entityKind = "dome";
    expect(ed.placeEntity(18, 15)).toBe(true);

    // Pick and inspect a placed vehicle
    const picked = ed.selectAt(16.5, 8.5);
    expect(picked?.kind).toBe("entity");
    expect(ed.inspectSelected()).toMatchObject({ title: "Vehicle · Humvee", entityKind: "humvee", canRotate: true });

    // Round-trip through JSON Map Schema v2 cleanly
    const json = JSON.stringify(ed.toJsonMap());
    const parsedDef = parseJsonMap(json);
    const reloaded = new EditorState();
    reloaded.loadFromMapDef(parsedDef);

    const vehicleKinds = reloaded.entities.map((e) => e.kind).sort();
    expect(vehicleKinds).toEqual(["humvee", "pickup", "quad"]);
    expect(reloaded.props.map((p) => p.prop).sort()).toEqual(["awning", "dome", "sign", "vent"]);
    expect(reloaded.props.find((p) => p.prop === "sign")?.label).toBe("50");
    expect(reloaded.sampleTile(12, 12)).toMatchObject({ solid: SOLID.Low, wall: WALL.sandbag });
    expect(reloaded.sampleTile(13, 12)).toMatchObject({ solid: SOLID.Low, wall: WALL.crate });
  });
});
