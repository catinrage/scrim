/**
 * Shared cursor and control-suppression coordinator per `ClientContext`.
 *
 * Multiple DOM overlays (GameUi menus/panels, ScriptScreen, Shardfall select/shop, ScriptWidgets modals) can be open at
 * the same time. Tracking active claims by owner ensures that closing or disposing one overlay never strips
 * `document.body` `"ui-cursor"` or re-enables gameplay controls while another overlay still claims them.
 */
export interface ControlsHost {
  setControlsEnabled(enabled: boolean): void;
}

export class CursorClaims {
  private readonly cursorOwners = new Set<object>();
  private readonly controlOwners = new Set<object>();

  constructor(private readonly host: ControlsHost) {}

  /** Claim or release both the OS cursor (`body.ui-cursor`) and gameplay-control suppression for `owner`. */
  set(owner: object, claim: boolean | { cursor?: boolean; controls?: boolean }): void {
    const cursor = typeof claim === "boolean" ? claim : claim.cursor;
    const controls = typeof claim === "boolean" ? claim : claim.controls;
    if (cursor !== undefined) this.setCursor(owner, cursor);
    if (controls !== undefined) this.setControls(owner, controls);
  }

  /** Set whether `owner` claims the OS cursor (`body.ui-cursor`). */
  setCursor(owner: object, on: boolean): void {
    const had = this.cursorOwners.size > 0;
    if (on) this.cursorOwners.add(owner);
    else this.cursorOwners.delete(owner);
    const has = this.cursorOwners.size > 0;
    if (typeof document !== "undefined" && (had !== has || document.body.classList.contains("ui-cursor") !== has)) {
      document.body.classList.toggle("ui-cursor", has);
    }
  }

  /** Set whether `owner` suppresses gameplay controls (`setControlsEnabled(false)`). */
  setControls(owner: object, on: boolean): void {
    const had = this.controlOwners.size > 0;
    if (on) this.controlOwners.add(owner);
    else this.controlOwners.delete(owner);
    const has = this.controlOwners.size > 0;
    if (has) this.host.setControlsEnabled(false);
    else if (had) this.host.setControlsEnabled(true);
  }

  /** Release all claims held by `owner`. */
  release(owner: object): void {
    this.setCursor(owner, false);
    this.setControls(owner, false);
  }

  get hasCursor(): boolean {
    return this.cursorOwners.size > 0;
  }

  get hasControls(): boolean {
    return this.controlOwners.size > 0;
  }
}

const BY_HOST = new WeakMap<ControlsHost, CursorClaims>();

/** Shared `CursorClaims` coordinator for a `ClientContext` (garbage-collected with the context). */
export function cursorClaimsFor(host: ControlsHost): CursorClaims {
  let claims = BY_HOST.get(host);
  if (!claims) {
    claims = new CursorClaims(host);
    BY_HOST.set(host, claims);
  }
  return claims;
}
