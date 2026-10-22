# Shardfall — design

A 5v5 hero shooter of short rounds, in Scrim's top-down world. Ten heroes, each with an innate, three abilities and
an ultimate; a shop of items that build across the match; one objective that falls from the sky every round. It is
closer to Valorant and Deadlock than to Dota 2: no lanes, creeps or towers, the gun decides most fights, and the
abilities make the openings the guns take.

## 1. What we took from the research

**Valorant** (agents, rounds, economy):

- Four roles, each a job in the round, not a stat line: the **Duelist** takes the first fight and makes space, the
  **Initiator** finds and breaks a hold (reveal, stun, flash), the **Controller** decides what can be seen (smoke,
  darkness, terrain), the **Sentinel** locks an area down and keeps the team alive (traps, walls, healing).
- A kit is four keys: two basic abilities, a free **signature** that comes back by itself, and an **ultimate**
  charged by playing (kills, deaths, the objective), never by waiting.
- **Gunplay first.** Abilities set fights up; they rarely kill alone. Damaging abilities are slow, loud or
  telegraphed, and a player who reads them can step out.
- Every ability is **readable**: its own colour and sound, a wind-up you can see, and a shape that shows its area.
  That is what makes counterplay possible, and it is also what makes a hero feel like a character.
- A round economy with a **loss bonus**, so a losing team can always buy back in.

**Deadlock** (heroes, items, pacing):

- Each hero has an **innate**: a passive that bends one rule of the game for that hero and gives it an identity
  even with its abilities on cooldown.
- Items in three colours: **Weapon** (orange: gun damage, fire rate, lifesteal), **Vitality** (green: health,
  regeneration, speed) and **Spirit** (purple: ability power and cooldowns). Each tier roughly **doubles in price
  and impact** (800 / 1,600 / 3,200 / 6,400 souls there), so a build is a series of power spikes.
- Mostly **passive** items; actives cost attention and slots.
- Souls come from kills **and** the objective, and a team that is behind earns a little more.

**What we left out:** lanes, creeps, towers, levels and ability upgrades (a 25-minute snowball does not fit short
rounds), last hits, hero bans, and per-round weapon buys (each hero has one signature gun, as in Deadlock).

**Design rules for Shardfall's heroes**, from the above:

1. One fantasy per hero, said in five words, and every ability serves it.
2. One role, with one ability that reaches into a second role (no hero is a pure stat stick).
3. Every ability has a counter a player can perform: dodge the telegraph, break line of sight, shoot the object,
   cleanse, or punish the cooldown.
4. Damage abilities are telegraphed. Crowd control is short (≤ 1.5 s stuns) and never stacks on one target.
5. Each hero's colour is its own, in its effects, its body and its HUD row.
6. The innate creates a decision, not just a number (stand still, stay in the dark, finish a kill …).

## 2. The match

- **5v5**, bots fill empty seats. Hero select at the start of the match (25 s); a hero is kept for the whole match,
  and a team cannot pick the same hero twice.
- **Rounds** on Elimination (the base round mode): one life a round. The first team to **7 rounds** wins; 6–6 plays
  a last round.
- **The round**: 12 s of preparation (shop open, doors shut), then 100 s live.
- **The Shard**: 20 s into the live round, a shard of a fallen star streaks down and strikes the centre of the arena
  (a telegraphed meteor: the impact ring shows 3 s ahead, and the strike hurts whoever stays). Then it is the
  objective: stand in its circle to charge it for your team (8 s, faster with more players, frozen while
  contested). A full charge wins the round. A team that is wiped out loses it whatever the shard says.
- **Time out**: the team with more shard charge wins; level charge, more players alive; level again, a draw.
- Why a shard: it stops passive rounds, it puts every fight in one readable place, and it is the moment every
  Controller and Sentinel kit is built around (smoke the approach, wall it, trap it, heal on it).

## 3. Economy and items

Currency: **Shards** (shown as ◆).

