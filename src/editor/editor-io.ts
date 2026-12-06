/** Package saving and JSON map export/import helpers extracted from `MapEditor` (`src/editor/editor.ts`). */
import { createNewAddonPackage, saveAddonPackageMap } from "../client/addons";
import { TEST_MODES } from "./palette";
import type { EditorState } from "./state";

export interface EditorIoCallbacks {
  readonly onSavePackage?: (json: string) => Promise<boolean> | boolean;
  readonly onToast?: (title: string, text: string) => void;
  readonly onBindPackage: (id: string) => void;
}

export async function saveEditorMapToPackage(
  state: EditorState,
  json: string,
  boundPackage: string | null,
  selectedModeId: string,
  cb: EditorIoCallbacks,
): Promise<boolean> {
  if (cb.onSavePackage) {
    return (await cb.onSavePackage(json)) === true;
  }
  if (boundPackage) {
    const ok = await saveAddonPackageMap(boundPackage, json);
    cb.onToast?.(ok ? "Package Map Saved" : "Save Failed", ok ? `Updated addons/${boundPackage}/maps/` : `Could not write map for ${boundPackage}.`);
    return ok;
  }
  const baseId = (state.id || "custom-game").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "custom-game";
  const id = `${baseId}-${Math.floor(Date.now() / 1000) % 10000}`;
  const modeInfo = TEST_MODES.find((m) => m.id === selectedModeId) ?? TEST_MODES[0]!;
  const created = await createNewAddonPackage({
    id,
    title: state.name || "Custom Game",
    baseMode: modeInfo.id === "sandbox" ? "tdm" : modeInfo.id,
    baseMap: "dust-yard",
  });
  if (!created.ok) {
    cb.onToast?.("Could Not Create Package", created.error);
    return false;
  }
  const saved = await saveAddonPackageMap(created.id, json);
  cb.onBindPackage(created.id);
  cb.onToast?.(
    saved ? "Custom Game Created" : "Package Created",
    saved ? `Saved to addons/${created.id}/ — ready to Play or Host under Custom.` : `Created addons/${created.id}/`,
  );
  return saved;
}

export function exportEditorMapJson(state: EditorState, onToast?: (title: string, text: string) => void): void {
  const json = JSON.stringify(state.toJsonMap(), null, 2);
  const a = document.createElement("a");
  a.href = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
  a.download = `${state.id || "custom-map"}.scrimmap.json`;
  a.click();
  onToast?.("Map Exported", a.download);
}
