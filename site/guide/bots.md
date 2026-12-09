# Bots & Tactical Orders

Scrim keeps low-level pathfinding (HPA* navigation), obstacle avoidance, weapon handling, and line-of-sight combat running natively at 64 Hz, while exposing high-level tactical commands to your scripts via the `bot` namespace.

This hybrid split gives you **RTS-grade squad control at zero QuickJS performance cost**.

## Issuing Orders

```ts
import { bot, players } from "scrim";

for (const b of players.all({ team: 0, alive: true, bots: true })) {
  // 1. Navigate deterministically to a world point (sprint or sneaky crouch):
  bot.moveTo(b.id, 28, 14, { sprint: true, crouch: false });

  // 2. Hold a chokepoint watching an angle (radians):
  bot.hold(b.id, 18, 22, Math.PI * 0.5);

  // 3. Escort a VIP or human commander at 3.5 m distance:
  bot.follow(b.id, vip.id, 3.5);

  // 4. Focus a specific hostile (still strictly respects perception & LOS fairness):
  bot.attack(b.id, enemyBoss.id);
}
```

## Patrol Roles

Assign a default tactical role when a bot has no active explicit order (`"assault"`, `"defend"`, `"flank"`, `"support"`, or `"wander"`):

```ts
bot.setRole(b.id, "flank");

const currentRole = bot.getRole(b.id);   // "flank" | null
const currentOrder = bot.getOrder(b.id); // BotScriptOrder | null

// Return a bot to autonomous AI:
bot.clearOrder(b.id);
```

## Intercepting Bot Decisions (`beforeBotAction`)

For full low-level override (e.g., scripted boss patterns or custom vehicle AI), hook `"beforeBotAction"`:

```ts
import { hook } from "scrim";

hook("beforeBotAction", (p) => {
  if (p.soldierId === frozenBossId) {
    // Return null to idle the bot for this tick, or return modified moveX/moveY/aimAngle/buttons:
    return null;
  }
});
```

## Pausing Bot AI Globally

During round freeze phases or cutscenes, pause bot thinking without freezing human camera/UI interaction:

```ts
import { match } from "scrim";

match.setBotsThink(false); // Bots hold position and do not shoot
match.setBotsThink(true);  // Resume AI
```
