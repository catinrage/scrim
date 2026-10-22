/** Data-only content variant contracts, shared by the simulation and the generated scripting SDK. */
export interface ItemSpec {
  readonly extends: string; readonly name: string;
  /** A shipped item whose model, icon and sound recipes are inherited (default: extends). */
  readonly look?: string;
  readonly damage?: number; readonly rpm?: number; readonly magazine?: number; readonly reserve?: number;
  readonly reloadTime?: number; readonly drawTime?: number; readonly weight?: number; readonly runSpeed?: number;
}
export interface ActorSpec {
  readonly extends: string; readonly name: string; readonly look?: string;
  readonly hp?: number; readonly speed?: number; readonly radius?: number; readonly crowdRadius?: number;
  readonly darkSight?: number;
}
