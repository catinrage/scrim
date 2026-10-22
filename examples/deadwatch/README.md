# Deadwatch

Endless survival for one to four players in Scrim. Choose **Play → Deadwatch → Start**, or launch `?mode=deadwatch&map=quarantine&bots=0v0`. The SDK script is bundled with both the client and dedicated server.

```sh
bun run server --config=examples/deadwatch/server.json
```

The preset accepts up to four survivors at `127.0.0.1:4479` on this machine. To play with a friend, use **Host a game → Deadwatch**, select Quarantine and start; your friend uses **Join a server** with the address shown by the host. For a dedicated LAN server, run `bun run server --config=examples/deadwatch/server.json --host=0.0.0.0`; your friend joins `ws://<your-LAN-IP>:4479`. Remote internet players need TCP 4479 forwarded to the server (UDP 4479 adds the datagram lane). Doghouse remains a separate map, script and server.

Waves and the preparation clock are shared. Every survivor owns their equipment, salvage, insight, talents and upgrade ranks. A kill pays its killer; every wave clear awards each survivor their own salvage and insight, including fallen teammates. Your build never spends a teammate's points. Loot caches are shared physical items: whoever picks one up carries it. Friendly fire is off by default.

In co-op, **Ready** marks only you ready; the wave starts when everyone is ready or the timer ends. Click again to cancel readiness. If you fall, watch your squad until the next planning phase, when you return with a starter kit and your existing build and wallet. Mid-wave arrivals wait for that same phase. The run ends only when all participating survivors fall; any teammate can then choose **Start a new run**, resetting the whole squad.

## The district

Quarantine · Sector 09 is an 82×70 m district, about 2.4 times the original area. Four buildings have accessible interiors and multiple exits. Freight sidings, a hospital triage courtyard, a memorial garden, utility works, service roads and the central supply depot form several connected circuits. Eight entrances feed the horde. Eight district caches and the depot's guaranteed ammo and medkit refresh between waves.

The match starts at 23:00 under 30% moonlight. Lanterns identify supply locations and entrances; much of the district stays dark. Use **F**, night vision or thermal optics. Fog of war remains disabled for this game; stealth armour still makes optical silhouettes difficult to see, while thermal heat stamps reveal them.

## Build planning

**B** opens the quartermaster during preparation. The armory contains **103 offers**, including firearms, melee weapons, specialist explosives, armour, optics, five follower drone kits, arcane equipment and upgrades. Search by name or description and filter by category. Locked equipment names its required talent; click that requirement to jump directly to the corresponding node.

The **Talents** page contains **76 nodes** across seven branching paths. Most nodes have multiple ranks. Three insight are granted at the start; each cleared wave grants two more, or four on a boss wave. Parent nodes and branch investment must be satisfied before deeper talents can be trained. Capstones accept either of their two preceding paths; six hybrid nodes require investment across two different branches. Talents reset with each run, so an attempt can choose a different strategy.

| Path | Main decisions | Equipment unlocked |
| --- | --- | --- |
| Precision | Critical chance versus headshots, post-armour damage, ricochets and finishing wounded targets | Scoped rifles, AWP |
| Suppression | Faster cycling versus stuns, longer stuns, chill and propagated crowd control | Machine guns, freeze grenades |
| Survival | Mobility versus resistance, regeneration, evasion and limited fatal-hit recovery | Heavy armour, mobile stealth equipment |
| Demolition | Mines versus fire, corpse blasts, chain reactions and blast protection | Mines, satchels, launchers, flamethrower |
| Engineering | Salvage efficiency versus drone support, ammo recovery and fabrication | Assault, scout, medic, heavy and shield drones |
| Occult | Life steal versus curses, reflected damage and arcane power | Stormcaller, Void Pearl, Starfall and ritual weapons |
| Command | Train paid Operatives in damage, health, resistance, reload, accuracy, regeneration, armour, movement and supply | Ten dedicated squad talents, ending in Veteran cadre |

The separate **Upgrades** page is a **24-module graph** with five ranks per module, funded by salvage. Arms, Control, Vitals and Systems have their own module prerequisites. Many modules also require a talent; the inspector links back to it. Prices increase with rank, and discounts apply equally to the armory and upgrade graph. Insight and salvage cannot substitute for each other. All requests are checked by the server.

