/** A defensive view of the public, owner-scoped script widget protocol. Never reads host/server data. */
import type { GameScreen } from "../script/guest/screen";
import type { KnownState } from "../sim/known";
import {validTree} from "./script-tree-model";
import {validBestiary} from "./script-bestiary-model";
import {validSquad} from "./script-squad-model";
export type ScreenModel = GameScreen & { readonly version: 1 };
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const number = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e12;
export const scriptCommand = (s: unknown): s is string => typeof s === "string" && /^[!/][a-z0-9_.-]+(?: [a-zA-Z0-9_.-]+)*$/.test(s) && s.length <= 160;
export function parseScreen(raw: unknown): ScreenModel | null {
  if (!record(raw) || raw.version !== 1 || typeof raw.title !== "string" || raw.title.length > 80 || !["prepare", "active", "over"].includes(String(raw.phase))) return null;
  if (![raw.stage, raw.remaining, raw.total, raw.deadline, raw.balance].every(number) || typeof raw.stageLabel !== "string" || typeof raw.currency !== "string" || typeof raw.objective !== "string") return null;
  if (raw.markers !== undefined && (!Array.isArray(raw.markers) || raw.markers.length > 32 || raw.markers.some((m) => !record(m) || !number(m.x) || !number(m.y) || typeof m.label !== "string" || !["supply", "breach", "uplink"].includes(String(m.kind))))) return null;
  if (raw.shop !== undefined) {
    if (!record(raw.shop) || typeof raw.shop.title !== "string" || !scriptCommand(raw.shop.command) || !Array.isArray(raw.shop.offers) || raw.shop.offers.length > 128) return null;
    for (const o of raw.shop.offers) if (!record(o) || typeof o.id !== "string" || !/^[a-z0-9_.-]{1,48}$/.test(o.id) || ![o.name, o.detail, o.group].every((s) => typeof s === "string" && s.length <= 400) || !number(o.price) || (o.locked !== undefined && typeof o.locked !== "string") || (o.item !== undefined && typeof o.item !== "string")) return null;
  }
  if(raw.tree!==undefined&&!validTree(raw.tree))return null;
  if(raw.upgrades!==undefined&&!validTree(raw.upgrades))return null;
  if(raw.bestiary!==undefined&&!validBestiary(raw.bestiary))return null;
  if(raw.squad!==undefined&&!validSquad(raw.squad))return null;
  if (raw.actions !== undefined && (!Array.isArray(raw.actions) || raw.actions.length > 4 || raw.actions.some((a) => !record(a) || typeof a.label !== "string" || !scriptCommand(a.command)))) return null;
  if (raw.summary !== undefined && (!Array.isArray(raw.summary) || raw.summary.length > 8 || raw.summary.some((a) => !record(a) || typeof a.label !== "string" || typeof a.value !== "string"))) return null;
  if (raw.notice !== undefined && (!record(raw.notice) || !number(raw.notice.serial) || typeof raw.notice.text !== "string" || !["good", "danger", "neutral"].includes(String(raw.notice.tone)))) return null;
  if (raw.cue !== undefined && (!record(raw.cue) || !number(raw.cue.serial) || typeof raw.cue.id !== "string")) return null;
  return raw as unknown as ScreenModel;
}
export function screenFor(state: Pick<KnownState, "scripts">, id: number): ScreenModel | null {
  for (const bag of Object.values(state.scripts?.bags ?? {})) {
    const screen = parseScreen(bag.soldiers[String(id)]?.$screen);
    if (screen) return screen;
  }
  return null;
}
export function screenSeconds(view: ScreenModel, tick: number): number { return Math.max(0, Math.ceil((view.deadline - tick) / 64)); }
