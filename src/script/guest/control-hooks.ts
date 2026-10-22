/** Additional script control points. Field identities are read-only; only documented fields can be changed. */
export interface ControlProposals {
  /** Before equipping or holstering; change toUid to another usable carried item (-1: hands). Cancel keeps the current hand. @deprecated Use beforeWeaponSwitch. */
  weaponSwitch: { readonly soldierId: number; readonly fromUid: number; readonly toUid: number; };
  /** Before a held item secondary action; cancel suppresses it for this tick. @deprecated Use beforeSecondaryAction. */
  secondaryAction: { readonly soldierId: number; readonly item: string; readonly uid: number; };
  /** Before a fire mode, suppressor or zoom changes; cancel keeps its old mode. @deprecated Use beforeWeaponModeChange. */
  weaponModeChange: { readonly soldierId: number; readonly item: string; readonly uid: number; readonly from: number; readonly to: number; };
  /** Before applying voluntary movement. Change direction components (-1..1); cancel gives zero movement input, retaining physical drift. @deprecated Use beforeMove. */
  move: { readonly soldierId: number; readonly moveX: number; readonly moveY: number; };
  /** Before the crouch amount changes; to is clamped to 0..1. Cancel preserves the amount. @deprecated Use beforeStanceChange. */
  stanceChange: { readonly soldierId: number; readonly from: number; readonly to: number; };
  /** Notification after a living player changes tiles at tick end, including teleports. Return values are ignored. @deprecated Use afterTileChange. */
  tileChanged: { readonly soldierId: number; readonly fromX: number; readonly fromY: number; readonly toX: number; readonly toY: number; };
  /** After hit zones/resistance are resolved, before soldier armour and health. Change damage/headshot; cancel discards the hit. @deprecated Use beforeHitApply. */
  hitResolve: { readonly targetId: number; readonly attackerId: number; readonly source: string; readonly damage: number; readonly headshot: boolean; };
  /** Before a projectile is created. Change velocity/fuse; cancel prevents creation and launch effects (the firing action may already spend ammo). @deprecated Use beforeProjectileLaunch. */
  projectileLaunch: { readonly ownerId: number; readonly team: number; readonly def: string; readonly item: string; readonly x: number; readonly y: number; readonly z: number; readonly vx: number; readonly vy: number; readonly vz: number; readonly fuse: number; };
  /** Before a detected collision applies bounce/stick/detonation. Change outgoing velocity; cancel passes through this tick. @deprecated Use beforeProjectileImpact. */
  projectileImpact: { readonly projectileId: number; readonly targetId: number; readonly x: number; readonly y: number; readonly z: number; readonly vx: number; readonly vy: number; readonly vz: number; };
  /** Before a blast applies damage, push, sound or its explosion event. Cancel suppresses the blast. @deprecated Use beforeExplode. */
  explode: { readonly sourceId: number; readonly ownerId: number; readonly item: string; readonly x: number; readonly y: number; readonly z: number; readonly radius: number; readonly damage: number; };
  /** Before ammunition/stack counts change. Cancel preserves all counts; a cancelled firing debit prevents the round. @deprecated Use beforeAmmoChange. */
  ammoChange: { readonly soldierId: number; readonly item: string; readonly uid: number; readonly mag: number; readonly reserve: number; readonly count: number; readonly reason: string; };
  /** Before give, take, transfer or strip changes inventory. Cancel refuses that operation. @deprecated Use beforeInventoryChange. */
  inventoryChange: { readonly soldierId: number; readonly item: string; readonly uid: number; readonly operation: string; readonly otherId: number; };
  /** Before an aged loose item is removed. Cancel keeps it and retries next tick. @deprecated Use beforeItemExpire. */
  itemExpire: { readonly entityId: number; readonly item: string; readonly reason: string; };
  /** Before a money balance changes; change to or cancel to preserve the balance. Existing match caps still apply. @deprecated Use beforeMoneyChange. */
  moneyChange: { readonly soldierId: number; readonly from: number; readonly to: number; readonly reason: string; };
  /** Before team score or a player kills/assists counter changes; cancel preserves it. Match resets are excluded. @deprecated Use beforeScoreChange. */
  scoreChange: { readonly team: number; readonly soldierId: number; readonly field: string; readonly from: number; readonly to: number; };
  /** Before assigning an eligible assist; replacement must be a roster identity hostile to the victim and not the killer. Cancel awards none. @deprecated Use beforeAssistCredit. */
  assistCredit: { readonly victimId: number; readonly killerId: number; readonly soldierId: number; readonly flash: boolean; };
  /** Before validating and placing a building site, including each dragged line piece. Cancel places nothing. @deprecated Use beforeBuildAttempt. */
  buildAttempt: { readonly soldierId: number; readonly def: string; readonly x: number; readonly y: number; readonly angle: number; };
  /** Before a site becomes operational. Cancel holds construction below completion and retries while worked. @deprecated Use beforeConstructionComplete. */
  constructionComplete: { readonly entityId: number; readonly def: string; readonly soldierId: number; };
  /** Before a building fitting begins and before it is committed; cancel prevents fitting. @deprecated Use beforeBuildingUpgrade. */
  buildingUpgrade: { readonly entityId: number; readonly def: string; readonly soldierId: number; };
  /** Before damage is applied to a non-player body, after resistance. Cancel spares it. @deprecated Use beforeEntityDamage. */
  entityDamage: { readonly entityId: number; readonly kind: string; readonly attackerId: number; readonly source: string; readonly damage: number; };
  /** Before lethal damage is applied to a non-player body. Cancel keeps it at at least one health and prevents destruction effects. @deprecated Use beforeEntityDestroy. */
  entityDestroy: { readonly entityId: number; readonly kind: string; readonly attackerId: number; readonly source: string; };
  /** Before voluntary seat entry, exit or transfer. Cancel keeps the current seat; forced ejection/death bypasses this hook. @deprecated Use beforeSeatChange. */
  seatChange: { readonly soldierId: number; readonly entityId: number; readonly from: number; readonly to: number; };
  /** Before a sentry commits to a target; replacement must pass the sentry own target checks. Cancel selects nobody. @deprecated Use beforeTargetSelect. */
  targetSelect: { readonly entityId: number; readonly targetId: number; };
  /** Before a bot command executes; changes are sanitized as normal commands. Cancel idles it for this step. @deprecated Use beforeBotAction. */
  botAction: { readonly soldierId: number; readonly moveX: number; readonly moveY: number; readonly buttons: number; readonly aimAngle: number; readonly aimDist: number; };
  /** Before a bomb plant/defuse channel starts or a flag is taken. Change channel duration; cancel prevents starting. @deprecated Use beforeObjectiveStart. */
  objectiveStart: { readonly soldierId: number; readonly entityId: number; readonly objective: string; readonly duration: number; };
  /** Before a bomb plant/defuse channel or bomb fuse advances. Cancel holds progress for this tick. @deprecated Use beforeObjectiveProgress. */
  objectiveProgress: { readonly soldierId: number; readonly entityId: number; readonly objective: string; readonly from: number; readonly to: number; };
  /** Before planting, defusing, bomb detonation, flag capture or a beacon score. Cancel prevents its outcome and rewards. @deprecated Use beforeObjectiveComplete. */
  objectiveComplete: { readonly soldierId: number; readonly entityId: number; readonly objective: string; readonly team: number; };
  /** Before a door opens, closes or unlocks; cancel keeps its state. Safety reopening for an occupied doorway cannot be cancelled. @deprecated Use beforeDoorStateChange. */
  doorStateChange: { readonly entityId: number; readonly soldierId: number; readonly open: boolean; readonly locked: boolean; readonly reason: string; };
  /** Notification when a map/script zone is entered or left at tick end. Return values are ignored. @deprecated Use afterMapTrigger. */
  mapTrigger: { readonly soldierId: number; readonly trigger: string; readonly phase: string; };
  /** Before soldier visibility is returned to perception/bots. Cancel hides the target. This query hook cannot mutate match state. @deprecated Use beforeVisibilityCheck. */
  visibilityCheck: { readonly viewerId: number; readonly targetId: number; readonly visible: boolean; };
  /** Before changing a built-in or custom rule. value is JSON text; replacements must pass the original rule validator. Cancel keeps the old value. @deprecated Use beforeRuleChange. */
  ruleChange: { readonly name: string; readonly value: string; };
  /** Before Player.rename changes a name. Change to or cancel; the final name is cleaned and limited to 32 characters. @deprecated Use beforeNameChange. */
  nameChange: { readonly soldierId: number; readonly from: string; readonly to: string; };
  /** Before a registered script command executes. Cancel prevents its callback. @deprecated Use beforePlayerAction. */
  playerAction: { readonly soldierId: number; readonly action: string; };
  /** Server-only: before allocating a client seat. Cancel closes the connection. The address/name are unverified client information. @deprecated Use beforeConnectAttempt. */
  connectAttempt: { readonly name: string; readonly address: string; readonly operator: boolean; };
  /** Server-only notification after a client enters the ready state. Return values are ignored. @deprecated Use afterClientReady. */
  clientReady: { readonly seatId: number; readonly soldierId: number; readonly watching: boolean; };
  /** Server-only: before accepting a spectator camera request; normal camera permissions still apply. Cancel keeps the old request. @deprecated Use beforeSpectatorTargetChange. */
  spectatorTargetChange: { readonly seatId: number; readonly soldierId: number; readonly follow: number; readonly free: boolean; };
  /** Server-only: before an operator changes the map. Cancel keeps the current match. @deprecated Use beforeMapChange. */
  mapChange: { readonly from: string; readonly to: string; readonly mode: string; };
  /** Server-only notification before graceful MatchServer.close. Return values are ignored; process crashes cannot fire it. @deprecated Use beforeServerStop. */
  serverStopping: { readonly reason: string; };
}
