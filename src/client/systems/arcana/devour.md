The consuming field's look supplies its finish time, turns and capture radius (`FieldLook.consume`).
`devour-fx.ts` snapshots visible draws near a consuming pull. An `entityEnd` with reason `devoured`, or a corpse
marked consumed, starts a short cosmetic spiral into the visible heart. The server still removes the object
immediately: an afterimage has no collision, inventory, damage or explosive payload.

Snapshots copy material parameters and rig buffers before the frame pool reuses them. `devour-draw.ts` transforms
models, corpse joints, armour and shadows together; `EntityDraw.visualScale` and `opacity` reach both the ordinary
body shader and its surface passes through `uVisual` (deltas from 1, so unset uniforms preserve ordinary drawing).
Only renderers marked `devourable` and fallen bodies contribute targets. Living players, hulls, drones and racks
do not. Lost sight, normal pickup, reset and round cleanup never leave a consumption trail; retained draws are capped.