Drag empty graph space, use the scrollbars, or jump with the branch buttons. Click a node to inspect it. Arrow keys move between nodes; Enter trains or purchases the selected node. B/Escape closes planning. Every planning break lasts a fixed 45 seconds. **Start next wave** skips it when solo; in co-op, **Ready** starts immediately once everyone is ready. The countdown cannot be extended.

## Operatives

Open **Operatives** from the HUD or its quartermaster tab. During an active wave **B** opens squad command directly. The match keeps running while orders are open. Hiring is available between waves for a fixed **10,000 salvage** each; discounts do not reduce it. Up to **five living Operatives are shared across the entire co-op squad**. Each belongs to the player who paid for it. They start with a pistol, knife and flashlight, fight through the ordinary soldier AI, and have finite ammunition.

Select one of your Operatives, or **All my Operatives**, then choose **Follow me**, **Call close**, **Hold position** or **Defend area**. For defence, click open ground on the tactical map; arrow keys move its marker and Enter confirms. Units keep fighting while respecting their assigned formation or area. Another commander can inspect your unit but cannot control it or exchange its gear.

Within **3 metres**, with a clear line, use **Give** or **Take** to exchange inventory items. Magazines, reserve ammunition and batteries remain with the actual item. An occupied weapon or armour slot swaps its previous item back when it fits; one unit of a consumable stack is transferred at a time. A refused transfer changes neither inventory.

An Operative's death is permanent for that run, including its equipment. It never returns at the next wave; hiring a replacement costs another 10,000. Surviving units heal fully on wave clear. Operative kills pay their commander. If every human survivor falls, the run ends even if Operatives remain. A new run clears the old crew; a departing commander's hires leave too.

The **Command** talent branch upgrades all your existing and future Operatives. Cadre training, drills and conditioning lead toward faster reloads, regeneration, accuracy, kevlar recovery, mobility, reserve ammunition and Veteran cadre. These spend your own insight and reset with the run.

## Drone support

The Medic Drone treats one eligible survivor within 6 m, prioritising its owner before the ally with the lowest
current HP (ties use soldier ID). Every damaging hit, including fire, gas and bleeding, restarts that survivor's
1.5-second recovery delay. The drone can treat another eligible ally during that delay. Treatment is 6 HP every
half second, requires a clear sight line, and follows a curved green link to the patient.

The Shield Drone absorbs up to 60% of supported direct damage within 6 m, spending its own 90 HP. It needs a clear
line to the ally. Only one shield contributes to each hit; once depleted it falls. It covers bullets, pellets,
explosions, lasers, melee, blades and shock; fire, gas, bleeding and crushing bypass it. Its battery lasts 90 seconds.

The separate **Remote-Controlled Drone** (**RC Drone**) is piloted through its camera; the five automatic drones
follow their owner while the owner keeps moving and fighting.

## Construction and field guide

The **Builder’s kit** requires **Masterwork**, the Engineering capstone: reach War machine or Aegis program, invest at least 10 insight in Engineering, then spend 3 insight on Masterwork. Its base price is **20,000 salvage** before normal shop discounts, including Masterwork's discount. The shop names and links to this prerequisite. Hold the kit and right-click to choose a plan; hold Fire to build or repair, and hold E to dismantle friendly structures. Deadwatch offers lights, supply depots, medical tents and sentries. Walls, gates, sandbags, wire and towers are omitted, and the authority rejects those plans too. Infected attack nearby threatening or obstructing installations; ranged types return fire, and claw hunters tear structures down through ordinary melee damage.

The quartermaster’s **Infected** tab documents the types whose introduction waves have been cleared in this run. Each known entry has a rotatable rendering of the actual game actor, traits, strengths, weaknesses and counters. Drag the model, use its arrow keys or click Rotate model. Unknown entries show question marks and disclose no model or tactical details.

Every scripted infected death has a **5% chance** to drop an item from an explicit low/mid-tier pool: supplies, standard guns, grenades, basic protection or optics. Elite weapons, lasers, heavy suits, arcana and drone kits are excluded. Loose drops stay bounded and caches refresh at wave clear.

## Evolving threats

