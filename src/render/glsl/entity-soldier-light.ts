/**
 * How the soldier is lit (bodyOutAt's arguments: entity-soldier-common.ts BodyLight), for the soldier's own program
 * (entity-soldier.ts, the whole soldier) and the bodies' lighting pass (body-light.ts, the soldier drawn in passes).
 * Requires SOLDIER_PRELUDE and SKIN_GLSL (palette, TEAM) before it.
 */
import { CROUCH } from "../../sim/stance";

export const SOLDIER_LIGHT = /* glsl */ `
// The crouch round: a crouched soldier's eyes are this much lower (sim/stance.ts), where its fog of war is judged.
#define CROUCH_EYE_DROP ${CROUCH.eyeDrop.toFixed(3)}

/**
 * Dress the soldier standing at \`base\` in its palette row for the light it is in: \`night\` (darkness()) and \`dim\` —
 * under a roof it is dim by day too (a covered tunnel is dark): the rim and the team colour's own glow grow there —;
 * how much of it smoke may hide (the local player: not all), its crouch.
 */
void soldierDress(vec2 base, out float night, out float dim) {
  night = darkness();
  dim = max(night, coveredAt(base) * SHADE_DIM);
  palette(uP[0].z, dim);
  gVeilFloor = uP[0].w > 0.5 ? VEIL_LOCAL : 0.0;
  gCrouch = uP[2].w;
}

/**
 * How the soldier dressed by soldierDress is lit: judged at its eyes, as the client's canSeeSoldier does (lower
 * crouched: a body drawn is never greyed); its rim a faint sheen on the silhouette by day, a team-tinted moonlit edge
 * at night; faded by its alpha.
 */
BodyLight soldierLight(vec2 base, float night, float dim) {
  BodyLight l;
  l.base = base;
  l.fogZ = EYE_H - CROUCH_EYE_DROP * gCrouch;
  l.rim = uP[2].x * (0.35 + 0.4 * dim);
  l.rimCol = mix(vec3(0.9, 0.88, 0.82), mix(vec3(0.45, 0.58, 0.95), TEAM * 2.0 + 0.1, 0.25), night);
  l.alpha = uP[1].y;
  return l;
}
`;
