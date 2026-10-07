/**
 * A skin drawn from above as a small SVG (the settings menu's Kit): the pack,
 * the torso and what is worn over it, the shoulders in the team's colour, the
 * arms on a rifle, and the headgear — the silhouettes the soldier shader
 * draws, in the skin's own colours (client/rig/skins.ts) and its team look's
 * (client/looks/team-looks.ts: the team colour, the sleeves' shade). It faces
 * right, as a soldier aiming east. Pure: markup from data (numbers and fixed
 * names only).
 */
import type { TeamLook } from "../client/looks/team-looks";
import { HEAD, PACK, TORSO, type Rgb, type SkinLook } from "../client/rig/skins";

/** How much light a swatch shows the albedo in (the menu is dark; the game's sun is bright). */
const EXPOSURE = 2.2;

const channel = (v: number): number => {
  const c = Math.min(1, Math.max(0, v));
  const s = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(s * 255);
};

/** A linear albedo as a CSS colour, roughly as it shows lit (exposed, then sRGB). */
export function swatch(c: Rgb, exposure = EXPOSURE): string {
  return `#${[c[0], c[1], c[2]].map((v) => channel(v * exposure).toString(16).padStart(2, "0")).join("")}`;
}

const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const f = (v: number): string => String(Math.round(v * 100) / 100);
const ellipse = (x: number, y: number, rx: number, ry: number, fill: string, extra = ""): string =>
  `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(ry)}" fill="${fill}"${extra}/>`;
const circle = (x: number, y: number, r: number, fill: string, extra = ""): string => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}"${extra}/>`;
const line = (x0: number, y0: number, x1: number, y1: number, stroke: string, width: number): string =>
  `<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="${stroke}" stroke-width="${f(width)}" stroke-linecap="round"/>`;

/** The pack, behind the torso (x < 0). */
function pack(look: SkinLook, team: Rgb): string {
  const p = swatch(look.packColor);
  switch (look.pack) {
    case PACK.Satchel:
      return ellipse(-11, 1, 5.5, 9.5, p);
    case PACK.Assault:
      return ellipse(-12, 0, 6.5, 12, p) + ellipse(-14, 0, 3, 7, swatch(team));
    case PACK.Bedroll:
      return ellipse(-11, 0, 5.5, 9.5, p) + line(-13, -15, -13, 15, swatch(look.gear), 6.5);
    case PACK.Ruck:
      return ellipse(-13.5, 0, 7.5, 13, p) + line(-15, -11, -15, 11, swatch(look.torso === TORSO.Parka ? look.camoB : shade(look.vest, 1.2)), 5.5);
    default:
      return "";
  }
}

/** The torso from above and what is worn over it. */
function torso(look: SkinLook, team: Rgb): string {
  const id = `kit-torso-${look.id}`;
  const rx = 12 * (look.torsoSize[0] / 0.17);
  const ry = 18 * (look.torsoSize[1] / 0.26);
  const cloth = swatch(look.cloth);
  const vest = swatch(look.vest);
  const strap = swatch(look.strap);
  const t = swatch(team);
  const base = ellipse(0, 0, rx, ry, cloth);
  const clip = `<clipPath id="${id}"><ellipse cx="0" cy="0" rx="${f(rx)}" ry="${f(ry)}"/></clipPath>`;
  const inside = (body: string) => `${clip}<g clip-path="url(#${id})">${body}</g>`;
  const camo = (a: Rgb, b: Rgb) =>
    inside(ellipse(-5, -8, 4, 2.2, swatch(a)) + ellipse(4, 7, 4.5, 2, swatch(a)) + ellipse(-2, 3, 3, 1.6, swatch(b)) + ellipse(6, -6, 3, 1.8, swatch(b)) + ellipse(-8, 9, 2.5, 1.5, swatch(b)));
  switch (look.torso) {
    case TORSO.Bandolier:
      return base + inside(`<rect x="${f(-rx)}" y="${f(-ry)}" width="${f(rx - 3)}" height="${f(ry * 2)}" fill="${t}"/>`) + line(9, -10, -2, 12, strap, 3.2) + line(8, -8, -1, 10, "#b8903f", 1.1);
    case TORSO.Hoodie:
      return base + inside(ellipse(0, -ry, rx, 5, t) + ellipse(0, ry, rx, 5, t) + line(-rx, 0, -3, 0, t, 3)) + line(9, -2, 11, -2, strap, 0.9) + line(9, 2, 11, 2, strap, 0.9);
    case TORSO.ChestRig:
      return base + camo(look.camoA, look.camoB) + inside(`<rect x="5" y="-11" width="8" height="22" fill="${vest}"/>` + line(-12, -12, -2, 12, strap, 2) + line(-12, 12, -2, -12, strap, 2) + ellipse(0, -ry, rx, 4, t) + ellipse(0, ry, rx, 4, t));
    case TORSO.TanCarrier:
      return base + inside(`<rect x="${f(-rx)}" y="-12" width="${f(rx * 2)}" height="24" fill="${vest}"/>` + ellipse(-9, 0, 2.5, 3.5, t)) + circle(1, 0, 4.2, cloth);
    case TORSO.Heavy:
      return ellipse(0, 0, rx, ry, vest) + inside(`<rect x="${f(-rx)}" y="-11" width="${f(rx - 1)}" height="22" fill="${t}"/>` + `<rect x="7" y="-11" width="7" height="22" fill="${strap}"/>`);
    case TORSO.Parka:
    case TORSO.LightRig:
      return base + camo(look.camoA, look.camoB) + inside(`<rect x="6" y="-10" width="8" height="20" fill="${vest}"/>`);
    case TORSO.Sneak:
      // A close knit, the sling across it stitched in the crew's colour.
      return base + inside(line(-10, -14, 8, 14, strap, 3.4) + line(-9, -14.6, 9, 13.4, t, 0.7));
    case TORSO.Jacket:
      // The reflective braces over the shoulders, the pale panel across the back.
      return base + inside(line(-rx, -9.5, rx, -9.5, t, 3) + line(-rx, 9.5, rx, 9.5, t, 3) + `<rect x="${f(-rx)}" y="-6" width="${f(rx - 3)}" height="12" fill="${swatch(look.gear)}"/>`);
    default:
      return ellipse(0, 0, rx, ry, vest) + inside(`<rect x="8" y="-11" width="6" height="22" fill="${strap}"/>`);
  }
}

