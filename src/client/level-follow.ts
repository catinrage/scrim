/**
 * The level as a match changes it (client/game.ts): the sim's own tiles — a broken wall is this sim's — rebuilt round
 * a changed tile in the renderer's copies, and whole after a restart put them back; and what the match can show, said
 * to the shaders as it comes to be shown (client/shader-needs.ts: a soldier spawned, a tile changed).
 */
import type { LevelTextures } from "../render/level-textures";
import type { SimView } from "../sim/view";
import type { ShaderNeeds } from "./shader-needs";

/** Follow `sim`'s tiles and soldiers for `textures` and `needs`: the listeners are the match's own sim's, and go with it. */
export function followLevel(sim: SimView, textures: LevelTextures, needs: ShaderNeeds): void {
  sim.events.on("spawn", (e) => needs.soldier(e.soldierId));
  let tiles = sim.map.version;
  sim.events.on("tile", (e) => {
    textures.markTile(e.tx, e.ty);
    needs.tile(e.tx, e.ty);
    tiles = sim.map.version;
  });
  sim.events.on("reset", () => {
    if (sim.map.version !== tiles) textures.markDirty();
    needs.tiles();
    tiles = sim.map.version;
  });
}
