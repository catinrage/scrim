# Wildcard

An ongoing 8v8 elimination circuit in Scrim. Each round deals a new game, fresh equipment and a matching arena.
Choose **Play → Wildcard → Start**, or open `?mode=wildcard&map=wildcard`. Solo defaults to you and seven bots
against eight bots. The built-in mode automatically loads its bundled SDK script in the client and dedicated server.

Read the card dealt under the score bar during the four-second preparation countdown. Everyone also carries a knife. Your kit has unlimited reserves, but guns
still need reloading. There are no respawns during a fight: fallen players spectate, and players joining mid-round
wait for the next deal. Friendly fire, armour, building and fog of war are disabled; equipment cannot be dropped
or picked up. Type `!wildcard` in chat to read the current game's rules again.

The mode is a game of rounds built on **Elimination**, the base round mode: the mode itself keeps the dead down
until the next round and brings everyone back for it, so a round stays one life each even without this script.
The last team standing wins a point in the running series. After four seconds, both teams return with the next
kit. Automatic selection uses a shuffled bag of all twenty-two games, with no repeats until the bag is exhausted and
no immediate repeat across bags. At the round's time limit, overtime draws a shrinking boundary around the arena
center and damages anyone outside it. After at most 30 more seconds, the team with more survivors wins; equal
numbers draw. Simultaneous elimination can also draw.

## The twenty-two games

Each game has its own isolated stage in **The Circuit**. Times below are the normal fight duration before overtime.

| Game / operator ID | Arena | Kit and rule | Time |
| --- | --- | --- | --- |
| Frag Factory · `frag-factory` | Demolition Works | Unlimited HE grenades; pull the pin, aim and release. | 85 s |
| Blade Garden · `blade-garden` | Overgrown Courtyard | Machetes, faster movement, no backup gun. | 70 s |
| Flashpoint · `flashpoint` | Refinery | Unlimited Molotovs to close routes. | 85 s |
| Golden Shot · `golden-shot` | Old Mint | Desert Eagles; any direct hit kills, seven shots before reloading. | 75 s |
| Rocket Rumble · `rocket-rumble` | Launch Complex | RPGs with unlimited reserves and faster reloads. | 85 s |
| Boomtown · `boomtown` | Freight Terminal | Pump shotguns and close corners. | 75 s |
| Longshot · `longshot` | Switchyard | AWPs and long sightlines. | 85 s |
| Grindhouse · `grindhouse` | Timber Mill | Chainsaws, endless fuel, faster movement and 150 HP. | 70 s |
| Afterburn · `afterburn` | Boiler House | Flamethrowers and 125 HP. | 75 s |
| Stormfront · `stormfront` | Induction Lab | Stormcaller staffs and 125 HP; chain lightning punishes groups. | 75 s |
| Laserworks · `laserworks` | Photon Array | Laser rifles in a night arena lit by practical lights. | 75 s |
| Shield Clash · `shield-clash` | Checkpoint | Riot shields and USP-S pistols; cover the front and flank. | 85 s |
| Arms Race · `arms-race` | Proving Ground | Glocks; every kill trades your gun up a rung: MP9, Nova, AK-47, Scout, Negev. | 80 s |
| King of the Hill · `king-of-the-hill` | Summit Plaza | FAMAS rifles and 125 HP; hold the ring with no enemy on it (each of you on it fills it faster, up to four) to take the round. | 90 s |
| Kingpin · `kingpin` | Penthouse | MP5-SDs; one player a side is the Kingpin (350 HP, a Negev, a bigger body). Drop theirs to win the round. | 85 s |
| Bloodlust · `bloodlust` | Crypt | MAC-10s and 125 HP; everyone bleeds 4 HP a second (never below 1), and every hit heals its shooter by what it dealt. | 75 s |
| Phantoms · `phantoms` | Hedge Maze | Silenced USP-S pistols at night with fog of war; nobody is seen beyond 5 m, and each shot reveals its shooter for 1.5 s. | 85 s |
| Roulette · `roulette` | Casino Floor | Everyone holds the same random weapon, rerolled for everyone every 8 s. | 80 s |
| Jailbreak · `jailbreak` | Cell Block | Silenced M4s; every kill brings back the killer's longest-fallen teammate on their pad. | 90 s |
| One in the Chamber · `one-chamber` | Saloon Street | Desert Eagles with one round and none spare; any hit kills, and each kill loads one more. | 80 s |
| Hot Potato · `hot-potato` | Fireworks Yard | Knives that hurt nobody; each side starts with a lit bomb (8 s fuse). Stab an enemy to hand it over; the carrier runs faster. | 80 s |
| Turncoat · `turncoat` | Embassy | AK-47s; whoever you kill gets back up where they fell, on your side, until the next game. | 80 s |

## Host or join

Use **Host a game → Wildcard** and share the address shown with friends. For a dedicated server:

```sh
bun run server --config=examples/wildcard/server.json
```

The preset listens at `127.0.0.1:4480`, allows 16 players, starts with 8v8 bots, and pauses while no humans are
connected. Join through **Join a server** or `?join=ws://127.0.0.1:4480&name=Ada`. For a LAN server, run
`bun run server --config=examples/wildcard/server.json --host=0.0.0.0`; friends join `ws://<your-LAN-IP>:4480`.
The preset's empty `scripts` list is intentional: selecting `wildcard` attaches the built-in game automatically.

## Operator controls

Use these in the server terminal, or prefix them with `rcon` in an authenticated game console:

| Command | Effect |
| --- | --- |
| `wc.next laserworks` | Queue that game for the next round; use any ID above. Overrides the automatic deal. |
| `wc.skip` | Draw the current round and advance after the round's end. |
| `wc.ready_time 6` | Set future preparation countdowns; default 4 s, range 2–15 s. |
| `wc.time_scale 0.75` | Scale future fight durations; default 1, range 0.25–3. Overtime still caps at 30 s. |

For example, `rcon wc.next golden-shot` followed by `rcon wc.skip` moves to Golden Shot after the break.
Players cannot use `wc.next` or `wc.skip` without operator access.

## Change the game

`game.ts` deals each round's game (on the mode's `round` "freeze" event), holds the freeze for its countdown
(`beforeRoundPhase`), and ends rounds its own clock and overtime run out on (`match.endRound`); it also owns the
equipment, HUD and operator commands; `games.ts` (and `potato.ts`) hold the rules of the games that play by more
than their kit, under each card's id, with what a bot should do in them; `bots.ts` steers throw-only games, those
games' bots and overtime. `catalogue.ts` re-exports the shared cards in `../../src/sim/content/wildcard.ts`.
Geometry lives in `../../src/maps/wildcard.ts`, `wildcard-stages.ts` and `wildcard-stages-more.ts`; card IDs must match their map regions.
The script shows the card in play to every client (`deal`, public); Wildcard's own HUD draws it
(`src/client/looks/mode-hud-wildcard.ts`, `src/ui/css/mode-wildcard.css`). See [visuals.md](visuals.md)
for the visual contract and review evidence.

After script or card edits, rebuild the embedded script and check the example:

```sh
bun tools/custom-games.ts
bunx tsc --noEmit -p examples/wildcard
```

`bun run typecheck` also checks these sources. Keep the script and map together when changing the deck.