| Income | ◆ |
| --- | --- |
| Start of the match | 800 |
| Round won / lost | 1,000 / 700 (+250 per straight loss, up to +750) |
| Kill / assist | 200 / 75 |
| Shard charged by your team (each living member) | 300 |

Items are bought during preparation from anywhere in your spawn (B opens the shop). **4 slots.** Items persist all
match; selling refunds half. Three colours, three tiers (600 / 1,500 / 3,200 ◆):

| | Weapon (orange) | Vitality (green) | Spirit (purple) |
| --- | --- | --- | --- |
| **T1 · 600** | **Rapid Rounds**: +15% fire rate | **Vigor**: +25 max health | **Quickened**: −15% cooldowns |
| | **Steady Hands**: −20% spread, +20% reload speed | **Fleetfoot**: +8% speed | **Arcane Focus**: +20% ability damage and healing |
| **T2 · 1,500** | **Vampiric Rounds**: gun damage heals 25% of it | **Second Wind**: out of combat 4 s, regenerate 6 health/s | **Ultimate Font**: +1 ultimate point each round |
| | **Hollow Point**: +18% gun damage against targets above half health | **Bulwark**: a 35-point shield every round | **Lingering Spell**: +30% ability duration |
| **T3 · 3,200** | **Headhunter**: headshots deal +40% | **Colossus**: +60 max health, −10% damage taken | **Archmage**: −25% cooldowns, +25% ability damage |
| | **Tesla Rounds**: every 4th hit arcs 25 shock to a second enemy | **Unbroken**: immune to stuns and slows; cleanses on cast of any ability | **Overflow**: abilities start each round charged and the ultimate costs 1 less |

## 4. Controls

Q, E, F: abilities (E is the signature). X: ultimate. B: shop. Mouse: the gun. The ability keys replace weapon swap,
use, the flashlight and the mask, which Shardfall does not need (one gun, no doors, no gear). Rebindable in the game's
action list.

## 5. The heroes

Health and speed are each hero's own; the colour is its effects, its HUD row and its body's accent.

### Vex — Duelist · *a blade that is never where you aimed*
Violet. 110 HP, fast. **Gun:** Wasp (MP9 frame: high fire rate, short range).
- **Innate · Afterimage:** a kill refunds Rift Step.
- **Q · Rift Step:** blink 7 m toward the aim, through bodies, not walls. Torn seams at both ends.
- **E · Shadow Veil** (signature, 14 s): 3 s of near-invisibility while moving; firing, taking damage or casting ends it.
- **F · Changeling Bolt:** a slow bolt; Vex changes places with the first body it hits, friend or foe.
- **X · Bloodthirst** (7 points): for 10 s Vex wields the Bloodthirst Blade (each blow heals half its damage) and runs 25% faster.
- *Counter:* both blink ends flash and ring; the bolt is slow and dodgeable; Veil breaks on any damage, so spray where he vanished; Bloodthirst is melee — keep range.

### Ignis — Duelist · *walks through the fire he starts*
Ember orange. 120 HP. **Gun:** Furnace (pump shotgun).
- **Innate · Kindled:** immune to fire; standing in fire heals 10 health/s.
- **Q · Firebrand:** a thrown bottle; a pool of fire on impact.
- **E · Flare Burst** (signature, 16 s): a flashbang that curves out of the hand and blinds what looks at it.
- **F · Blaze Dash:** a 6 m dash that leaves a trail of fire patches.
- **X · Starfall** (8 points): calls a meteor on a point he sees; 2 s later a 9 m blast and a field of fire.
- *Counter:* the meteor's ring shows where and when; fire patches burn out in 6 s; his shotgun loses at range.

### Volta — Duelist · *a storm that soaks you first*
Electric cyan. 115 HP. **Gun:** Arcline (burst rifle).
- **Innate · Static:** every 4th hit on the same enemy arcs 15 shock and dazes briefly.
- **Q · Surge:** a short dash that dazes an enemy it passes.
- **E · Arc Probe** (signature, 12 s): fires taser probes; a hit stuns 1 s.
- **F · Tide Orb:** a burst of water that soaks a 3 m area (shock does double to soaked targets).
- **X · Stormcaller** (7 points): for 8 s, the Stormcaller Staff: chain lightning that jumps between enemies and kills the soaked.
- *Counter:* get out of the water; spread out against the staff; the probes have short range.