/** The headgear from above (the head at (2, 0)). */
function head(look: SkinLook, team: Rgb): string {
  const t = swatch(team);
  const dark = swatch(shade(team, 0.6));
  const gear = swatch(look.gear);
  switch (look.head) {
    case HEAD.Shemagh:
      return ellipse(-6, 0, 5.5, 3.5, dark) + circle(2, 0, 8.5, t) + `<path d="M -3 -5 Q 2 -1 7 -5 M -4 1 Q 2 5 8 1" stroke="${dark}" stroke-width="1" fill="none"/>`;
    case HEAD.Hood:
      return ellipse(-8, 0, 8, 7, dark) + circle(2, 0, 9.5, t) + `<path d="M 9 -4 A 4.5 4.5 0 0 1 9 4" stroke="${swatch(look.face)}" stroke-width="2.4" fill="none"/>`;
    case HEAD.Headwrap:
      return line(-4, 0, -13, -5, t, 2.6) + line(-4, 0, -12, 5, dark, 2.4) + circle(2, 0, 7.3, t);
    case HEAD.Cap:
      return ellipse(8.5, 0, 6, 6.5, dark) + circle(2, 0, 7.4, t) + circle(2, 0, 1.2, dark);
    case HEAD.Visor:
      return circle(2, 0, 10, t) + `<path d="M 5 -8.5 A 10 10 0 0 1 5 8.5 L 2.5 6 A 7 7 0 0 0 2.5 -6 Z" fill="#101318"/>`;
    case HEAD.FurHood:
      return circle(1, 0, 10, t) + `<path d="M 6 -8 A 9.5 9.5 0 0 1 6 8" stroke="${gear}" stroke-width="4.2" fill="none" stroke-linecap="round"/>`;
    case HEAD.Boonie:
      return circle(2, 0, 12.5, gear, ` stroke="${t}" stroke-width="1.6"`) + circle(2, 0, 7, t);
    case HEAD.Balaclava:
      // A black knit, a band round it in the crew's colour (no head torch: the light is the shoulder's).
      return circle(2, 0, 7, swatch(look.face)) + circle(2, 0, 5.4, "none", ` stroke="${t}" stroke-width="1.1"`);
    case HEAD.Peak:
      // The flat crown piped in the firm's colour, the visor out ahead — its edge bound in the same braid —, the badge.
      return ellipse(10.5, 0, 5, 6.8, "#0b0c0f", ` stroke="${t}" stroke-width="0.9"`) + circle(2, 0, 8.6, swatch(look.vest), ` stroke="${t}" stroke-width="1.2"`) + circle(7, 0, 1.3, "#c9c4ad");
    default:
      return circle(2, 0, 9, t, ` stroke="${swatch(shade(team, 0.45))}" stroke-width="1.4"`) + `<rect x="9" y="-2" width="3.5" height="4" rx="1" fill="#15171a"/>`;
  }
}

/** The kit's top-down figure on its team (an inline SVG, 48 × 48 view units, facing right). */
export function kitFigure(look: SkinLook, team: TeamLook): string {
  const tc = team.color;
  const sleeve = swatch(look.cloth, EXPOSURE * team.sleeve);
  const forearm = look.rolled ? swatch([0.32, 0.19, 0.126]) : sleeve;
  const glove = swatch(look.glove);
  const pad = look.torso === TORSO.Heavy ? 6.5 : 5;
  const arms =
    line(0, -16, 9, -6, sleeve, 4.6) + line(9, -6, 15, 1, forearm, 4) + line(0, 16, 5, 9, sleeve, 4.6) + line(5, 9, 9, 4, forearm, 4) + circle(15, 1, 2.2, glove) + circle(9, 4, 2.2, glove);
  const gun = line(4, 4, 33, 1, "#1b1d20", 2.6) + line(8, 3.6, 14, 3, "#6b5a3c", 3);
  const shoulders = [-1, 1].map((side) => circle(0, 17 * side, pad, swatch(tc))).join("");
  const body = pack(look, tc) + torso(look, tc) + shoulders + gun + arms + head(look, tc);
  return `<svg class="kit-figure" viewBox="-24 -24 48 48" aria-hidden="true" focusable="false">${body}</svg>`;
}

/** The swatches shown beside a kit: its top, its vest or rig, its trousers, its pack or camo. */
export function kitSwatches(look: SkinLook): string[] {
  const fourth = look.camo !== 0 ? look.camoA : look.pack !== PACK.None ? look.packColor : look.boot;
  return [look.cloth, look.vest, look.pants, fourth].map((c) => swatch(c));
}
