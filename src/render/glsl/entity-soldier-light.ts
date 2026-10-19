/**
 * How the soldier is lit (bodyOutAt's arguments: entity-soldier-common.ts BodyLight), for the soldier's own program
 * (entity-soldier.ts, the whole soldier) and the bodies' lighting pass (body-light.ts, the soldier drawn in passes).
 * Requires SOLDIER_PRELUDE and SKIN_GLSL (palette, TEAM) before it.
 *
 * At night a soldier is lit by the world's light like everything else: nothing of it glows. Its team colour's own
 * emission and its rim were raised in the dark to keep it readable, and with a low moon that made two glowing
 * figures on black ground; now the night raises neither. What is left of each is the day's — a trace, a sheen —, the
 * rim in the moon's colour and as faint as the moon is drawn; and a marked body (the local player's own, a friend's:
 * uP[0].w, client/rig/draw.ts MARK) keeps that trace and a faint edge in its team's colour, so its side can find it.
 * By day, and in the shade of a roof by day, everything is as it was.
 */
import { CROUCH } from "../../sim/stance";

export const SOLDIER_LIGHT = /* glsl */ `
// The crouch round: a crouched soldier's eyes are this much lower (sim/stance.ts), where its fog of war is judged.
#define CROUCH_EYE_DROP ${CROUCH.eyeDrop.toFixed(3)}
// A marked body's faint edge at night, in its team's colour (× the rim).
#define MARK_EDGE 0.4
// The rim at night is the moon's: as strong as the moon is drawn — all of it from a full moon's luminance (1 / this) up.
#define MOON_FULL 14.0

/** Whose body it is (uP[0].w, client/rig/draw.ts MARK): 0 anyone's, 1 a marked one (the local player's, a friend's). */
float gMark = 0.0;

/**
 * Dress the soldier standing at \`base\` in its palette row for the light it is in: \`night\` (darkness()) and \`dim\` —
 * the shade of a roof over it by day (a covered tunnel is dark by day too: the rim and the team colour's own trace
 * grow there; 0 in the open, and at night) —; how much of it smoke may hide (the local player: not all), its crouch.
 * The night raises nothing: of the trace its team colour gives off by day a marked body keeps all, anyone else none.
 */
void soldierDress(vec2 base, out float night, out float dim) {
  night = darkness();
  // (All of the night from a full moon's up: darkness() is a little short of 1 under one.)
  float dark = min(1.0, night * 1.15);
  dim = coveredAt(base) * SHADE_DIM * (1.0 - dark);
  gMark = step(0.5, uP[0].w);
  palette(uP[0].z, dim, 1.0 - dark * (1.0 - gMark));
  gVeilFloor = abs(uP[0].w - 1.0) < 0.5 ? VEIL_LOCAL : 0.0;
  gCrouch = uP[2].w;
}

/**
 * How the soldier dressed by soldierDress is lit: judged at its eyes, as the client's canSeeSoldier does (lower
 * crouched: a body drawn is never greyed); its rim a faint sheen on the silhouette by day, and no stronger at night:
 * the moon's colour, as faint as the moon is drawn (under a sliver of moon: next to nothing) — beside it, on a marked
 * body, a faint edge in its team's colour; faded by its alpha.
 */
BodyLight soldierLight(vec2 base, float night, float dim) {
  BodyLight l;
  l.base = base;
  l.fogZ = EYE_H - CROUCH_EYE_DROP * gCrouch;
  l.rim = uP[2].x * (0.35 + 0.4 * dim);
  float moon = min(1.0, dot(uSunCol.rgb, vec3(0.3, 0.5, 0.2)) * MOON_FULL);
  l.rimCol = mix(vec3(0.9, 0.88, 0.82), vec3(0.45, 0.58, 0.95) * moon + (TEAM * 2.0 + 0.1) * (gMark * MARK_EDGE), night);
  l.alpha = uP[1].y * (1.0 + uVisual.y);
  // A cloak over it (an armour's: uExtra[8].w, client/rig/armour-draw.ts — negative: seen by its wearer) and the ground
  // it shows: bodyOutAt thins it.
  gCloak = clamp(abs(uExtra[8].w), 0.0, 1.0);
  gCloakOwn = step(uExtra[8].w, -0.001);
  gGround = vec3(uExtra[9].w, uExtra[10].w, uExtra[11].w);
  return l;
}
`;