### Sable — Initiator · *the hunter who already knows*
Amber. 120 HP. **Gun:** Longbow (bolt-action marksman rifle).
- **Innate · Mark of the Hunt:** enemies she damages are revealed to her team for 2 s.
- **Q · Wisp:** a homing orb of light that finds the nearest enemy it sees and marks them for 10 s.
- **E · Echo Pulse** (signature, 18 s): a sound wave that reveals enemies within 15 m through walls for 2 s — but it is loud, and every enemy hears where it came from.
- **F · Flashbang.**
- **X · Hunter's Moon** (7 points): every enemy is revealed to her team for 6 s.
- *Counter:* shoot or outrun the wisp (it follows at a brisk walk); after a pulse, move — they know where Sable is too.

### Rook — Initiator · *breaks a hold by force*
Crimson and white. 140 HP. **Gun:** Breacher (combat shotgun).
- **Innate · Battering:** his abilities strip 25 shield from what they hit.
- **Q · Concussion Charge:** a thrown charge; 1 s later it dazes and deafens in 4 m.
- **E · Gale** (signature, 10 s): a gust that shoves enemies, grenades and smoke away down a cone.
- **F · Void Pearl:** opens 1.2 s after the throw and drags everything within 6 m to its heart for 3 s, then pops.
- **X · Banshee Wail** (8 points): a scream down a wide cone that dazes, deafens and throws enemies back.
- *Counter:* run out of the pearl (a runner escapes, a walker does not); Gale and Wail need line of sight; he is slow.

