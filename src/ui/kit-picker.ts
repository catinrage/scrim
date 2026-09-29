/**
 * The settings menu's Kit: the look the player wears on each team (like
 * Counter-Strike's agents) — a row per team look whose kit the player picks
 * (client/looks/team-looks.ts: its `pick` field; the raiders' and the task
 * force's), four faction skins a team, each shown as a card — its top-down
 * figure in its own colours (kit-figure.ts), its name and swatches, its
 * description on hover. A pick is applied at once (the Game dresses the
 * player: `pickedSkin`) and remembered (ui/prefs.ts). The rows are segmented
 * choices, so ← / → (and the d-pad) move along them.
 */
import { TEAM_LOOKS, type KitPick } from "../client/looks/team-looks";
import type { SandboxSettings } from "../client/settings";
import { TEAMS } from "../sim/content";
import { el, escapeHtml, fromHtml } from "./dom";
import type { Control } from "./form";
import { kitFigure, kitSwatches } from "./kit-figure";

/** The Kit control, bound to `settings` (skinRaiders, skinTaskForce); `changed` applies and remembers a pick. */
export function kitPicker(settings: SandboxSettings, changed: () => void): Control {
  const node = el("div", "kit");
  node.dataset.control = "kit";
  const buttons: { key: KitPick; id: string; node: HTMLButtonElement }[] = [];
  for (const team of TEAM_LOOKS.all) {
    const key = team.pick;
    if (!key) continue;
    const t = { key, label: TEAMS.get(team.id).name };
    const row = el("div", "kit-team");
    row.style.setProperty("--team", team.css);
    row.append(el("span", "kit-team-name", t.label));
    const options = el("div", "segmented kit-options");
    options.setAttribute("role", "radiogroup");
    options.setAttribute("aria-label", `${t.label} kit`);
    for (const look of team.skins) {
      const swatches = kitSwatches(look)
        .map((c) => `<i style="background:${c}"></i>`)
        .join("");
      const b = fromHtml(
        `<button class="segment kit-option" type="button" role="radio" title="${escapeHtml(look.note)}">${kitFigure(look, team)}<span class="kit-name">${escapeHtml(look.name)}</span><span class="kit-swatches">${swatches}</span></button>`,
      ) as HTMLButtonElement;
      b.dataset.control = `kit-${look.id}`;
      b.addEventListener("click", () => {
        settings[t.key] = look.id;
        sync();
        changed();
      });
      options.append(b);
      buttons.push({ key: t.key, id: look.id, node: b });
    }
    row.append(options);
    node.append(row);
  }
  node.append(el("span", "field-note", "What you wear on each side: the raiders' crimson and the task force's cobalt stay on every kit."));
  const sync = () => {
    for (const b of buttons) {
      const on = settings[b.key] === b.id;
      b.node.classList.toggle("is-on", on);
      b.node.setAttribute("aria-checked", String(on));
    }
  };
  sync();
  return { node, key: "kit", sync };
}