| First wave | New infected | Response |
| --- | --- | --- |
| 1 / 2 / 3 | Shambler / Runner / Brute | Learn escape routes, manage pursuit, focus tough targets |
| 4 | Plated, Crawler | Use blast against plates; watch low silhouettes |
| 5 | Bloater | Its death is a real explosion; kill it at a distance |
| 6 | Stalker | Cloaked in actual stealth armour; optics help |
| 7 | Gunner | Carries and fires a pistol; break sightlines |
| 8 | Bomb carrier | A visible warning precedes its proximity detonation |
| 10 | Reaper | Boss with a large health pool and relentless pursuit |
| 11 | Scorched | Short-range flamethrower carrier; avoid its cone |
| 12 | Herald | Heals and hastens nearby infected; prioritize it |
| 13 | Leech | Heals from damage dealt; stun it before contact |
| 14 | Deadeye husk | A rifle carrier that makes cover and flanking matter |
| 15 | Wraith | A faster, more concealed ambusher |
| 16 | Juggernaut | Heavy plated machine gunner; exploit its slow movement |
| 18 | Broodmother | Toxic close-range aura; leaves three crawlers on death |
| 20 | Storm revenant | Regenerating boss with a warned electrical pulse |
| 22 | Crimson mother | Spawns two fast red runners every eight seconds while alive; kill it to stop the brood |

First appearances are guaranteed at the start of their introduction wave; mixed hordes retain older enemies thereafter. Every tenth wave has a boss, alternating Reaper and Storm revenant once both are available. Waves continue indefinitely, with at most 28 active scripted infected and 160 enemies per wave. Stat growth is bounded. Corpses and loose loot are pruned. Distant stranded hunters can return at a breach after 20 seconds without progress; nearby attackers never teleport.

## A run

You receive a random MP9, MAC-10 or Nova, a sidearm, knife, flashlight, bandage, 300 salvage and three insight. Kills earn salvage, with a headshot bonus. A wave clear grants bonus salvage, full health up to each survivor’s upgraded capacity, a bandage, insight and refreshed caches. Grenades, mines, drones, armour and arcana use their ordinary controls. Ammo is finite; fabrication and recovery perks follow their stated rates and never create reserves for magical items that have none.

There is no mid-wave respawn or suicide escape. After a solo death or squad wipe, **Start a new run** resets money, insight, talents, modules, equipment, traps and drones. Your highest cleared wave persists locally or in the dedicated server's script store. Live runs are not checkpointed across a server process shutdown.

## Authoring

For testing, the server operator can opt into **Deadwatch dev mode** with `deadwatch.dev on` in the server console, or `rcon deadwatch.dev on` after authenticating in the game console. It defaults to off; joining with the development client alone cannot enable another server's cheats. Players can then use these lines in the game console (or omit `say` in chat):

```text
say !dwdev salvage 100000
say !dwdev insight 100
say !dwdev god on
say !dwdev god off
say !dwdev talents
say !dwdev upgrades
say !dwdev build
```

`talents` grants the entire talent tree at each node's maximum rank, including Command and hybrid nodes. `upgrades` grants all upgrade modules at rank five. `build` grants both trees in one command. These affect only your own build, cost no salvage or insight, and apply the normal gameplay effects immediately; Operative training follows on the next director tick. Repeating them does not stack extra bonuses. They bypass tree prerequisites and wave gates for the granted ranks; ordinary shop restrictions remain. Like the other cheats, they require server dev mode and reset on a new run.

Grants add to your own wallet/insight, keep normal talent prerequisites and prices, and are capped at 999,999 salvage / 1,000,000 insight. They do not count as earned salvage or affect anyone else's build. Invincibility also restores health when enabled; `!dwdev god` toggles it. A new run resets all grants and invincibility. `deadwatch.dev off` immediately removes cheat invincibility; enabling the mode again does not restore it. Ordinary players cannot enable dev mode or target another survivor with a cheat. No ammunition rules change.

`game.ts` is the director. `balance.ts` and `catalogue.ts` tune waves and equipment; `talents.ts` and `upgrades.ts` author both graphs. `progression.ts`, `combat.ts`, `infected.ts`, `presentation.ts` and `run-state.ts` keep mechanics, UI data and state separate. The shared plain-data bestiary is `../../src/sim/content/deadwatch-roster.ts`; core actor registries and the script use it together. Geometry is in `../../src/maps/quarantine*.ts`.

Run `bun tools/custom-games.ts` after script edits, and `bun tools/script-api.ts` after SDK changes. `bun run typecheck` also checks this game's sources. The tests cover spending, prerequisites, rank caps, actual firing and procs, fatal-hit recovery, specialised infected, accessible routes, deterministic snapshots and embedded-script replay. Existing ElevenLabs audio and radio mastering provenance remain in `../../assets/sounds/deadwatch/manifest.json`.
