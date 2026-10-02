/**
 * The page's replays (docs/plan D23; src/main.ts makes them once, for the
 * page's life): the store over whichever back this page has
 * (client/replays/store.ts) — the desktop app's folder through its bridge,
 * a browser's origin-private storage, or memory on the shot harness's page,
 * which remembers nothing — and the keeper that turns the session's matches
 * into files in it (client/replays/keeper.ts).
 */
import { BUILD, buildLabel } from "../../core/build-info";
import type { DesktopBridge } from "../desktop-api";
import { browserTapes, downloadTape, laterTapes, uploadTape } from "./browser";
import { BridgeTapes, replayBridge } from "./desktop";
import { TapeKeeper } from "./keeper";
import { MemoryTapes, ReplayStore, type TapeFiles } from "./store";

export interface PageReplays {
  readonly store: ReplayStore;
  readonly keeper: TapeKeeper;
}

export interface PageReplaysOptions {
  /** The desktop app's bridge (null: a browser's page). */
  readonly bridge: DesktopBridge | null;
  /** The shot harness's page: nothing is remembered — tapes are kept in memory, and nothing is said of it. */
  readonly manual: boolean;
  /** How many tapes are kept by themselves (the player's setting, as it stands when asked). */
  bound(): number;
  /** The game's log: a replay kept, and what the player should know of one that was not. */
  note(text: string): void;
  warn(text: string): void;
}

/** Where this page keeps its tapes: the app's folder where its bridge reaches one, else the browser's own storage (memory on the shot harness's page). */
export function pageTapes(bridge: DesktopBridge | null, manual: boolean): { readonly files: TapeFiles; readonly app: boolean } {
  const app = replayBridge(bridge);
  if (app) return { files: new BridgeTapes(app), app: true };
  return { files: manual ? new MemoryTapes(false) : laterTapes(browserTapes()), app: false };
}

export function pageReplays(o: PageReplaysOptions): PageReplays {
  const { files, app } = pageTapes(o.bridge, o.manual);
  // (A browser hands a tape out as a download and takes one in as an upload; the app has its folder and its own dialog.)
  const store = new ReplayStore(files, { bound: o.bound, ...(app ? {} : { download: downloadTape, upload: uploadTape }) });
  // The tapes as they stand now: the console completes their names before anything has asked for the list.
  void store.list();
  return { store, keeper: new TapeKeeper({ store, build: buildLabel(BUILD), note: o.note, warn: o.warn }) };
}
