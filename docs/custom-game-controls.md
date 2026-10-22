# Player-requested suicide

Players can type `kill` or `suicide` in the client console. The server accepts requests for the player's own
soldier; this is a normal death with the mode's scoring, drops, respawn and spectator behavior.

Custom games can prevent it before any health, inventory or score changes:

```ts
import { hook } from "scrim";
hook("beforeSuicide", () => null);
// Or explain the refusal; the proposal includes soldierId.
hook("beforeSuicide", p => ({ refusal: "Finish the round first." }));
```

Leave the hook unanswered to allow the request. The existing `death` hook still applies after suicide is allowed.
