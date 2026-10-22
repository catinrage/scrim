import { N } from "./_natives";
import type { Player } from "./players";
import type { PanelSpec, MenuSpec, DialogSpec } from "./widgets";
export const widgets = {
  /** Create/update a panel by id; null removes it. At most eight widgets per script/player. */
  panel(who: Player, id: string, spec: PanelSpec | null): void { N.widget(who.id,id,"panel",JSON.stringify(spec)); },
  /** A menu is a panel of explicit choices; null removes it. */
  menu(who: Player, id: string, spec: MenuSpec | null): void { N.widget(who.id,id,"menu",JSON.stringify(spec)); },
  /** A confirmation dialog takes gameplay focus until dismissed; null removes it. */
  dialog(who: Player, id: string, spec: DialogSpec | null): void { N.widget(who.id,id,"dialog",JSON.stringify(spec)); },
};