### Nyx — Controller · *the night follows her*
Indigo. 125 HP. **Gun:** Hush (suppressed SMG).
- **Innate · Umbral:** crouched in darkness she becomes invisible beyond 2 m (the Nightveil rule).
- **Q · Dusk Lantern** (2 charges): a sphere of darkness that blocks sight and swallows light.
- **E · Whisper Stone** (signature, 15 s): a stone that fakes footsteps and gunfire for 12 s.
- **F · Shade Step:** teleport into one of her darkness clouds within 25 m.
- **X · Eclipse** (8 points): night falls over the arena for 12 s; her team sees enemies within 8 m of any of them.
- *Counter:* light burns darkness (Sable's wisp, Lumen's lance, Ignis's fire); the decoy's sounds have no body; Eclipse ends early if she dies.

### Mara — Controller · *the tide and the frost*
Ice blue. 125 HP. **Gun:** Coldline (scoped rifle).
- **Innate · Chill Touch:** her bullets chill (slow) for 1 s.
- **Q · Mistwall** (2 charges): a smoke cloud.
- **E · Rime Flask** (signature, 16 s): a sheet of ice; whoever runs on it slides.
- **F · Cold Snap:** a cryo grenade that freezes those who stay in its vapour.
- **X · Whiteout** (8 points): a storm 7 m wide at a point: enemies inside are chilled, then frozen solid after 1.5 s.
- *Counter:* walk, don't run, on ice; leave Whiteout before it freezes; smokes can be pushed with Rook's Gale.

### Thorne — Sentinel · *the garden bites*
Green. 140 HP. **Gun:** Thornbow (semi-automatic marksman rifle).
- **Innate · Rooted:** after 1.5 s without moving, he takes 20% less damage.
- **Q · Thornseed** (2 charges): a ring of thorn hedge grows where it lands: low cover that blocks movement.
- **E · Briar Snare** (signature, 20 s): a hidden snare; the first enemy to step in is rooted and revealed for 2 s.
- **F · Mending Grove:** a grove that heals allies within 4 m for 6 s.
- **X · Overgrowth** (7 points): three rings of hedge burst up around a point and root everyone inside for 1.5 s.
- *Counter:* cut through hedges (fire burns them fast); shoot the snare when you spot its glint; leave the grove.

### Forge — Sentinel · *builds the fort under fire*
Steel and safety yellow. 160 HP, slow. **Gun:** Anvil (light machine gun).
- **Innate · Plating:** starts each round with a 25-point shield that recharges out of combat.
- **Q · Barricade:** raises a 3-tile breakable wall where he aims.
- **E · Overclock** (signature, 18 s): allies within 6 m fire 20% faster and reload 30% faster for 6 s.
- **F · Fortify:** allies within 6 m gain a 40-point shield.
- **X · Bastion** (8 points): a 7-tile wall of steel across the aim for 15 s.
- *Counter:* walls break (focus them or blow them up); he is the slowest hero — flank him; shields fall to sustained fire.

### Lumen — Sentinel · *the light that brings you back*
White gold. 115 HP. **Gun:** Sunline (laser rifle).
- **Innate · Radiance:** allies within 5 m of her regenerate 3 health/s.
- **Q · Solar Flare:** a flash that blinds enemies and heals allies who see it for 25.
- **E · Mend** (signature, 12 s): heals the ally under her aim (or herself) for 60 over 3 s.
- **F · Sunlance:** a column of sunlight on the aim that follows it and burns (held for up to 4 s).
- **X · Dawn** (8 points): revives a fallen ally where they fell, at half health.
- *Counter:* focus her first; healing is slow (over time); the lance walks — step out of it.

## 6. The arena: Meridian

A symmetric 70 × 48 m sun-temple: two spawn sanctums (the shop) at the ends, and three routes to the star-scarred
plaza in the middle where the shard falls.

- **North, the Colonnade:** long sightlines between pillars (marksmen, Sable, Mara).
- **Middle, the Causeway:** a raised walk with low walls straight onto the plaza (Duelists' fast route).
- **South, the Gardens:** tight corners, hedges and shade (shotguns, Nyx, Thorne).
- **The plaza:** a 7 m capture circle, a ring of low cover, open to all three routes so that every approach can be
  smoked, walled or trapped.

Materials: sandstone and plaster walls, paving and stone floors, grass in the gardens, metal in the sanctums;
palms, lanterns and awnings. Evening light (17:30) for long shadows; the shard's glow is the brightest thing on the map.

## 7. Look and feel

- Each hero is a body of its own (Scrim's actor looks: head, torso and silhouette, palette), with its side shown in
  the ring at its feet. A tank is broad, a duelist slim.
- Each ability is an existing Scrim effect (Arcana's rifts, storms, hedges, darkness, sunlight; the grenades) or a
  new effect recipe in the hero's colour, always with its own sound.
- **HUD:** at the bottom centre, Valorant-style: the hero's crest and health, four ability tiles (key, icon, charges,
  cooldown sweep) and the ultimate's pips; the shards (◆) beside it. At the top, the round score and the shard's
  state (falling / charge per team / contested). The shop is a panel in three coloured columns by tier. Hero select is
  a grid of ten cards by role.

## 8. Bots

Bots pick a hero their team lacks a role for, buy their hero's build path, and fight with Scrim's own combat AI.
A hero brain in the script casts each ability on a simple rule (an enemy seen in range, an ally hurt, a cloud on the
shard, the ultimate when two enemies are in reach) and sends the bots to the shard when it falls.

## 9. What the engine needs (generic, usable by any game)

- A script may set a player's body (`Player.actor`), so a hero looks like its hero.
- A script action may claim a key the game's own controls use (abilities on Q, E, F and X in a one-gun game).
- More script effect recipes, with a colour of the script's choosing, and more of the game's sounds for scripts.
- Shardfall's own mode (an Elimination child), map, hero bodies, HUD dress, hero select and shop panel.

## 10. Stages

1. Engine additions, the mode, Meridian, the shard, the ten heroes and their abilities, bots.
2. The HUD, hero select and the shop with all eighteen items.
3. Visual pass with screenshots; balance from bot matches.
