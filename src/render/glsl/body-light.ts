/**
 * The bodies' lighting pass (load performance): a body drawn in passes (render/body-scratch.ts) — the soldier
 * (entity-soldier.ts SOLDIER_PASS_STARTS) and a model (entity-model.ts MODEL_SURFACE_FS) — lays its parts into the
 * body scratch, and this program, its own program (the entity shader), lights what they left there: bodyOutAt
 * (entity-soldier-common.ts) with the arguments the body's whole program lights it with (soldierLight, modelLight),
 * picked by the kind the scratch holds. One program for all of them, so FXC (ANGLE's D3D compiler, whose time grows
 * nearly with the square of a program's size) compiles the lighting once for every body, not once in each.
 */
import { BODY_SCRATCH_IN } from "./body-scratch";
import { SOLDIER_PRELUDE } from "./entity-soldier-common";
import { SOLDIER_LIGHT } from "./entity-soldier-light";
import { SKIN_GLSL } from "./entity-soldier-skins";
import { MODEL_LIGHT } from "./entity-model";
import { MODEL_DEFS } from "./model-defs";

export const BODY_LIGHT_FS = /* glsl */ `${SOLDIER_PRELUDE}
${SKIN_GLSL}
${MODEL_DEFS}
${SOLDIER_LIGHT}
${MODEL_LIGHT}
${BODY_SCRATCH_IN}

void main() {
  setupRay();
  Surf s = surfIn();
  BodyLight l;
  if (gBodyKind == BODY_SOLDIER) {
    setupBody();
    vec2 base = uP[0].xy;
    float night;
    float dim;
    soldierDress(base, night, dim);
    l = soldierLight(base, night, dim);
  } else {
    modelSpace();
    l = modelLight(modelLegacy(int(uP[1].x + 0.5)));
  }
  // Lit once (one call site).
  bodyLit(s, l);
}
`;
