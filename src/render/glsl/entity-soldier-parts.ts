/**
 * The soldier's kit, part by part (soldier track): the two team looks
 * (PLAN §5 "Look"), boots, the vest and its pouches, the pack, and the
 * headgear. Team 0, desert raiders: a dark earth-brown tunic and trousers, a
 * leather chest rig with a bandolier, a crimson shemagh wrapped round the
 * head with a tail hanging down the back, a crimson scarf over the shoulders
 * and down the back, a satchel. Team 1, the task force: slate fatigues, a
 * black plate carrier with mag pouches, a cobalt helmet with a night-vision
 * mount, cobalt shoulder patches and a cobalt ID panel on the assault pack.
 *
 * Readability (PLAN §10): from above at play zoom a soldier is ~30 px, so the
 * kit is dark (it must not melt into sand, a raider in khaki did) and the
 * team colour covers what the camera sees most — head, shoulders and back —
 * in hues far from the sand's orange: a blue-leaning crimson and a cobalt.
 */

export const SOLDIER_PARTS = /* glsl */ `
vec3 TEAM;
/** What the team colour gives off by itself (reflective ID cloth): a trace by day, more at night. */
vec3 TEAM_EMI;
vec3 CLOTH;
vec3 PANTS;
vec3 VEST;
vec3 STRAP;
vec3 BOOT;
vec3 GLOVE;
vec3 SKIN;
vec3 PACK;
bool RAIDER;

void palette(float team, float night) {
  RAIDER = team < 0.5;
  SKIN = vec3(0.36, 0.21, 0.14);
  if (RAIDER) {
    TEAM = vec3(0.62, 0.03, 0.07);
    CLOTH = vec3(0.12, 0.094, 0.062);
    PANTS = vec3(0.082, 0.072, 0.052);
    VEST = vec3(0.2, 0.11, 0.055);
    STRAP = vec3(0.12, 0.065, 0.035);
    BOOT = vec3(0.11, 0.075, 0.045);
    GLOVE = vec3(0.16, 0.11, 0.065);
    PACK = vec3(0.17, 0.12, 0.075);
  } else {
    TEAM = vec3(0.05, 0.19, 0.78);
    CLOTH = vec3(0.03, 0.034, 0.042);
    PANTS = vec3(0.026, 0.029, 0.036);
    VEST = vec3(0.035, 0.038, 0.042);
    STRAP = vec3(0.06, 0.065, 0.07);
    BOOT = vec3(0.04, 0.04, 0.045);
    GLOVE = vec3(0.045, 0.045, 0.05);
    PACK = vec3(0.06, 0.065, 0.07);
  }
  TEAM_EMI = TEAM * mix(0.025, 0.15, night);
}

/** Sky-facing parts high on the body see more light; legs under the torso less. */
float bodyAO(float z, float fallen) { return mix(mix(0.55, 1.0, smoothstep(0.05, 1.3, z)), 0.9, fallen); }

void boot(inout Surf s, vec3 ankle, float yaw, float px, float fallen) {
  vec3 f = yawFwd(yaw);
  vec3 heel = ankle + vec3(-f.xy * 0.05, -0.035);
  vec3 toe = ankle + vec3(f.xy * 0.13, -0.05);
  Hit b = tube(heel, toe, 0.056, 0.05, px);
  float lace = (1.0 - smoothstep(0.012, 0.02, abs(dot(b.q.xy, yawRight(yaw).xy)))) * step(0.2, b.s) * step(b.s, 0.75) * step(0.02, b.q.z);
  vec3 col = BOOT * (1.0 - 0.35 * lace) * bodyAO(b.z + 0.25, fallen);
  layHit(s, b, col, vec3(0.0), 0.35, 24.0);
}

/**
 * The vest over the torso ellipsoid, laid out for the view from above; q: the
 * hit on the unit sphere (x out of the chest, y right, z up the spine), so
 * |q.y| near 1 is a shoulder, q.x > 0 the chest side, q.x < 0 the back.
 */
vec3 vestColor(vec3 q, out float spec, out float team) {
  spec = 0.08;
  team = 0.0;
  float shoulder = smoothstep(0.58, 0.7, abs(q.y));
  float strap = 1.0 - smoothstep(0.05, 0.08, abs(abs(q.y) - 0.42));
  float frontEdge = smoothstep(0.62, 0.72, q.x) * (1.0 - shoulder);
  // Three pouch tops along the front edge, split by seams.
  float seam = 1.0 - smoothstep(0.02, 0.045, abs(fract(q.y * 2.4 + 0.5) - 0.5));
  if (RAIDER) {
    // Earth-brown tunic, a leather chest rig with a bandolier of brass rounds, a crimson
    // scarf over the shoulders and down the back.
    vec3 c = CLOTH * (0.85 + 0.15 * vnoise(q.yz * 18.0));
    c = mix(c, VEST, max(strap, frontEdge));
    c = mix(c, VEST * 1.5 * (1.0 - 0.5 * seam), frontEdge);
    float diag = abs(q.y * 0.8 - q.x * 0.6 + 0.05);
    float band = (1.0 - smoothstep(0.1, 0.13, diag)) * (1.0 - shoulder);
    float rounds = band * step(0.5, fract((q.y * 0.6 + q.x * 0.8) * 9.0)) * step(diag, 0.07);
    c = mix(c, STRAP, band);
    c = mix(c, vec3(0.72, 0.52, 0.2), rounds);
    float back = smoothstep(-0.15, -0.35, q.x);
    float fold = 0.8 + 0.3 * sin(atan(q.y, q.x) * 9.0 + q.z * 4.0);
    float scarf = max(shoulder, back);
    c = mix(c, TEAM * fold, scarf);
    spec = mix(0.06, 0.9, rounds * (1.0 - scarf));
    team = scarf;
    return c;
  }
  // Plate carrier over slate fatigues: padded shoulder straps, three mag pouches along the front edge.
  vec3 c = VEST * (0.9 + 0.2 * vnoise(q.yz * 30.0));
  c = mix(c, STRAP * 1.15, strap);
  c = mix(c, STRAP * 1.3 * (1.0 - 0.6 * seam), frontEdge);
  c = mix(c, CLOTH, shoulder);
  return c;
}

/** Straps of the pack over the shoulders. */
float packStraps(vec3 q) { return (1.0 - smoothstep(0.07, 0.11, abs(abs(q.y) - 0.5))) * smoothstep(0.35, 0.6, q.z) * step(q.x, 0.6); }

void pack(inout Surf s, vec3 chest, vec3 F, vec3 R, vec3 U, float px, float fallen) {
  if (RAIDER) {
    // A leather satchel low on the back, its flap buckled.
    Hit sat = ellipsoid(chest - F * 0.17 - U * 0.02, F, R, U, vec3(0.088, 0.155, 0.17), px);
    float flap = smoothstep(0.1, 0.2, sat.q.z) * step(-0.2, -sat.q.x);
    layHit(s, sat, mix(PACK, STRAP * 1.4, flap) * bodyAO(sat.z, fallen), vec3(0.0), 0.1, 12.0);
    return;
  }
  Hit p = ellipsoid(chest - F * 0.18 + U * 0.02, F, R, U, vec3(0.092, 0.175, 0.21), px);
  float zip = 1.0 - smoothstep(0.03, 0.06, abs(p.q.y) - 0.0) * 1.0;
  float panel = step(0.3, abs(p.q.y)) * step(p.q.z, 0.5);
  vec3 c = PACK * (1.0 + 0.4 * panel) * (0.9 + 0.2 * vnoise(p.q.yz * 20.0));
  c = mix(c, vec3(0.02), zip * 0.3 * step(-p.q.x, 0.9));
  // The ID panel on the flap, the team colour the camera sees on a soldier's back.
  float id = (1.0 - smoothstep(0.36, 0.44, abs(p.q.y))) * smoothstep(0.0, 0.12, p.q.z) * step(p.q.x, 0.2);
  c = mix(c, TEAM * (0.8 + 0.15 * vnoise(p.q.yz * 40.0)), id);
  layHit(s, p, c * bodyAO(p.z, fallen), TEAM_EMI * id, 0.08, 12.0);
}

/**
 * Headgear. Raiders: a shemagh wound round the head (bands of folds, a dark
 * check) with its tail down the back. Task force: a helmet with a
 * night-vision mount and side rails. fh / rh / uh: the head's axes.
 */
void headgear(inout Surf s, vec3 head, vec3 fh, vec3 rh, vec3 uh, float bob, float time, float seed, float px) {
  float k = 1.0 + bob;
  if (RAIDER) {
    // The tail hangs down the back of the neck (from above: a fold behind the head, not a spike).
    Hit tail = tube(head - fh * 0.09 - uh * 0.05, head - fh * 0.13 - uh * 0.26 + rh * (0.025 * sin(time * 2.1 + seed * 6.0)), 0.04, 0.03, px);
    layHit(s, tail, TEAM * 0.62, TEAM_EMI * 0.6, 0.05, 10.0);
    Hit w = ellipsoid(head + uh * 0.02, fh, rh, uh, vec3(0.13, 0.121, 0.106) * k, px);
    // Cloth wound round and round: folds running at a slant, a knot at the back.
    float wind = w.q.z * 3.2 + atan(w.q.y, w.q.x) * 0.32;
    float fold = sin(wind * TAU);
    float knot = smoothstep(-0.6, -0.85, w.q.x) * smoothstep(0.5, 0.1, abs(w.q.y));
    vec3 c = TEAM * (0.86 + 0.16 * fold) * (1.0 - 0.2 * knot);
    vec3 n = normalize(w.n + uh * cos(wind * TAU) * 0.25 * (1.0 - knot));
    lay(s, w.a, w.z, n, c, TEAM_EMI, 0.15, 12.0);
    // The eyes' slit where the wrap leaves the face open.
    float slit = step(0.6, w.q.x) * (1.0 - smoothstep(0.08, 0.14, abs(w.q.z + 0.05)));
    lay(s, w.a * slit, w.z + 0.001, w.n, SKIN * 0.6, vec3(0.0), 0.2, 20.0);
    return;
  }
  Hit h = ellipsoid(head + uh * 0.03, fh, rh, uh, vec3(0.136, 0.125, 0.112) * k, px);
  float rim = smoothstep(-0.05, -0.25, h.q.z);
  float rail = (1.0 - smoothstep(0.05, 0.09, abs(h.q.z + 0.05))) * step(0.75, abs(h.q.y));
  vec3 c = TEAM * (0.85 + 0.25 * vnoise(h.q.xy * 12.0));
  c = mix(c, TEAM * 0.45, rim);
  c = mix(c, vec3(0.03), rail);
  layHit(s, h, c, TEAM_EMI * (1.0 - rail) * (1.0 - 0.5 * rim), 0.35, 28.0);
  // Night-vision mount on the brow.
  Hit mount = ellipsoid(head + fh * 0.115 + uh * 0.065, fh, rh, uh, vec3(0.03, 0.036, 0.026) * k, px);
  layHit(s, mount, vec3(0.03), vec3(0.0), 0.7, 50.0);
}
`;
