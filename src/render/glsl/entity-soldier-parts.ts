/**
 * The soldier's kit, part by part (soldier track): the two team looks
 * (PLAN §5 "Look"), boots, the vest and its pouches, the pack, and the
 * headgear. Team 0, desert raiders: khaki tunic, a leather chest rig with a
 * bandolier, a crimson shemagh wrapped round the head with a tail hanging
 * down the back, crimson cloth on the shoulders, a bedroll. Team 1, the task
 * force: slate fatigues, a black plate carrier with mag pouches, a cobalt
 * helmet with a night-vision mount, cobalt shoulder patches, an assault pack.
 * Team colour sits on the headgear and the shoulders, the parts that read
 * from above at play zoom.
 */

export const SOLDIER_PARTS = /* glsl */ `
vec3 TEAM;
vec3 CLOTH;
vec3 PANTS;
vec3 VEST;
vec3 STRAP;
vec3 BOOT;
vec3 GLOVE;
vec3 SKIN;
vec3 PACK;
bool RAIDER;

void palette(float team) {
  RAIDER = team < 0.5;
  SKIN = vec3(0.42, 0.25, 0.16);
  if (RAIDER) {
    TEAM = vec3(0.58, 0.055, 0.04);
    CLOTH = vec3(0.4, 0.33, 0.22);
    PANTS = vec3(0.24, 0.22, 0.15);
    VEST = vec3(0.26, 0.15, 0.08);
    STRAP = vec3(0.18, 0.1, 0.05);
    BOOT = vec3(0.34, 0.25, 0.15);
    GLOVE = vec3(0.3, 0.22, 0.13);
    PACK = vec3(0.35, 0.3, 0.22);
  } else {
    TEAM = vec3(0.045, 0.15, 0.62);
    CLOTH = vec3(0.12, 0.14, 0.17);
    PANTS = vec3(0.1, 0.115, 0.14);
    VEST = vec3(0.035, 0.038, 0.042);
    STRAP = vec3(0.06, 0.065, 0.07);
    BOOT = vec3(0.04, 0.04, 0.045);
    GLOVE = vec3(0.045, 0.045, 0.05);
    PACK = vec3(0.06, 0.065, 0.07);
  }
}

/** Sky-facing parts high on the body see more light; legs under the torso less. */
float bodyAO(float z, float fallen) { return mix(mix(0.55, 1.0, smoothstep(0.05, 1.3, z)), 0.9, fallen); }

void boot(inout Surf s, vec3 ankle, float yaw, float px, float fallen) {
  vec3 f = yawFwd(yaw);
  vec3 heel = ankle + vec3(-f.xy * 0.05, -0.035);
  vec3 toe = ankle + vec3(f.xy * 0.13, -0.05);
  Hit b = tube(heel, toe, 0.052, 0.046, px);
  float lace = (1.0 - smoothstep(0.012, 0.02, abs(dot(b.q.xy, yawRight(yaw).xy)))) * step(0.2, b.s) * step(b.s, 0.75) * step(0.02, b.q.z);
  vec3 col = BOOT * (1.0 - 0.35 * lace) * bodyAO(b.z + 0.25, fallen);
  layHit(s, b, col, vec3(0.0), 0.35, 24.0);
}

/**
 * The vest over the torso ellipsoid; q: the hit on the unit sphere (x out of
 * the chest, y right, z up the spine).
 */
vec3 vestColor(vec3 q, out float spec) {
  spec = 0.25;
  float front = smoothstep(0.35, 0.55, q.x);
  float side = 1.0 - smoothstep(0.55, 0.8, abs(q.y));
  if (RAIDER) {
    // Tunic under a leather chest rig: a bandolier from the left shoulder to the right hip, with brass
    // rounds; a crimson scarf draped over the shoulders and down the back.
    vec3 c = CLOTH * (0.85 + 0.15 * vnoise(q.yz * 18.0));
    float scarf = max(smoothstep(0.5, 0.62, q.z), smoothstep(-0.1, -0.3, q.x) * smoothstep(-0.2, 0.1, q.z));
    float fringe = step(0.5, fract(atan(q.y, q.x) * 9.0)) * (1.0 - smoothstep(0.0, 0.08, abs(q.z - 0.5)));
    scarf = clamp(scarf - fringe * 0.6, 0.0, 1.0);
    float rig = front * side * step(q.z, 0.55);
    c = mix(c, VEST, rig);
    float band = 1.0 - smoothstep(0.1, 0.14, abs(q.y + q.z * 0.8 - 0.05));
    c = mix(c, STRAP, band);
    float rounds = band * step(0.5, fract(q.z * 9.0)) * step(abs(q.y + q.z * 0.8 - 0.05), 0.07);
    c = mix(c, vec3(0.7, 0.5, 0.18), rounds);
    c = mix(c, TEAM * (0.8 + 0.3 * sin(atan(q.y, q.x) * 7.0)), scarf);
    spec = mix(0.2, 0.9, rounds * (1.0 - scarf));
    return c;
  }
  // Plate carrier: plates front and back, a cummerbund round the sides, three mag pouches on the front.
  vec3 c = VEST * (0.9 + 0.2 * vnoise(q.yz * 30.0));
  float cummer = smoothstep(0.7, 0.85, abs(q.y)) * step(q.z, 0.3);
  c = mix(c, STRAP * 1.3, cummer);
  float pouches = front * step(-0.55, q.y) * step(q.y, 0.55) * step(-0.25, q.z) * step(q.z, 0.35);
  float seam = 1.0 - smoothstep(0.02, 0.05, abs(fract(q.y * 2.7 + 0.5) - 0.5));
  c = mix(c, STRAP * 1.6 * (1.0 - 0.6 * seam), pouches);
  float flap = pouches * smoothstep(0.24, 0.3, q.z);
  c = mix(c, vec3(0.1), flap * 0.5);
  return c;
}

/** Straps of the pack over the shoulders. */
float packStraps(vec3 q) { return (1.0 - smoothstep(0.07, 0.11, abs(abs(q.y) - 0.5))) * smoothstep(0.35, 0.6, q.z) * step(q.x, 0.6); }

void pack(inout Surf s, vec3 chest, vec3 F, vec3 R, vec3 U, float px, float fallen) {
  if (RAIDER) {
    // A leather satchel low on the back, its flap buckled.
    Hit sat = ellipsoid(chest - F * 0.16 - U * 0.02, F, R, U, vec3(0.075, 0.13, 0.15), px);
    float flap = smoothstep(0.1, 0.2, sat.q.z) * step(-0.2, -sat.q.x);
    layHit(s, sat, mix(PACK, STRAP * 1.4, flap) * bodyAO(sat.z, fallen), vec3(0.0), 0.3, 16.0);
    return;
  }
  Hit p = ellipsoid(chest - F * 0.16 + U * 0.02, F, R, U, vec3(0.08, 0.15, 0.2), px);
  float zip = 1.0 - smoothstep(0.03, 0.06, abs(p.q.y) - 0.0) * 1.0;
  float panel = step(0.3, abs(p.q.y)) * step(p.q.z, 0.5);
  vec3 c = PACK * (1.0 + 0.4 * panel) * (0.9 + 0.2 * vnoise(p.q.yz * 20.0));
  layHit(s, p, mix(c, vec3(0.02), zip * 0.3 * step(-p.q.x, 0.9)) * bodyAO(p.z, fallen), vec3(0.0), 0.2, 16.0);
}

/**
 * Headgear. Raiders: a shemagh wound round the head (bands of folds, a dark
 * check) with its tail down the back. Task force: a helmet with a
 * night-vision mount and side rails. fh / rh / uh: the head's axes.
 */
void headgear(inout Surf s, vec3 head, vec3 fh, vec3 rh, vec3 uh, float bob, float time, float seed, float px) {
  float k = 1.0 + bob;
  if (RAIDER) {
    Hit tail = tube(head - fh * 0.1 - uh * 0.02, head - fh * 0.2 - uh * 0.2 + rh * (0.03 * sin(time * 2.1 + seed * 6.0)), 0.045, 0.028, px);
    layHit(s, tail, TEAM * 0.8, vec3(0.0), 0.1, 10.0);
    Hit w = ellipsoid(head + uh * 0.02, fh, rh, uh, vec3(0.112, 0.104, 0.092) * k, px);
    float wind = atan(w.q.y, w.q.x) * 1.2 + w.q.z * 5.0;
    float fold = sin(wind * 3.0) * 0.5 + 0.5;
    float check = step(0.5, fract(w.q.x * 7.0 + w.q.z * 3.0)) * step(0.5, fract(w.q.y * 7.0 - w.q.z * 3.0));
    vec3 c = TEAM * (0.72 + 0.4 * fold) * (1.0 - 0.3 * check);
    vec3 n = normalize(w.n + (rh * cos(wind * 3.0) * 0.25));
    lay(s, w.a, w.z, n, c, vec3(0.0), 0.15, 12.0);
    // The eyes' slit where the wrap leaves the face open.
    float slit = step(0.6, w.q.x) * (1.0 - smoothstep(0.08, 0.14, abs(w.q.z + 0.05)));
    lay(s, w.a * slit, w.z + 0.001, w.n, SKIN * 0.6, vec3(0.0), 0.2, 20.0);
    return;
  }
  Hit h = ellipsoid(head + uh * 0.03, fh, rh, uh, vec3(0.118, 0.108, 0.098) * k, px);
  float rim = smoothstep(-0.05, -0.25, h.q.z);
  float rail = (1.0 - smoothstep(0.05, 0.09, abs(h.q.z + 0.05))) * step(0.75, abs(h.q.y));
  vec3 c = TEAM * (0.85 + 0.25 * vnoise(h.q.xy * 12.0));
  c = mix(c, TEAM * 0.45, rim);
  c = mix(c, vec3(0.03), rail);
  layHit(s, h, c, vec3(0.0), 0.35, 28.0);
  // Night-vision mount on the brow.
  Hit mount = ellipsoid(head + fh * 0.105 + uh * 0.06, fh, rh, uh, vec3(0.03, 0.036, 0.026) * k, px);
  layHit(s, mount, vec3(0.03), vec3(0.0), 0.7, 50.0);
}
`;
