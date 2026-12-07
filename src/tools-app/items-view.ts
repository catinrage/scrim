/** Visual custom-item row renderer extracted from `DataTab` (`src/tools-app/data-tab.ts`). */
import { CUSTOM_SOUND_RECIPES } from "../packages/items";

export interface CustomItemFormRow {
  id: string;
  base: string;
  name: string;
  look?: string;
  damage?: number;
  fireRate?: number;
  magSize?: number;
  spread?: number;
  range?: number;
  weight?: number;
  tint?: string;
  sound?: string;
}

export interface ItemRowRenderHelpers {
  readonly el: <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => HTMLElementTagNameMap[K];
  readonly numField: (placeholder: string, min: number, max: number, step: number, val?: number) => HTMLInputElement;
  readonly labeled: (label: string, control: HTMLElement) => HTMLElement;
  readonly optNum: (raw: string) => number | undefined;
  readonly onRemove: (index: number) => void;
  readonly onChange: () => void;
}

export function renderCustomItemRows(
  host: HTMLElement,
  items: readonly CustomItemFormRow[],
  h: ItemRowRenderHelpers,
): void {
  host.replaceChildren();
  if (items.length === 0) {
    host.append(
      h.el("p", "st-empty-note", "No custom items yet. Pick a base weapon above to clone & tune damage, fire rate, magazine, tint, and sound recipe."),
    );
    return;
  }
  for (let i = 0; i < items.length; i++) {
    const it = items[i]!;
    const card = h.el("div", "st-override-row");
    const head = h.el("div", "st-override-head");
    head.append(h.el("span", "st-override-name", `${it.name || it.id} (${it.id}) · base: ${it.base}`));
    const del = h.el("button", "ed-btn ed-btn--danger ed-btn--compact", "Remove");
    del.type = "button";
    del.addEventListener("click", () => h.onRemove(i));
    head.append(del);

    const idInp = h.el("input", "st-input");
    idInp.type = "text";
    idInp.maxLength = 48;
    idInp.value = it.id;

    const nameInp = h.el("input", "st-input");
    nameInp.type = "text";
    nameInp.maxLength = 48;
    nameInp.value = it.name;

    const soundSel = h.el("select", "st-select");
    for (const r of CUSTOM_SOUND_RECIPES) {
      const opt = h.el("option", "", r);
      opt.value = r;
      opt.selected = (it.sound ?? "default") === r;
      soundSel.append(opt);
    }

    const dmg = h.numField("base", 0, 5000, 1, it.damage);
    const rpm = h.numField("base", 1, 3000, 10, it.fireRate);
    const mag = h.numField("base", 1, 1000, 1, it.magSize);
    const spr = h.numField("base", 0, 0.5, 0.005, it.spread);
    const rng = h.numField("base", 0.5, 500, 1, it.range);
    const wt = h.numField("base", 0, 100, 0.1, it.weight);

    const colorWrap = h.el("div", "st-color-pair");
    const picker = h.el("input", "st-color-swatch");
    picker.type = "color";
    picker.value = /^#[0-9a-fA-F]{6}$/.test(it.tint ?? "") ? it.tint! : "#fcc137";
    const hexInp = h.el("input", "st-input st-input--hex");
    hexInp.type = "text";
    hexInp.maxLength = 7;
    hexInp.value = it.tint ?? "";
    hexInp.placeholder = "#fcc137";
    colorWrap.append(picker, hexInp);

    const lookInp = h.el("input", "st-input");
    lookInp.type = "text";
    lookInp.maxLength = 48;
    lookInp.value = it.look ?? "";
    lookInp.placeholder = "base or custom 3D model id";

    const sync = (): void => {
      it.id = idInp.value.trim().toLowerCase();
      it.name = nameInp.value;
      it.look = lookInp.value.trim().toLowerCase() || undefined;
      it.damage = h.optNum(dmg.value);
      it.fireRate = h.optNum(rpm.value);
      it.magSize = h.optNum(mag.value);
      it.spread = h.optNum(spr.value);
      it.range = h.optNum(rng.value);
      it.weight = h.optNum(wt.value);
      it.tint = hexInp.value.trim() || undefined;
      it.sound = soundSel.value;
      h.onChange();
    };
    for (const inp of [idInp, nameInp, lookInp, dmg, rpm, mag, spr, rng, wt]) inp.addEventListener("input", sync);
    soundSel.addEventListener("change", sync);
    picker.addEventListener("input", () => {
      hexInp.value = picker.value;
      sync();
    });
    hexInp.addEventListener("input", () => {
      if (/^#[0-9a-fA-F]{6}$/.test(hexInp.value)) picker.value = hexInp.value;
      sync();
    });

    const metaRow = h.el("div", "st-three-col");
    metaRow.append(h.labeled("Item ID", idInp), h.labeled("Display Name", nameInp), h.labeled("Sound Recipe", soundSel));
    const statRow1 = h.el("div", "st-three-col");
    statRow1.append(h.labeled("Damage", dmg), h.labeled("Fire Rate (RPM)", rpm), h.labeled("Mag Size", mag));
    const statRow2 = h.el("div", "st-three-col");
    statRow2.append(h.labeled("Spread (rad)", spr), h.labeled("Range (m)", rng), h.labeled("Weight (kg)", wt));
    const tintRow = h.el("div", "st-two-col");
    tintRow.append(h.labeled("3D Model Look ID", lookInp), h.labeled("Tint (#RRGGBB)", colorWrap));

    card.append(head, metaRow, statRow1, statRow2, tintRow);
    host.append(card);
  }
}

export interface TeamOverrideRowModel {
  index?: number;
  name?: string;
  shortName?: string;
  color?: string;
}

export function renderTeamOverrideRows(
  host: HTMLElement,
  teams: TeamOverrideRowModel[],
  h: Pick<ItemRowRenderHelpers, "el" | "labeled" | "onRemove" | "onChange">,
): void {
  host.replaceChildren();
  if (teams.length === 0) {
    host.append(h.el("p", "st-empty-note", "No team overrides configured. Default mode teams will be used."));
    return;
  }
  for (let i = 0; i < teams.length; i++) {
    const t = teams[i]!;
    const row = h.el("div", "st-override-row");
    const head = h.el("div", "st-override-head");
    head.append(h.el("span", "st-override-name", `Team Slot #${t.index ?? i}`));
    const del = h.el("button", "ed-btn ed-btn--danger ed-btn--compact", "Remove");
    del.type = "button";
    del.addEventListener("click", () => h.onRemove(i));
    head.append(del);

    const fields = h.el("div", "st-team-grid");
    const nameInp = h.el("input", "st-input");
    nameInp.type = "text";
    nameInp.maxLength = 32;
    nameInp.value = t.name ?? "";
    nameInp.placeholder = "Team Name";

    const shortInp = h.el("input", "st-input");
    shortInp.type = "text";
    shortInp.maxLength = 8;
    shortInp.value = t.shortName ?? "";
    shortInp.placeholder = "Tag";

    const colorWrap = h.el("div", "st-color-pair");
    const picker = h.el("input", "st-color-swatch");
    picker.type = "color";
    picker.value = /^#[0-9a-fA-F]{6}$/.test(t.color ?? "") ? t.color! : "#fcc137";
    const hexInp = h.el("input", "st-input st-input--hex");
    hexInp.type = "text";
    hexInp.maxLength = 7;
    hexInp.value = t.color ?? "#fcc137";
    colorWrap.append(picker, hexInp);

    const update = (): void => {
      teams[i] = {
        index: t.index ?? i,
        ...(nameInp.value.trim() ? { name: nameInp.value.trim() } : {}),
        ...(shortInp.value.trim() ? { shortName: shortInp.value.trim() } : {}),
        ...(hexInp.value.trim() ? { color: hexInp.value.trim().toLowerCase() } : {}),
      };
      h.onChange();
    };
    nameInp.addEventListener("input", update);
    shortInp.addEventListener("input", update);
    picker.addEventListener("input", () => {
      hexInp.value = picker.value;
      update();
    });
    hexInp.addEventListener("input", () => {
      if (/^#[0-9a-fA-F]{6}$/.test(hexInp.value)) picker.value = hexInp.value;
      update();
    });

    fields.append(h.labeled("Name", nameInp), h.labeled("Short", shortInp), h.labeled("Hex Color", colorWrap));
    row.append(head, fields);
    host.append(row);
  }
}

export interface WeaponOverrideRowModel {
  itemId: string;
  damageScale?: number;
  reloadScale?: number;
  magScale?: number;
}

export function renderWeaponOverrideRows(
  host: HTMLElement,
  weapons: readonly WeaponOverrideRowModel[],
  catalog: readonly { readonly id: string; readonly name: string }[],
  h: ItemRowRenderHelpers,
): void {
  host.replaceChildren();
  if (weapons.length === 0) {
    host.append(h.el("p", "st-empty-note", "No weapon overrides yet. Pick a weapon above to tune damage, reload, or magazine scale."));
    return;
  }
  for (let i = 0; i < weapons.length; i++) {
    const w = weapons[i]!;
    const card = h.el("div", "st-override-row");
    const head = h.el("div", "st-override-head");
    const def = catalog.find((c) => c.id === w.itemId);
    head.append(h.el("span", "st-override-name", def ? `${def.name} (${w.itemId})` : w.itemId));
    const del = h.el("button", "ed-btn ed-btn--danger ed-btn--compact", "Remove");
    del.type = "button";
    del.addEventListener("click", () => h.onRemove(i));
    head.append(del);

    const fields = h.el("div", "st-three-col");
    const dmg = h.numField("1.0", 0.05, 20, 0.05, w.damageScale);
    const rel = h.numField("1.0", 0.05, 20, 0.05, w.reloadScale);
    const mag = h.numField("1.0", 0.05, 20, 0.05, w.magScale);
    const sync = (): void => {
      w.damageScale = h.optNum(dmg.value);
      w.reloadScale = h.optNum(rel.value);
      w.magScale = h.optNum(mag.value);
      h.onChange();
    };
    dmg.addEventListener("input", sync);
    rel.addEventListener("input", sync);
    mag.addEventListener("input", sync);

    fields.append(h.labeled("Damage ×", dmg), h.labeled("Reload ×", rel), h.labeled("Mag ×", mag));
    card.append(head, fields);
    host.append(card);
  }
}
