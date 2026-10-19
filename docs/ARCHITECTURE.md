# Scrim — architecture

How the code is laid out, how a frame flows, the contracts between parts, and who owns which file. Read
[PLAN.md](../PLAN.md) for *what* we build; this file is *where* it goes. Keep it current when a contract changes.

## Data flow

```
 Input ──► CommandSampler ──► Command (one per soldier per 1/64 s tick)
                                  │  the link (net/): commands and actions up
                                  ▼
          MatchServer: Sim.step(commands)  ── pure TS, seeded, deterministic ──►  SimState  (plain data)
                                  │  the link: the state (a patch) and the events, stamped, down
                                  ▼
          the client's replica Sim (never stepped): SimState, SimEvents (typed emitter + per-step log)
                                  │ events (after each tick, read-only)
             ┌────────────────────┼─────────────────────┬──────────────────────┐
             ▼                    ▼                     ▼                      ▼
      effects system        audio system         soldier rig system       HUD / UI system       ← ClientSystems
             │                    │                     │                      │                  (client/systems/)
             └──────────── draw(ctx, frame, DrawLists) ─┴──────────────────────┘
                                  │   entities, lights, shocks, decals, post layers, sky, fog
                                  ▼
                        FrameBuilder ──► FrameView ──► Renderer (WebGL2)
```

One rendered frame (`client/game.ts`, `Game.advance`):

1. poll the gamepad, update the aim point (cursor unprojected at chest height, or the right stick);
2. latch this frame's presses into the `CommandSampler` (no tap is lost between ticks);
3. what the settings ask of the match is dispatched as actions, once per change (`client/match-settings.ts`); then
   the driver (`client/replica-driver.ts`: the game's sim is a replica of its server's, and single player's server
   runs in the page — see "Client and server" below) makes the N ticks due; each tick: `Interpolator.capture(state)`,
   build the local command and send it, the server's `sim.step(commands)` (bots build their own commands inside the
   step; the sim eases its own weather and derives its dark rules there: `sim/environment.ts`), the replica patched
   to the new state, the tick's events re-emitted to the client's listeners;
4. the `Visibility` eye follows the local soldier's interpolated pose (where the fog system puts the GPU's eye);
   every system's `update()`; particles advance;
5. camera follows the interpolated soldier, leaning toward the aim point;
6. `FrameBuilder.build()` resets the draw lists and transient post layers, calls every system's `draw()`, culls and
   budgets lights, copies the smoke clouds from the sim → `FrameView` → `Renderer.render()`; `ClientContext.stats`
   records what was drawn.

**The sim boundary** (docs/plan M3: the sim's only inputs are tick-stamped, logged inputs). Besides the commands the
sim takes **actions** (`sim/actions.ts`: `setRules`, `setTimeOfDay`, `setWeatherTarget`, `addSoldier`, `give`, `reset`,
the debug `teleport` and `debug` operations …): `Sim.dispatch` checks one, logs it with the tick it takes effect on
(`Sim.actionLog`) and applies it as that tick starts; `Sim.rules` has no setter, and tests change rules with
`setRules(sim, rules)` (`tests/sim-fixtures.ts`). The hour, the moon and the weather are sim state (`state.env`), and
the rules that follow from them are the sim's to write. Client systems, the UI and the audio read a `SimView`
(`sim/view.ts`: frozen state, queries, events to subscribe to — typed on what a client may know, below) and change
the sim only by `ctx.dispatch(action)`; a sim function they call with the sim takes `SimRead` (`sim/context.ts`),
not `SimContext`. A match is built by
`createMatch` (`sim/recipe.ts`), which a headless server can call; a human's missing command is held for
`rules.commandHold` ticks (`sim/sim.ts` `CommandSet`). Checked by `tests/boundary-*.test.ts`.

**Client and server** (docs/plan principle 1, D1, D2, M7: single player runs through the same path as online play).

- **The server** (`server/match-server.ts` `MatchServer`; plain TypeScript — no DOM, no clock, nothing of the client:
  `tests/conventions.test.ts`) owns the authoritative `Sim` and is the only thing that steps it. It takes its
  clients' commands — each stamped with the server tick it is for, and taken as that tick is made
  (`server/command-buffer.ts`: see "The client's timing") — and actions, makes the ticks due from the time it is fed
  (`advance`, 64 Hz: `sim/fixed-step.ts`) and counts them (`steps`: the clock both ends speak of; the sim's own tick
  starts again with a restart), and after every tick — and after an action taken between two — sends
  each client the state it may have and the events since its last message, each with its `{tick, seq}`. Actions and
  the clock (pause, slow motion) are an *operator's* to ask for: single player's one client is one; a guest's are
  refused. It records the match it steps, or plays a replay for clients that only watch.
- **The link** (`net/link.ts`): two ends, `send` / `receive` / `close`, a reliable lane (what must arrive: the
  hello, actions, answers, a whole state — once, in order) and an unreliable one (what the next message makes up
  for: a tick's commands, and — on a link whose unreliable lane is one of its own, `LinkEnd.datagrams` — a tick's
  state: "The lane", below). Messages are plain data (`net/protocol.ts`). `net/loopback.ts` is the first transport,
  in-process; it can be told to round-trip every message through JSON or a structured clone, to hold deliveries for
  a later turn, to lose unreliable messages — and to take time (`net/conditions.ts`: latency, jitter and loss, each
  way its own, on a clock of the link's own; a *stream* loses nothing and stalls behind a lost message, as a
  WebSocket does, *datagrams* lose the unreliable lane's, let them overtake and may double them).
- **The state on the wire** (`net/delta.ts`, `net/delta-record.ts`): the server keeps a shadow of what each client
  last had; `diffInto(shadow, state, ticks)` answers a patch (plain data) and `applyPatch` writes it into the client's
  copy in place, so a soldier, an entity or an item that stays is the same object — as in a sim that is stepped.
  Equality is the canonical hash's, key order included. A **plan** (`net/delta-plan.ts`; the game's are made from the
  sim's own tables: `net/state-plan.ts`) says what the walk does with a record's field besides comparing it:
  - a field of the server's own (`sim/field-groups.ts`) is **not walked and not sent** — the copy has it at rest, or
    not at all (`ServerOptions.known`: every server but a test's that holds a replica against the sim itself);
  - one that **moves by itself** (`sim/field-steps.ts`: a clock, a timer, a place at its speed, a stride along its
    path) is in a patch only when it does anything else: the client takes the step as it applies the tick
    (`net/delta-steps.ts`; several ticks one after the other, as the sim took them), and one that would move and
    did not is sent once, as the value it has with a mark (`{ s: value }`), and **rests** on both ends until it is
    next sent without it. A declaration need only be right most of the time — whatever else a field does is found
    and sent — but must say what the sim does to the bit;
  - one with a **precision** (`sim/field-precision.ts`) is sent when the client's has come more than half a step
    from it, rounded: the shadow holds what the client holds (`ServerOptions.precise`: a server elsewhere — the
    player's own soldier stays to the bit, its prediction is put right against it).
  A new counter, a new speed, a new float is covered by declaring it in those tables. `tests/net-steps.test.ts` holds
  every client's replica to what its server holds that it has, tick by tick, over a match in every mode;
  `tests/net-steps-fuzz.test.ts` does it for records that hold anything at all.
  **A patch against an older state** (`net/delta-since.ts`; what states as datagrams need). The shadow still moves on
  a state at a time, but each walk is told the number of the state it makes and stamps what it changes — a field, a
  record made anew, a list whose members changed — and `since(shadow, base)` gathers everything stamped after `base`
  into one patch, which brings a copy that holds the base *or any state after it* to the state the shadow holds. No
  older state is kept: the stamps are what is needed of them. A field that moves by itself is said whenever a client
  at the base could not have stepped there (what it moves by changed in between; an axis of its path was said); a
  record made since the base goes whole, and a client that has it already keeps the object (`applyPatch` settles a
  whole value in place). A stream pays nothing for it: nothing is stamped while every client holds the state before.
  `tests/net-since.test.ts`: records that hold anything, and whole matches, to clients that lose up to 60 % of their
  states and say late what they hold.
- **The bytes** (`net/wire/`): `pack(message)` and `unpack(bytes)` for every message of `net/protocol.ts`, both ways.
  Lossless under the hash's equality and general over plain data — a key nobody listed travels inline — with a
  **dictionary** of the strings that repeat (the tables' field names, the event types, the registries' ids, and the
  words bot matches send most: `net/wire/words.ts`, made by `bun tools/wire-words.ts`), numbers in their shortest
  lossless form, a tag for each of a patch's shapes, a state as "the one after the last" on a link that loses none,
  an event of its usual fields as its values alone, a tick's commands as what changed since the last. The first
  message each way carries the format, the dictionary's hash — which covers the steps too — and the protocol: another
  build is refused with a sentence its player can read. `unpack` is fed by strangers: it never throws, never
  allocates by a length it has not held against the bytes left, caps depth and counts (`tests/net-wire-fuzz.test.ts`);
  a server closes whoever sends what is no message. The socket's link sends these bytes (`net/ws-link.ts`); the
  loopback hands objects over and packs them when asked (`copy: "wire"`, `?wire=wire`; `bun run test:wire` runs the
  loopback's suites that way). The same bytes in V8 as in Bun (`tests/net-wire-engines.test.ts`). At 5 v 5 a client
  is sent about 6 KB a second, events included, and sends 2 (`tests/net-budget.test.ts`: under 8;
  `bun tools/net-bytes.ts` says where they go).
- **The lane** (docs/plan M8b; `net/lane.ts`, `net/lane-server.ts`, `net/datagram.ts`): on one ordered stream a lost
  packet holds up everything behind it — at 2 % loss the player's commands miss 18 % of the server's ticks and the
  others stand in 12 % of frames (`bun tools/net-feel.ts 60 60 guest`). So the unreliable lane gets a lane of its
  own: **UDP beside the WebSocket**, in the desktop app (a page cannot open a UDP socket: the browser build keeps
  both lanes on the WebSocket, as before).
  - *The link.* The WebSocket stays for what must arrive and for what proves an end: once the server's hello is
    through, the client asks for a lane on it and is told a **token** (48 bits of the system's dice, this
    connection's alone) and the datagram port. Every datagram carries the token and a number; one with no such
    token, or a number seen before or too old, is dropped with no answer. (No encryption: it stops a blind spoof,
    not a listener on the path — as the WebSocket beside it.) **The client speaks first** — a probe every quarter of
    a second, which opens a home router's mapping — and the server answers each once, to where it came from, with no
    more bytes than it had; it never sends to an address that has not shown the token, and follows the newest valid
    datagram's address (a client that roams). An end that hears nothing for 2.5 s says so on the WebSocket and both
    lanes travel there again; the client goes on probing, and a client whose probes are never answered simply plays
    on the WebSocket. A datagram is 1200 bytes at most; a message that does not fit goes by the WebSocket. Each end
    counts what the other's datagrams lost (`LinkEnd.lane()`; `NetStats.lane`, `lossIn`, `lossOut`: the corner
    readout's loss is the lane's own count there, and the net graph says which lane the link is on).
  - *The states* (`net/protocol.ts` "States as datagrams"; `server/sending.ts`, `net/chain.ts`). Each state has its
    number (`count`), says the state its patch is against (`from`), and a client's commands say the newest state it
    holds, the events it has heard, the states that never came and whether one waits (`have`, `heard`, `lost`,
    `waits`). The server makes each patch against a state the client is **expected to hold** — the state before on a
    link that has lost nothing (a state then costs what it costs on a stream), one to three states further back on
    one that loses, as many as make a longer run of losses rare at the share it has been losing (`Seat.spare`,
    `spareFor`) — and against what the client **said it holds** when it says it waits; `ServerOptions.bases:
    "acknowledged"` (`--bases=acknowledged`) always does the latter: nothing ever waits, and every change is said
    again for a whole round trip. The client takes a state when it holds its base or any state since, keeps one
    whose base is still on its way, drops one no newer than it holds. An event travels as often as a change does,
    waits on the server until it is heard, and goes again when it is known to be lost: each is heard once, in order.
    What must arrive goes on the reliable lane, and what follows stands to it: a whole state, an answer, who the
    client is, a match that started over, a client that has said nothing for 40 states. The world is drawn a tick
    further behind for ten seconds after a state was lost (`LOSS_CUSHION`): a state lost is a state a whole tick late.
  - *The sockets.* A server listens on the UDP port of its WebSocket's number (`server/udp-host.ts`: `--udp=PORT|off`;
    `--udp-loss=SHARE` drops datagrams on purpose, to try a lossy lane; `/status` says the port). The desktop app's
    main process holds the client's socket (`desktop/lane.ts`, `lane-socket.ts`) and carries datagrams between it and
    the page over the bridge, as bytes: **the page names no address** — the socket is connected to the server the
    page's own WebSocket went to (the window watches its requests) at the port that server says in its `/status`
    (asked by the app) — only bytes of a datagram's size that say they are a lane's cross, 512 a second at most, and
    the socket goes with the match. **Hosting over the internet** therefore needs the port forwarded for TCP and
    UDP; with TCP alone every client plays on the WebSocket.
  - *Measured* (`bun tools/net-feel.ts 60 60 guest`, ping 100 ± 10): the lane at 2 % loss holds 0.1 % of ticks and
    stands in 0.0 % of frames, at 5 % in 0.1 % (one frame at a time) — against 17.7 % and 12.5 %, 33.4 % and 25.2 %
    on one stream; the player's own prediction is exact in 98.3 % of states either way (88.6 % and 73.5 % on the
    stream). Bytes at 5 v 5 (`tests/net-budget.test.ts`; `bun tools/net-bytes.ts`): 5.75 KB a second on the
    stream; as datagrams 6.6 on a link that loses nothing (the datagram's head and the state's own numbers), 11.2 at
    2 % loss and 12.0 at 5 % — every change travels two to four times while the link loses; against what was
    acknowledged 13.4, 16.8 and 20.9 at a round trip of 50, 100 and 200 ms, whatever is lost.
  - *Proved* by `tests/net-lane.test.ts` (the lane's two ends in one process, `net/lane-loopback.ts`: coming up,
    blocked, falling back and coming back, roaming, too large; four thousand datagrams of anything at all, probes
    with tokens nobody has, datagrams heard on the way and sent again whole, cut short or from elsewhere, a flood:
    nothing changes, nothing is answered, nothing throws), `tests/net-lane-states.test.ts` (real servers and
    replicas on links that lose up to half of their datagrams, double and reorder them: a replica that takes a state
    is what its server held for it, every event is heard once and in order), `tests/net-udp.test.ts` (the same over
    real sockets of this machine), `tests/desktop-lane.test.ts` (the app's relay, the bridge, the page's end), and
    `bun run desktop:net` with `SCRIM_NET_UDP_LOSS=0.05 SCRIM_NET_LANE=datagram SCRIM_NET_HOST=<WSL's address>`: two
    apps and a server, each app saying its lane and each one's walk in the other's picture.
- **The replica** (`net/replica.ts`, `client/replica-driver.ts`): the client's `Sim` is never stepped (`step`
  throws). `ReplicaDriver`, the game's `SimDriver`, loads the hello's snapshot, applies each state, then re-emits its
  events through the replica's emitter with the server's stamps: every client system, the UI and the audio run on it
  unchanged. Commands and every `ctx.dispatch` action go up the link.
- **Single player** (`client/listen.ts`): the game makes a `MatchServer` in the page, a loopback link and a
  `ReplicaDriver`, and the server is stepped *inside the client's frame*, tick by tick: the tick's commands are
  sampled, sent, stepped, and its state and events are back before the frame goes on. Nothing waits: a command
  sampled in a frame is in that frame's picture, and an action is answered before `dispatch` returns. Decided by
  measurement against predicting the local soldier (`bun tools/loopback-bench.ts [--node]`: the same picture frame
  for frame and no frame of delay, where prediction with the server on its own clock shows everything but the
  soldier's own movement a frame late and costs more). What it costs is one walk of the state a tick (the diff).
  `tests/loopback-game.test.ts` plays a session in every mode both ways: the same picture, state, events and sounds,
  frame for frame. The sim stepped in the page (`LocalDriver`) stays for one release behind `GameOptions.local`
  (`?local=1`); `?wire=json|clone` round-trips every message.
- **Tests and the debug API** write to the sim that is stepped, never the replica: `Game.authority` (the server's
  sim; `__scrim.game.sim` is that one), and `Game.sync()` shows the replica what was written (the game does it at
  each frame's start once the sim was handed out). A test that sets its scene by hand — a soldier armed or moved,
  `applyDamage(sim, …)` — does it in `game.authority`; a headless game's replica is watched
  (`tests/game-fixtures.ts`: `watchReplica`), and a frame after `game.sim` was written to throws, naming this.
  The way to that sim is **the debug channel** (`client/debug-channel.ts`: `Game.debug`), which a game has only as
  the operator of a match stepped in its page — below.

**The client's timing** (docs/plan M8a; `src/client/net/`, kept by the replica's driver when whoever opens the
match says its link takes time: a join over a socket does, and so does `?ping=…&jitter=…&loss=…`, where the server
stays in the page but runs on real time behind a loopback that takes time — `client/net/lag.ts`). Alone, with a
server in the page and no delay, none of it runs: the frame steps the server, as above. Three instants are drawn in
one picture, all counted in the server's ticks:

```
   the others, their events          the server's clock            the player's commands,
   (the replica, shown)              as seen from here             its own soldier (predicted)
 ────────●───────────────────────────────────●───────────────────────────────●─────────► ticks
         ◄── 2 ticks + jitter + ½ ──────────►◄── the round trip + ½ tick ───►
```

- **The server's clock** (`server-clock.ts`) is read off when the states arrive: the client counts ticks of its own
  from real time, and the quickest state of the last 2 s (128 states) says where the server's clock is as seen from
  here. Nothing is compared across the link but tick numbers.
- **The world, a little in the past** (`playout.ts`). States wait as they arrive and are shown at the server's beat,
  each applied to the replica whole and its events heard then — so bodies, things, shots, hits and steps are on one
  timeline however unevenly the states came, and no event is heard before its state. *How far behind*: 2 ticks
  (31 ms: one state to blend toward and one to spare), or 1 tick + the latest a state came of late + ½ tick when the
  link jitters (40 ms at ± 10 ms). A state more than 4 ticks (62 ms) late is a **stall**, not jitter — a stream
  sending a lost segment again — and the buffer is not sized for it: with under ½ tick known ahead the play-out slows
  (the bridge), and at the newest state it stands. Nothing is ever drawn past the newest state: no body is carried
  on into a wall. When the states come again it runs up to 1.5× until it is back (more than 24 ticks behind: it
  jumps). `Game` captures for its interpolation when the driver says a new tick's state is about to be shown
  (`SimDriver.capture`), not when it samples a command.
- **The commands, a little in the future** (`command-clock.ts`; `server/command-buffer.ts`). Each command is stamped
  with the server tick it is for and sent with the last two repeated (three ticks a message: two messages lost in a
  row lose no command). The server keeps each under its tick and takes it as that tick is made — once, in order, on
  time or not at all: a late one is dropped and the tick holds the soldier's last command (`rules.commandHold`); one
  stamped more than 32 ticks ahead is refused (`tests/server-commands.test.ts` is the proof). With every state the
  server says how early the latest command came (`lead`); the client runs its command clock ahead by the most the
  link needed in the last 6 s (384 commands) and ½ tick — the round trip, the frame a command waited for, a repeat
  that made up for a loss — stalls left out as above. It starts 10 ticks ahead and settles on the server's first
  words; ahead of its aim by more than a stall's length (the server's own clock fell behind: its host froze, and
  the ticks it dropped are gone) it stands until the aim has caught up. A server whose host has no clock
  (`ServerOptions.now`) says the latest a command may have arrived, so the client errs toward a tick more lead,
  never less.
- **The player's own soldier, now** (`prediction.ts`, on `sim/predict.ts`). The soldier's own step — aim, stance,
  movement, and its hands: the item's timers, a switch, a reload, a round fired, a pin pulled and a throw — is taken
  on a copy for every command as it is sampled; every state shown, the copy is made afresh from the server's soldier
  and stepped through the commands sampled since (eight or nine at ping 100). The copy's body and hands are written
  into the replica's record and taken out before the next state is applied (`prediction-record.ts`: the flat fields
  `BODY` and `HANDS` by value; what is held — its items, its picks, a channel — as records of the prediction's own,
  so the server's lists stay the very objects the next patch is applied to), so the camera, the crosshair and its
  bloom, the HUD's rounds and reload, the rig and every system read the predicted soldier unchanged; the picture
  blends the body between its own two ticks (`Interpolator.own`). A correction of the body is eased in (what is left
  falls to a third every 50 ms); one of 1 m or more is a move by fiat — a respawn, a jump, a seat — and is taken at
  once. The hands need no easing: every replay starts from the server's own count and timers, so a round the server
  never fired is back in the magazine when its state is shown — a count that corrects — and a reload goes on from
  where the server has it, never one that starts again.
- **What it says, at once** (`prediction-events.ts`). What the predicted step says of the soldier's own body and
  hands — a footstep, a change of stance, the torch; a shot (its flash, its sound, the casing, the kick) and its
  rounds' lines, a dry click, a reload's stages, a switch, a pin and a throw, a swing, the scope, a charge, a
  channel — is handed to the replica's listeners the first time its tick is stepped (stamped `PREDICTED`: a `seq` no
  server's event has), and the server's own copies, a round trip later, are not heard again (`Timeline.unsaid`): the
  body's by their tick; the hands' each paired with the oldest of its kind the prediction said within a few ticks of
  it (`HANDS_EVENTS`: up to 6 ticks after or 2 before for a round, 16 either way for what comes once in a while), a
  round's line with its shot. So a shot the server never made passes — nothing answers it, no hit comes — and one
  the client never predicted (the server fired a held command) is heard from the server's word, as before. Where a
  round went — its impact, the hit, the harm, the kill — and everything else a step does to the world or to another
  body is the server's word, late (`SERVERS_WORD`; `tests/sim-predict.test.ts` holds every event a predicted step
  can emit to one list or the other). The predicted tracer is for show: the count of its rounds that a round's
  scatter is drawn by (`shotCount`) is the server's field, never sent, and the prediction counts its own — the same
  number from a fresh soldier's first round until one side makes a round the other did not, and from then the
  tracer's scatter is its own, within the cone. What its round struck comes in a later frame than its shot, one that
  shows no shot of its: the tracer clocks know a predicted shot by its stamp (`HeardShots`: `client/tracer.ts`, the
  effects' and the audio's) and time such a blow from the player's own muzzle — never from where an unseen shooter's
  shot rang out in that frame (`tests/tracer-own-shot.test.ts`).
- **What it throws** (`prediction-stand-ins.ts`). The predicted step makes the grenade and keeps it out of the world
  (`InertContext.spawned`); what flies as a thrown thing does gets a stand-in: a projectile record of the client's
  own, under an id no server gives (`STAND_IN_IDS`), flown by the sim's bounce physics against the map at three
  quarters of its true pace. Until the server's `throw` answers the prediction's it is an entity in the replica's
  world like any other (put in as the copy is shown, taken out before a state is applied); from then its flight is
  shown in the server's own record of the grenade, which the picture draws as it stands (`Interpolator.ahead`),
  slowing by how far ahead it is until the server's has flown as long — then the record is the server's again, and
  the centimetre or two between them is eased in. One grenade is drawn throughout, never going back, with no step in
  its pace; a throw the server never made is gone after 0.75 s. What is launched (a rocket, a launcher's grenade)
  has no stand-in: `launch` is the server's word.
- **Still the server's, a round trip and the buffer late**: being hit, death and respawn (the prediction begins
  again with the state that shows the soldier up: its first shots after a respawn are heard from the server's word),
  seats, a beam or a stream, what is launched — and a portal's transit: the body waits at the mouth for the server's
  word (`LEAP`; `tests/net-portal.test.ts`), and its held keys turn then.
- **What it aimed at is what is judged** (lag compensation, docs/plan M8.7: `sim/rewind.ts`; the server's part in
  `MatchServer`'s `gather`). Every command message says which tick of the server's its player's picture showed
  (`CommandsMessage.seen`, to 1/256 of a tick); the server writes the picture's age into the command it hands the
  sim (`Command.rewind`: the command's tick less `seen`, in ticks with their fraction — a `rewind` a client wrote
  itself is struck out), and for that soldier's step what strikes at once — a round, a beam, a blade — is judged
  against the other bodies where each stood that long ago, between two ticks of its trail (`Soldier.trail`: x, y,
  crouch and aim as each of the last 16 ticks ended; the server's group, and in the state — the hash, a snapshot and
  a replay carry it, so a recorded match judges the same shots the same way). The shooter's own body is where the
  server has it; what is hit is hurt now, and the blow lands on the body as it stands now (`Target.dx`, `dy`);
  hearing, sight and everything that flies are the present's — and so is every thing that is not a soldier's body: a
  dummy, a drone, a vehicle's hull have no trail, and are judged where they are. Never further back than 200 ms
  (`REWIND_MOST`, the command's own check: a client that claims an older picture gets the cap), than the trail
  holds, than the body's present life or across a jump of it; never for a bot, nor where the picture is under a tick
  old — alone, with the server in the frame, no command says what it saw. No trail is kept until a command first
  asks (`SimState.trailsFrom`), so a match without delay is the same bits as before: single player, and every golden
  script. `ServerOptions.compensate: false` turns it off.
- **Measured** (`tests/net-timing.test.ts`, `tests/net-duel.test.ts`: a twitchy player among fighting bots, the
  server on its own clock; `tests/net-hands.test.ts`, `tests/net-throw.test.ts`, `tests/net-rewind.test.ts`: the
  hands, a throw, lag compensation; `tests/net-join-game.test.ts`: the real `Game`, a guest of a dedicated server;
  `tests/net-socket-timing.test.ts`: through a real socket — all on clocks the tests hand in, none the machine's;
  `bun tools/net-feel.ts` prints the tables, link by link): at ping 50, 100 ± 10 and 150 the predicted body is the
  server's to the bit but where another body is bumped or a blow slows it (98–100 % of ticks; corrections under
  10 mm at the 99th percentile), no command late, a remote body drawn on the server's path at its own speed, never
  standing. At 100 ± 10 with 2 % loss *as datagrams* the same. *On one stream* a lost message stalls what follows: a
  sixth of the ticks are made on a held command and the corrections reach 0.12 m at the 99th percentile (eased), the
  picture stands in an eighth of the frames and catches up at 1.5× — the transport's doing (D6), not mended by a
  bigger buffer, which would delay the player's own hits by as much. *The hands* (a busy player: bursts on the run,
  reloads, the sidearm, a grenade): at ping 50, 100 ± 10, 150 and 200 ± 40, and with 2 % loss as datagrams, the item
  in hand, its rounds and its reload are the server's on every tick, and every shot, reload, switch and throw the
  server made was heard once, at once — none late, none twice, none the server never made. On one stream with 2 %
  loss the rounds agree on 98.9 % of the ticks, never more than one off, and a press whose command came after its
  tick is lost with it (a shot and two switches in a minute: heard, and taken back). A grenade at 100 ± 10 leaves
  the hand 150 ms before the server's own is shown, and the picture has gone over to that within 1.4 s. *Lag
  compensation* (single rounds held on a body running across the picture 8 m away — struck with it, and without):
  ping 50, 100 % and 8 %; 100 ± 10, 100 % and 0 %; 150, 100 % and 0 %; 200, 97–100 % and 0 % (the picture is 256 ms
  old there: the cap, and the body's width covers the rest); 300, 0 % and 20 % — beyond the cap nothing is gained.
  The one shot at pays for it: struck up to 0.7 m past the corner it ran behind at ping 100 and 1.14 m at 200 (the
  cap: 12.8 ticks of running, and its radius); a client that lies about its picture gets what the cap allows (0.92 m
  on a link whose honest reach is 0.19 m). The fraction is worth its bytes: aimed 0.25 m off a running body's
  centre, whole ticks strike 91–97 % and the fraction 99 %. Input to picture for the player's own soldier and its
  own shot: as alone (0 frames at 60 a second, 0.67 at 165). A frame's JavaScript (V8, a machine shared with other
  work): the prediction's own — a state's replay is most of it (the soldier copied, the world's index brought up to
  date, eight ticks stepped) — is about 0.5 ms a frame at 60 a second and 0.2 at 165 (0.46–0.65 and 0.16–0.23 over
  the runs), the hands about 0.1 ms a state shown of it (0.05–0.13); the whole frame against alone
  (`bun tools/loopback-bench.ts [--node]`, the `lag` way) is within that bench's noise there, 0 to 0.5 ms more. The
  net graph (`ui/net-graph.ts`, `?netgraph=1`) shows the link; `bun tools/shot.ts net-hands` is the hands seen,
  frame by frame at ping 150.
- **Everyone's ping** (the scoreboard's PING column; `server/latency.ts`, `ui/scoreboard.ts`). The server measures
  each client's round trip itself: four times a second an `echo` goes out with a key the client could not foresee
  (`ServerOptions.random`: a server process hands in the system's dice) and comes back at once (`echoed`); the
  figure is the quickest of the last two seconds, in whole milliseconds, 999 at most. Measured, not reported: a
  watcher sends no commands and has no figure of its own to report, and a reported one is whatever its client says —
  here a client can answer late and read slower than it is, never quicker (an answer nobody asked for, a second one,
  or one that is none changes nothing). About once a second every client in the match is told the figures that
  changed, by soldier (`latency`: `SimDriver.latency`, `ClientContext.latency`); a bot has none, a player whose link
  is down and whose seat is held reads `LATENCY_AWAY`. It is real time, beside the roster: never in a state, a
  replay or a hash (`tests/server-latency.test.ts` holds the state, its hash and the replay to be the same with the
  measure and without). A host without a clock — a match stepped in its client's frame — measures nothing, and the
  column reads "–" for a human there; on a simulated link (`?ping=`) the server has the link's clock. The column's
  amber and red are the corner readout's bounds (`ui/net-info.ts` `PING_POOR`, `PING_BAD`). To see it:
  `bun tools/shot.ts net-ping` — a real server, the page over a link of 64 ms (`?join=…&ping=64`:
  `net/conditioned.ts` makes a real link's end take time) and two headless clients over worse ones.

**A server of its own** (docs/plan M8a; `bun run server`: `server/main.ts`; README "Host and join"): a headless
process hosts one match (`server/dedicated.ts` `Dedicated`: a `MatchServer` with the interest filter on for every
client, its operator too) on WebSockets (`server/ws-host.ts`) and, for each client's unreliable lane, on the UDP
port of the same number (`server/udp-host.ts`: "The lane"), stepped at 64 Hz by a drift-corrected loop
(`server/loop.ts`), configured by a small file and the command line (`server/config.ts`). `src/net/ws-link.ts` is
the client's end of the same `Link`: both lanes on one socket (a frame is the lane's letter and the message's
JSON), a size limit each way, a rate limit on what a client sends, an origin check for pages
(`src/server/door.ts` `originAllowed`), and closes that say why (`CLOSE`).

- **Joining** is three steps. *Hello*: the client's first message (`JoinMessage`: protocol, content hash, name, an
  admin token or none) is judged at the door (`door.ts` `judgeHello`); a client that may not come in is told why in
  words it can show (`RefusedMessage`) and the link closes. *A seat that waits*: let in, the client gets the
  server's hello (`HelloMessage.waiting`, `.server`: its name, its map's hash) with the match as nobody's player
  may see it (`sim/interest/lobby.ts`: the public fields, the world as it opened, the roster — no body), and is sent
  nothing more — but how the sides stand, as that changes (`SidesMessage`). *Ready*: once its map and programs are
  loaded and its match is shown the client says so (`ReadyMessage`; `SimDriver.enter`), the server puts its player
  in (`ServerOptions.seated`) and its next state is whole and says who it is (`StateMessage.you`). Until then it has
  no body: nothing can hurt what is not there.
- **The team pick** is part of the ready step (M9): the waiting hello says how the sides stand (`HelloMessage.sides`:
  the people and the bots on each, the people it takes), `ready` may name the side to play for, and a side that is
  not given — it is full, the match has none to pick — is answered in words (`SidesMessage.refused`): nothing is
  done, the client waits on and says `ready` again. The page asks its player as the match shows
  (`client/session/pick.ts`, `ui/shell/pick-screen.ts`) unless the join named a side (`JoinRequest.side`); a
  free-for-all asks nothing.
- **Seats** (`src/server/seating.ts`): the match is its recipe's bots; a player takes the newest bot's place on the
  side it asked for — none asked for: the side with the fewest players, then the fewest bodies — and gives it back
  on leaving, by the sim's own `removeSoldier` / `addSoldier` between two ticks. A side takes as many people as its
  recipe gave it seats, and never fewer than an even share of the players the server lets in. A restart deals the
  seats again by the roster's order — each on the side it was on — and says `you` anew.
- **An empty server waits** (`ServerConfig.idle`): with nobody playing `Dedicated.advance` makes no tick, and the
  match goes on from where it stood with the first player who is in it; `--idle=run` plays on. The wait is a pause
  of the match's clock (`Dedicated.settle`: `MatchServer.pace(0)`, and 1 again), said to every client — those that
  wait too —, so the time a client keeps of the server's clock stands with it however long its player takes to
  load and to pick. A test or a tool that counts an empty server's ticks says `idle: "run"`.
- **A game hosted from the desktop app** (D2, M9) is the same server as a child process: `server/main.ts` compiled
  to a program (`tools/server-build.ts`; `server/program.ts`), started by `desktop/host.ts` with an argument list
  made from a setup the bridge has checked (`src/client/desktop-api.ts` `cleanHostSetup`), `--hosted` and a fresh
  admin token in its environment (one server at a time: an asking that finds another still ending waits for it).
  The server says one line once it listens (`server/announce.ts`: its port, the addresses to give) and ends when
  its standard input closes or says `stop` (`server/parent.ts`), or when its host has left — its clients are closed
  with `CLOSE.HostEnded`. The page's session has it hosted and joins it as its
  host (`client/join/host.ts`; `Session.hosting` is what the pause menu's addresses are read from). A mode says as
  data whether it can be hosted (`GameModeDef.link`).
- **Who may do what**: the match's operator is whoever joined with the server's admin token, nobody without one.
  A guest's actions are refused by the server (all but its own skin), and so are its clock requests; the client's
  side hides what it may not use (`ClientContext.guest`: no sandbox panel, no Restart, its settings follow the
  match's rules). A player's own menu never pauses a server's match — its operator's neither; the pace an operator
  sets on purpose is still honoured.
- **What a server does not trust** (track S; `tests/server-hardening.test.ts`): an action whose type is none — a
  word every object answers to as well — answers nothing (`sim/actions.ts` `refused`; `modes()` has no prototype);
  whatever throws while a client's message is handled closes that client's link and is logged, never the server's
  end (`ws-host.ts` `onFault`); the admin token is judged before the room, so guests that fill a server do not keep
  its operator out; a guest that waits has `READY_WAIT_MS` to say it is ready, then its place is free again; and a
  line of the log is one line whatever a client's words hold (`server/log-line.ts`).
- **The client** joins through one function, `Session.join(request)` (`client/session/session.ts`; the menu's Join
  a server, `?join=ws://host:port`, the console's `connect`): `client/join/join.ts` `joinServer` asks the server and
  answers a `JoinedMatch` whose `open` a `Game` is built on like any match (`GameOptions.open`), or a `JoinFailure`
  (unreachable, refused, version, closed) the join screen shows. `connecting` and `failed` are screens of the
  session's machine (`client/session/machine.ts`); a link lost while the match loads or is played ends there too.
- **An answer later**: over a socket `dispatch` answers `undefined`; whoever needs what an action did asks by
  `ClientContext.request(action, answer)` (`sim/actions.ts` `Request`), heard when the server's word is shown —
  before the call returns in a match stepped in the page.
- `tools/net-client.ts` is a client with no page (the tests of the server play through it, on real sockets:
  `tests/net-server.test.ts`); `tools/net-soak.ts` a server under ten of them; `bun run desktop:net` two desktop
  apps in one match (`desktop/net-check.ts`); `bun run desktop:host` one app hosting and the other joining the
  address it shows (`desktop/host-check.ts`); `bun tools/server-check.ts` the server program by itself.

Seams left for what is not built yet:

- **The per-client filter** (who may know what: `sim/interest/`): one function on the server's send side,
  `ShareFilter` (`server/seat.ts`), reached through `MatchServer.stateFor(seat, events)`. Given the seat (whose eyes:
  `soldier`, which follows a take-over) and the whole (the sim's own state, the events since the last send) it
  answers the share that client is sent; the share is diffed against that client's own shadow, so nothing else
  changes on either end. It is asked once a client a send: after every tick, after anything else that changed the
  match (an action between two ticks), and as the client joins (no events then) — a filter with a memory (what a
  player has seen) is moved on every tick, keeps it under `seat.id`, and drops it when the server says the client
  has left (`ServerOptions.left`). The match's interest filter is that function, and the page's server is made with
  it (`client/listen.ts` `shares()`: `filter = interestFilter(undefined, exempt)`, `left: filter.left`): every
  client is sent its own player's share — but one that runs the match (an operator: single player's own client),
  which is sent the whole (`tests/server-interest.test.ts`: three clients on round-tripping links, each replica
  exactly its share; `tests/interest-wired.test.ts`: a guest beside the host, and the real `Game` filtered).
  **Single player is not filtered by default**: `GameOptions.filtered` (`?filtered=1`) sends the page's own client
  what a guest gets, and `tests/interest-same.test.ts` holds that picture to the whole one's. No client code reads
  what a filtered client is not sent any more ("What a client may read", below); what making it the default still
  waits for is listed there.
- **The lane's loose ends** ("The lane", above): a state that arrives after a newer one was taken is dropped, though
  the play-out could still have shown it — on a link whose jitter is more than a tick's length that reads as loss,
  and is paid for like loss; a record that comes into view is sent whole each time its state is said again (a body
  seen is 300 bytes: a record's difference from its kind's default would be a third); the browser build has no
  datagram socket (WebTransport would give it one). **Reconnecting**, **spectators** (a seat with no soldier is sent
  everything: on a server that is a choice to make) and a **server browser** (`/status` answers what one would list)
  come later.
- **What is still late for the player** (after M8b-1): where its round struck and what it did — the impact, the hit
  mark, the harm, the kill — come with the server's word, a round trip and the buffer after the click, and a
  tracer's flight is still counted on top of that for its own rounds (the three tracer clocks — `client/tracer.ts`,
  `effects-core.ts`, `audio/cues.ts` — would start a predicted round's flight at its click); a beam, a stream and
  what is launched (stand-ins fly only what is thrown); its first shots after a respawn; seats and portals. An
  impulse — a switch, a reload's key — whose command arrives after its tick is lost with it (`CommandBuffer`: on
  time or not at all): a stalling stream does that to a press now and then (2 of 15 switches in a minute at 2 %
  loss) — on the WebSocket alone; the datagram lane ends the stalls ("The lane"). **Lag compensation rewinds soldiers'
  bodies alone** — a drone or a vehicle crossing the picture is still led by the ping — and **its cap is flat**: 200
  ms for every client — exact up to about ping 150, and what a client may claim whatever its link; a cap from each
  link's measured delay would take a liar's reach down to its honest one. **The spread is no secret**: a round's
  scatter is a hash of its soldier's id and the count of its rounds (`shotJitter`), and whoever fires can count —
  the prediction does. Hiding it takes a number only the server has in that hash, which changes every recorded shot
  (the golden master re-recorded).
- **Permissions**: what the operator may do (`Seat.operator`) is whole today — every action, the clock, the debug
  operations; a set of them (a moderator's kick without the sandbox's tools) would be named in the server's
  configuration.

**What a client may read** (docs/plan principle 6; M7's closing): only what a client is sent, and that is a fact
of the types.

- **The view's type** (`sim/known.ts`): what client systems, the UI and the audio are handed (`SimView`) is the
  sim's records cut by the field-group tables themselves (`sim/field-groups.ts`, read as types: the type and the
  wire cannot drift). A **server** field — a bot's mind, the dice, the shot counter that seeds a spread, the ledger
  of who is owed a kill, a decoy's script, a grenade's fuse — is not on it: reading one from client code does not
  compile. A **team** or **owner** field is there, perhaps absent (`KnownSoldier.armour?`): `ownSoldier(view,
  localId)`, `isOwn` and `ownThing<E>(thing, mine)` narrow to the records that have them (`OwnSoldier`, `Own<E>`),
  and what reads one of anybody else's says what it does without it. A rule a server and a client both ask
  (`friendly`, `held`, `interactable`, `predictStrike`, a kind's `extent`, `body`, `interact.can`) is written
  against `SimRead` and the known records (`sim/context.ts`), which the sim's whole records pass as; a question of
  the whole — the filter, a bot, a blow, whose a raised tile is — takes `SimWhole` or `SimContext`, and a client
  cannot call it.
- **What a reader needed became state in the right group**, set by the sim: who is noticing a soldier
  (`Soldier.noticedBy`, owner — `sim/guards/noticed.ts`: Heist's fan is drawn from the thief's own list, for the
  guards it perceives; no guard's mind is read); a thrown thing's `armed` and `bounces` and a station's `restock`
  are presence, a pickup's `age` and a drone's `dropIn` their owner's (`tests/interest-readers.test.ts` plays each
  behind the filter).
- **The debug channel** (`client/debug-channel.ts`): what only the server knows reaches the client side one way.
  `Game.debug` — the sim that is stepped (`sim()`), and every living body with what its mind is at (`bodies()`) — is
  made from `SimDriver.authority`, which a `ReplicaDriver` gives only to the operator of a match stepped in its
  page (single player, filtered or not). A guest's game has none: `Game.authority` throws, and the debug API shows
  the client's own sim. Client systems get its facts by type alone (`ClientContext.debug?`: the debug overlay's
  bodies), never the sim; the scenarios that read a bot's mind read it through `__scrim.game.sim`, as before.
- **Held by** `tests/boundary-known.test.ts` (the type: a block of `@ts-expect-error` lines; the tables; lints
  over `src/client`, `src/ui`, `src/audio` — no whole record named, no function imported from the sim that takes
  the whole (a server-group reader), "mine" asked of the local player only, the channel reached by type alone),
  `tests/debug-channel.test.ts`, and `tests/interest-whole.test.ts`: every mode on the real HUD and audio, sent
  the whole and filtered — nothing thrown, no ghost drawn, the HUD's print the same.

**What is left before single player is filtered by default.** Then the fog of war is the server's — a client draws
what it holds — and two things a client is handed whole today must be the server's to cut first:

1. **The marks of a fight nobody saw are a client's memory, not world state.** Blood (pools, smears, on walls),
   scorch and soot, craters, bullet holes and burns are stamped into the decal map by the effects *from events*
   (`hit`, `death`, `impact`, `explode`, `beam`, `stream`): `client/systems/effects-pools.ts`,
   `effects-wall-blood.ts`, `effects-impacts.ts`, `effects-blasts.ts`, `deployables-blasts.ts`,
   `effects-launchers.ts`, `effects-mortar.ts`, `beams.ts`, `stream-fx.ts`, through `effects-decals.ts`
   (`DecalQueue.add(stamp, hidden)`: a mark made where the eye cannot see waits until it does) into
   `render/decals.ts` and `render/melt.ts`. A client sent the whole hears every event and finds a room as the fight
   left it; a filtered one is not sent what it could not perceive, and finds it clean. The marks must be state:
   appended to `sim/state.ts` where the sim deals the blow (`sim/items/hitscan.ts`, `sim/projectiles/blast.ts`,
   `sim/damage/damage.ts`), grouped in `sim/field-groups.ts` as the world's presence, learnt on sight and then
   remembered like a tile (`sim/interest/tiles.ts`, `knowledge.ts`, `state-for.ts`), and stamped by the client from
   the state it holds (the `hidden` queue goes). They enter the hashed state: the golden master is re-recorded.
2. **A body known only by ear, by its light or by its team's sight is sent as a body.** `sim/interest/bodies.ts`
   (`bodyGroups`: `BY_EAR`, `BY_LIGHT`, a team's sighting; `bodyCopy`) sends it with its whole presence — where it
   stands, how it aims, its hit points, its stance, what it carries — so that it can sound, or its light be drawn,
   and the client's own fog keeps it undrawn (`client/visibility.ts`, `client/systems/soldier-presence.ts`). With
   the fog the server's, that is a body to draw. Each needs a coarser record of its own: of one heard, where it
   sounds and what (`audio/spin-loops.ts`, `engine-loops.ts`, `fire-loops.ts`, `status-sounds.ts`,
   `work-sounds.ts` follow `state.soldiers`); of one known by its light, the lamp — where, which way
   (`client/systems/soldiers.ts` lights every torch in the state); of one its team sees, the sighting the radar
   draws already (`state.sightings`: `sim/team-sight.ts`, `ui/radar-contacts.ts`). The records and their groups in
   `sim/state.ts` and `sim/field-groups.ts`, their types in `sim/known.ts` (no client may take one for a body), the
   cut in `sim/interest/bodies.ts` and `ear.ts`; `tests/interest-oracle.ts` (`knows`: "team", "ears", "light") and
   `tests/interest-matches.test.ts` hold it.

Smaller, each a difference between the two pictures today (everything else is held the same by
`tests/interest-same.test.ts` and `tests/interest-whole.test.ts`):

3. **Owner fields that show on a body.** What is in a gun (`mag`), `drawTimer`, `charge`, `locked` and a belt's
   `count` are their owner's; of a body another client perceives they come at rest, and what draws them draws
   "loaded, cool, a full belt": a saw's idle and exhaust and a flamethrower's pilot flame and hiss on an empty tank
   (`audio/engine-loops.ts`, `audio/fire-loops.ts`, `client/barrels.ts`, `client/systems/melee-fx.ts`,
   `melee-rig.ts`, `stream-fx.ts`), a launcher's empty mouth (`client/systems/soldiers.ts`), a revolver's hammer
   (`client/barrels.ts`), overheat steam (`client/systems/effects-barrels.ts`), the grenades on a belt
   (`client/worn.ts`). Either what shows becomes presence (a coarse word: spent, locked, how many), or the
   difference is taken.
4. **Sounds unseen.** A step or a shot sent in an unseen event's place names nobody (`sim/sounds.ts`), so its rings
   merge by place (`ui/ui-events.ts` `rangNear`): three firing together out of sight ring as one, where a client
   that holds the whole rings each (a running step rings nowhere — heard all round the head, never drawn:
   `PING_RINGS`, `audio/around.ts`). A running step fainter than an ear makes out is not sent, and a whole client
   lets it sound. A gun let go out of sight is heard where it left the hand, not where it lands
   (`sim/interest/event-classes.ts` `drop`).

Render pipeline (`render/renderer.ts`; the model atlas bound on texture unit 11 with the world's textures): occlusion
rows (eye + shadowed lights, props cutting the light rows; the smoke rows of the lights crossing smoke) → decal
clear (after a restart) + stamps (permanent layer, then the footprint fade layer) → the melt map's heat stamps (fix
round: `render/melt.ts`) → scene ray cast (writes depth; the
lean program while neither the weather shows nor a light crosses smoke) → alpha entities (soldiers, dummies, every model — weapons on the floor, thrown grenades — and shells in flight write depth) → the
particles under the overhead layer (lit, then additive entities + glow) → the overhead layer (palm crowns, awnings,
lanterns, the roof layer: over what flies under them; overhead round) and the particles above it → weather (rain,
splashes, snow) → afterimage capture → shock → six-level bloom → composite. Every pass can be timed on the GPU (`render/gpu-timer.ts`,
`__scrim.ext.perf`).

## Module map

| Path | What |
| --- | --- |
| `index.ts` | Bun dev server (HTML import of `src/index.html`) |
| `src/main.ts` | Boot: what outlives a match — the renderer and its programs, the input devices, the audio engine (`AudioCore`), the curtain — and the `Session` that runs one match at a time on them (`client/session/`; the first is the main menu's backdrop, or — when the URL names a match, `client/url-options.ts` `GAME_OPTIONS`, or says `?menu=0` — that match: `ui/shell/gate.ts`), `window.__scrim` |
| `src/core/` | Ported from Sonic Sense: `events` (typed emitter), `rng`, `math`, `noise`, `input` (`KEY_BINDINGS`: PLAN §4 keys plus G = drop; mouse buttons, wheel, stick aim) |
| `src/sim/` | The simulation — no DOM, no WebGL, no wall clock, no `Math.random`. Track notes: [tracks/sim.md](tracks/sim.md) |
| `src/sim/types.ts` | Tick rate (64 Hz), units, ids (`TeamId` — an index into `state.teams`, `NO_TEAM` −1; `Team` its old name — since P6a, `WeaponId`, `GrenadeKind`; the slots gave way to the inventory's categories in P3b), body constants |
| `src/sim/command.ts` | `Command` (P3c appended the optional `aimZ`, `item`, `equip`, `seat`), `BUTTON` bits (P3c: `Gadget`), edge helpers, `sanitizeCommand` (`AIM_Z_MAX`, `AIM_DIST_MAX`, `SEAT_MAX`) |
| `src/sim/state.ts` | `SimState` (incl. `rules`, the world's `entities` and `nextMapId`, the changed tiles `tiles`, each team's `sightings`, the inventory's `nextItemUid`; P6a: the teams in play `teams` and their `relations`), `Soldier` (incl. `bot: BotBrain`, its status effects `status`, what it carries: `items`, `hand`, `lastHand`, `picks`, `busy`; P3c: the command's `aimZ`, a burst's `burstLeft`, a trigger's `charge`), `SmokeCloud` (an area's fields to the code that reads clouds; P5: `flood?`), `SimRules` (P5 appended: `rain`, `wet`, `dark` — the client's weather and hour push them; areas are damped by them), `Sighting`, `TeamState`, `TeamSetup` (`sandboxTeams()`); P6b: the game mode in play `mode` (`{ id, state }`), `Soldier.actor` (its body: ACTORS), `assists` and the damage `ledger` of its present life (sim/assists.ts); P5: `state.smokes` is gone (`world.sightBlockers()`) |
| `src/sim/events.ts` | `SimEventMap` (every event in the plan, plus `leave` / `reset`) and the `SimEvent` union |
| `src/sim/sim.ts` | `Sim` (implements `SimContext` = `state`, `map`, `world`, `hooks`, `emit`, `context.ts`): `step(commands)` (the soldiers, then the world's phases; `PHASE_STEPS` for what is not an entity yet: the status effects; the areas — smoke among them — are entities since P5), `addSoldier`, `removeSoldier`, `reset`, `setSkin`, `give` (an item: the give-weapon picker), `refill` (its restock), `rules`, `stateHash`, `events`, `log`; made with its teams (`SimOptions.teams`, `relations`: the sandbox's raiders and task force by default; P6a) and its game mode (`SimOptions.mode`, `modeOptions`: the Sandbox by default; P6b), which gives the teams, rules, loadouts, spawns, respawn, scoring, its state, a freeze and a tick in `PHASE.Mode` |
| `src/sim/damage/` | The damage model (foundation F2, [design/foundation.md](design/foundation.md) §3.4, §5.2 P2): `types.ts` (`DamageInfo`, `DamageTypeDef`, `ResistanceProfile`, `HitZone`, `StatusDef`, `StatusInstance`, `TileChange` …), `damage.ts` (`applyDamage`: the one path every blow takes; `falloffDamage`, `absorbArmour`), `profiles.ts` (`resist`: scale, hit zone, facing armour, threshold; `hitZone`, `throughArmour`, `faceHit`), `status.ts` (`applyStatus`, `statusAmount`, `blindness`, `blindHold`, `deafness`, `statusMod`, `cleanse`, `endStatusesAtDeath`), `status-phase.ts` (`stepStatuses`: hold, fade, damage pulses), `heal.ts` (`heal`), `tiles.ts` (`damageTile`, `changeTile`, `tileHp`) |
| `src/sim/hooks.ts` | The hook layer's lists (foundation F8; so far P2's): `HookList` (ordered, `add(fn, order)` → removal), `SimHooks` (`damage`: change or cancel a blow; `heal`) — a Sim's own (`ctx.hooks`), kept through `reset()` |
| `src/sim/projectiles/` | The projectile framework (foundation F4, [design/foundation.md](design/foundation.md) §3.6, §5.2 P4): `types.ts` (`ProjectileDef`, `BounceDef`, `ThrustDef`, `ArmDef`, `SkipDef`, `TriggerKind`, the payloads `BlastPayload` / `FlashPayload` / `AreaPayload` / `NoPayload`, `BangDef`), `projectile.ts` (the `projectile` kind: `ProjectileEntity`, `spawnProjectile`, `goOff`, `predictStrike`, `DUD_LINGER`; the tick — age, fuse, flight, arming, `incoming`, the trigger), `motions.ts` (`MOTIONS` — bounce, ballistic, rocket —, `Motion`, `Strike`, `motionOf`, `pushable`; the bounce motion's gathered bodies), `motion-bounce.ts` (today's grenade physics: `stepGrenadeBody`, `predictArc`, `BounceBody`, `bounceOf`, `DUD_BOUNCE`, `isAudible`), `flight.ts` (swept flight: `integrateBallistic`, `sweptTick`, `predictFlight`, `armedBy`), `motion-swept.ts` (the ballistic and rocket motions: strike, skip or dud; `STRIKE_GAP`), `motion-rocket.ts` (`integrateRocket`, `thrustShare`, `wobblePhase`), `sweep.ts` (`sweepWorld`: a segment through walls, the ground, roofs, stems and low props), `posts.ts` (props and bodies as upright cylinders), `launch.ts` (`launchProjectile`, `solvePitch`, `reachAt`, `launchPitch`, `aimedLaunch`, `predictLaunch`, `PITCH`), `payloads.ts` (`PAYLOADS`, `setOff`, `PayloadSource`), `blast.ts` (`blast`, `blastDamageAt`), and the rows below |
| `src/sim/projectiles/flash.ts` | The `flashbang` payload (the rework): light → `blinded` (direct glare by facing and distance, reflected glare by distance and `enclosureAt`, only to eyes that see it), bang → `deafened` and `dazed` (by distance, half through a wall); its numbers are the payload's (`FlashPayload`: `light`, `enclose`, `bang`; the flashbang's `FLASHBANG_POP`), `popFlash(ctx, at, def)` |
| `src/sim/projectiles/bang.ts` | How a bang deafens (the flashbang's, a blast's: each payload's own `BangDef`): `bangAt` (by distance, a share through a wall), `deafen` (one soldier: `deafened`), `deafenAround` (every living soldier in earshot) |
| `src/sim/teams/` | Teams as data (foundation F6, P6a; [design/foundation.md](design/foundation.md) §3.9, §5.2 P6a): `types.ts` (`TeamDef`, `REL` — Self −1, Ally 0, Enemy 1, Neutral 2 —, `Relation`, `Side`), `teams.ts` (`relation` / `friendly` / `hostile` / `teamRelation` / `sharesSight` over a `TeamsView`: the state's `teams` and `relations`; the setups `versus(n)`, `freeForAll(n)`, `teamStates(defs)`, `checkRelations`; `isTeam`, `teamDef`, `skinsOf`, `spawnGroupOf`, `teamOfGroup`, `score`); P6b: `modes.ts` (`GameModeDef`, `ModeState`, the registry `modes()` = MODES, `modeOf`, `addTestMode`; what the sim asks: `loadoutFor`, `spawnFor`, `respawnDelayOf`, `isFrozen`, `stepMode`), `mode-sandbox.ts` (the Sandbox: today's rules; `scoreEnemyKill`, `rulesDelay`, `flingGun`), `match.ts` (matches to a score or a clock: `MatchState`, `tickMatch`, the end, the freeze, the next match; `matchOf`, `timeLeft`), `mode-tdm.ts` (Team Deathmatch), `mode-dm.ts` (Deathmatch, `spawnAway`), `actors.ts` (`actorOf`, `stanceOf`, `SOLDIER_ACTOR`) |
| `src/sim/assists.ts` | Assists (the playtest round; CS2's rules, every mode): the damage ledger of a soldier's present life (`Soldier.ledger`: its enemies' hit points, `noteDamage`; their solid assist-earning doses, `noteDose` — `StatusDef.assist`: the flashbang's whiteout at 0.5), emptied at every spawn and death; `assistOf` at a kill (41+ from another enemy, the most; else the flash it died blinded by; never the killer's, none for a teamkill, a suicide or the world); `ASSIST` |
| `src/sim/rewind.ts` | Lag compensation (plan M8.7; "The client's timing"): `Soldier.trail` (each living soldier's pose as each of the last `TRAIL_TICKS` ticks ended; the server's group; kept from the first command that asks: `SimState.trailsFrom`), `recordTrails` (once a tick, after everything has moved; a jump or a death begins it again), `poseThen` (a body's pose so many ticks ago, between two of them), `judgingFor` (`SimContext.judging`: whose command is stepped with a rewind, and the tick the others are judged at — read by `items/targets.ts` and `melee/shield-plate.ts`); `Command.rewind` and `REWIND_MOST` are `command.ts`'s |
| `src/sim/perception/` | The perception service (plan M2.1): the one rule for who sees what. `sight.ts`: `canSee(ctx, viewer, target)` (the screen shrunk by a whiteout, the weather's visibility, the dark and `lit`, the line between their eyes, smoke and its holes, heat, portals), `canSeePoint(ctx, viewer, x, y, z)` (the same to a point at its height; at or over the roofs' height by the sky's rule: roofs, canopies), and the parts callers ask in their own order (`makesOut`: all but the line; `eyeToEye`: the line; `seesDirect`, `seesThrough`, `inView`). `look.ts`: the per-tick cache — between `openLook` and `closeLook` (the bots thinking; the teams' sight) a soldier's eyes are made once (`eyeOf`: its screen's lean, whiteout, eye height, heat) and each pair's line is traced once (`eyeLine`, from the lower id to the higher); outside a look nothing is kept. `view.ts`: the screen (`botView`, `inBotView`, `sightScale`, `VIEW`, `BLIND_LIMIT`). `index.ts`: the API, with `seenBy(state, team, id)` (team sight's records). **A player's view** (plan M7; `player.ts`, `screen.ts`): `playerView(ctx, soldierId)` — who looks and through what: its soldier's eyes (dead: from where it fell; where the mode lets the dead watch, `GameModeDef.dead`, its living friends' eyes, or everything), the drone's camera it flies (the sky's rule), a device it sits at (`EntityKindDef.view`: a `Viewer`), each with its **screen** as a rule of the match (`playerScreen`: the rules' rectangle, wider by the lean's cap and `SCREEN.margin`, pushed by a scope, a lookout or a platform's deck, a seat's own `CrewDef.screen` — never a client's zoom) — and `viewSeesPoint`, `viewSeesBody(…, lit, veilReach)`, `viewSeesSoldier` (one lying dead where it lies: `viewSeesFallen`, where it stood and a body's length along the blow), `viewReaches`, `viewHolds` (on a screen, whatever stands between): the weather's reach, the dark, a veil, smoke and heat, portal windows; `all` lifts the fog (the rule off, a spectator), `blind` shuts every eye (a whole whiteout: `WHITEOUT`). The client's fog (`client/visibility.ts`) and a server's interest filter (`sim/interest/`) both ask it. Not behind it yet: a drone's spotting (`drone/spot.ts`), who knows of a mine (`deployables/spotting.ts`) |
| `src/sim/perception/hearing.ts` | The hearing service (plan M2.2): the one rule for who hears what. `hears(ctx, listener, sound, keen)` — how well, 0 for not at all — and `hearsAt(ctx, x, y, sound, ear, keen)` for an ear that is no soldier's. A `Sound` is a place and its reach in the open (`masked`: less in rain and wind — `rules.stepHearing`; `loud`: the share of what stands between that it defies). `SOUNDS` is the one table of reaches for sounds without their own: `shot`, `silenced`, `step`, `blast`, each with `reach` (a bot acts on it) and `audible` (the HUD rings it: held to the audio's range by a test). `soundThrough(map, ax, ay, bx, by)`: every metre of wall-high solid (`HEARING.over`) on the straight line leaves its material's share (`MATERIALS` `sound`: plaster 0.5, a wooden door's leaf 0.7, rock 0.35), never under `HEARING.least`; the tiles the two ends are in do not count; a shut door is a tile like any other. A deafened listener's `hearing` mod and a bot's difficulty scale the reach. Asked by the bots (`bot-senses.ts`) and the HUD's sound pings and noise rings (`ui/ui-events.ts`); not the audio's loudness, nor a drone's buzz |
| `src/sim/team-sight.ts` | Team sight (the radar's spotting): `stepTeamSight` once a tick, after the world's phases, in one look of the perception service — the enemies any living member sees by eye (`makesOut` then `eyeToEye`: one line per enemy pair; then through portals), or wearing a `spotted` status a member dosed — into `state.sightings` (seen now; where, when and by whom last seen; for the enemy's present life), each change a `sighting` event; `sightingOf`, `teamSees`, `SPOTTED`; `inView` re-exported |
| `src/sim/interest/` | What each client may know (plan principle 6, M7): the functions behind a match server's send-side seam — pure, headless, nothing of a client or a link. `filter.ts`: `Interest` (one a match: `share(client, soldier, events)` → the state that player may have and the events it may get, its knowledge kept under the client's number) and `interestFilter(sim)`, the same in the seam's shape. `state-for.ts`: `stateFor(ctx, view, knowledge)` — a whole `SimState` (every field there: hidden ones as a state at rest has them) holding the public fields, the mode's state as its side may know it (`GameModeDef.project`), the bodies it knows each by its groups (`bodies.ts`: own, a friend's, seen by its eyes or its team's sight, heard all along — `bodyHum`, `StatusDef.heard` —, or known by its light — a torch's beam, a carried glow — where it falls on its screen: `LIGHT.through`, as the picture draws lights through the fog), the things it knows (`kinds.ts` `KIND_INTEREST`: `sees`, `may`, `keeps`, `hum`, `light`, `shape` a kind) and the tiles and lamps as it last saw each place (`knowledge.ts`, `tiles.ts`), its side's sightings and pings, and everyone's row (`roster.ts`: `state.roster`, `rosterOf(state)` for any state; the players — a summon has none). `event-classes.ts`: `EVENT_RULES`, every event type's class — public, seen (a place, a line, a body, a thing — a shot, a blow, a death, a throw with their body or by their place: `place` —; `glow`, `wide`), heard (its reach; `as`: a `sound` record), team, owner, server — typed by the event map, so an unclassed type does not compile. `events-for.ts`: a tick's events for one player — whole, or its sound (`sound` for a shot, a step, a reload: `heardOf`'s record, a decoy's too, `by` nobody unless the body is known; `heard` for anything else, its fields as the ear knows them), or a `kill` (a death out of sight: the feed's row, no place), or nothing — and the filter's own: `entity` / `entityEnd` ("unseen", "gone": `left.ts`) for what came into the replica or went out of it, a `tile` marked `late` for one learnt after the fact, and `remains` for a body left behind that the player sees only now, or sees gone (`remains.ts`: each player's knowledge keeps the match's falls — the sim keeps only each soldier's last —, REMAINS_TIME from when the soldier stood up, REMAINS_MOST at once). `ear.ts`: earshot is the audio's — within a sound's reach, walls or not, and through a pair of portals (`portals/hearing.ts`). `frame.ts`: `clientFrame`, the two together. `pass.ts`: what one pass over a match's clients makes once for them all — each thing's brief and its copies (kept from pass to pass while the thing stands as it was: one comparison a thing a tick, whoever asks), a body's copy for each set of groups, the roster; `Interest.share` begins a pass by the tick and the order it is asked in (clients in the order of their numbers, nothing written to the sim between two) |
| `src/sim/world/` | The world (foundation F1, [design/foundation.md](design/foundation.md) §3.3): `entity.ts` (`Entity`, `EntityKindDef`, `InteractDef`, `BodyShape`, `PHASE`, `PHASES`, `LAYER`, `MAP_IDS`), `kinds.ts` (`entityKinds()` = ENTITY_KINDS, `kindOf`, `addTestKind`), `world.ts` (`World`: the store over `state.entities` — `spawn`, `place`, `remove`, `get`, `all`, `runPhase` — and the hash's `near`, `along`, `verify`), `spatial-hash.ts` (`SpatialHash`, `HASH_CELL` 4 m, `HASH_PAD` 1 m), `interact.ts` (E: `interact`, `interactable`), `bodies.ts` (P4: `segmentEnters` — where a 3D segment enters a `BodyShape`, circle or box with its height band —, `bodiesAlong`: the first body along a segment, through the hash) |
| `src/sim/portals/` | The portal gun ([tracks/portal.md](tracks/portal.md)): `types.ts` (`PortalPayload`, `PortalEntity`), `portal.ts` (the `portal` kind, `spawnPortal`, `closePortal`, `closePortalsOf`; a portal is its gun's, `PortalEntity.gun`: its step closes it, "dropped", once that gun is no longer its owner's), `place.ts` (`placePortal`: the payload — a face with room, the nudge, a fizzle), `transit.ts` (`links`, the mapping, `soldierThrough`, `PortalGate` / `gateFor` for the motions, `over` for predictions), `rounds.ts` (`roundInto`, `roundOnward`: a hitscan round's legs), `sight.ts` (`seenThrough`, `bodyThrough`, `seesWindow`, `apparent`: the one sight rule) |
| `src/sim/placements.ts` | `SPAWNERS`: a map placement's kind → the entities it makes at populate (`item` → an item spawn; `mg` / `mortar` → an emplacement, `spawnEmplacement`); `spawnPlacements` |
| `src/sim/seats/` | Seats and mounts (Phase 7 emplacements, [tracks/emplacements.md](tracks/emplacements.md); the frame Phase 8's vehicles reuse): `types.ts` (`SeatDef` — where, `control` "aim" / "none" / "fly" / "drive", the mounts it works, `stance`, a vehicle's door `exit` and `inside` —, `MountDef` — its item, pivot, arc, turn rate, reach —, `CrewDef`, `EmplacementDef`, `MountState` — a `HandState` plus `item`, `yaw`, `aimDist` —, `CrewedEntity`), `mount.ts` (`newMount`, `pivotOf`, `seatSpot`, `aimInArc`, `traverse`, `inArc`; `mountWielder`: a mount's hands as a `Wielder`, so a mounted gun fires through `useHeld`), `seats.ts` (`crewOf`, `seatedIn`, `freeSeat`, `takeSeat`, `leaveSeat` — "left", "moved", "died", "gone" —, `moveSeat`, `seatHeld`, `isMounted`), `control.ts` (`stepSeated`: a seated soldier's tick instead of `stepSoldier` — E leaves, `Command.seat` moves, the aim turns the mounts it works at their turn rate inside their arc, the buttons are the mount's hands, `Command.slot` picks its round), `emplacement.ts` (the `emplacement` entity kind: E mans it, `stepEmplacement` cools an idle gun; `placeEmplacement`, `emplacementFor`, `footprintOf`), `restock.ts` (the ammo box's crate restocking a crewed thing's mounts — `restockMounts`, `mountsShort` —: the crate's `stocks` "mounts", sim/supply/) |
| `src/sim/roofs.ts` | Roofs (the emplacements' playtest): every covered tile's roof at `COVERED_ROOF_HEIGHT` — what comes down on it strikes it (the sweep), and a line through its plane over a covered tile is blocked as by a wall: a blast's reach and push (`blast-reach.ts`), a bang's share (`bang.ts`: muffled ringing under it), the client's shake (`effects-blasts.ts blastShake`); `roofBetween`, `onRoof`, `underRoof`, `pourOff` (an area gone off on a roof starts past its nearest open edge within `POUR_REACH`, else not at all); bots shell nobody under a roof; the targeting view hatches roofs |
| `src/client/altitude.ts` | What flies high, as the camera shows it: `shownHeight` (its own height up to half the camera's, then eased under three quarters of it, never at the lens), `altitudeBlur` (a haze round it); the projectile renderer and everything laid on a body in flight use it; the particle shaders hide anything at the lens |
| `src/sim/drone/`, `bot-drone.ts`, `content/drones.ts` | The piloted quadcopter (Phase 7, [tracks/drone.md](tracks/drone.md)): the `drone` kind (`drone.ts`: a crewed entity with one remote seat; `flight.ts` its modes — launch, fly, home, land, idle, fall, wreck —, battery and link; `fly.ts` the "fly" seat control; `link.ts` reach through walls; `sky.ts` seeing down past roofs, crowns and smoke; `spot.ts` spotting for the team; `drop.ts` the clamp and its reticle's arc), the `drone-station` kind (`station.ts`: the table, launching, docking, charging), bots shooting at drones (`droneThreat`, `droneIntent`), `QUAD` (`DRONES`), the kit and `drone-he` |
| `src/sim/vehicles/`, `bot-vehicles.ts`, `content/vehicles.ts`, `world/obb.ts`, `world/blockers.ts` | The vehicles (Phase 8, [tracks/vehicles.md](tracks/vehicles.md)): one `vehicle` kind driven by its `VehicleDef` (VEHICLES: hull box and band of heights, mass, a `DRIVES` drive — `wheeled`: a bicycle model with grip and drift —, seats with doors, `inside` or out, mounts, armour profile by facing, damage states, occupants' fate, explosion, wreck) — `vehicle.ts` (boarding: E takes the wheel first; the step, sleeping when parked and empty), `drive-control.ts` (the "drive" seat control: throttle, steering, handbrake, horn), `collide.ts` (oriented boxes against tiles, props, emplacements, hulls — pushed by mass — and soldiers: shoved, or run over by speed), `harm.ts` (damage, smoke under half, fire under a quarter burning down, crashes, blowing up), `wreck.ts` (the `wreck` kind: burning, then cover); a hidden occupant (`Soldier.hidden`) leaves every body query, a gunner stands at `Soldier.lift`; `bot-vehicles.ts` (bots at the gun, at the wheel, bailing out). Client: `client/looks/vehicles/`, `renderers/vehicle.ts`, `wreck.ts`, `systems/vehicle-view.ts`, `vehicle-fx.ts`, `ui/vehicle-hud.ts`, `audio/vehicle-loops.ts` |
| `src/sim/content/emplacements.ts`, `items/dispersion.ts`, `projectiles/arc.ts` | The emplacements as data: the M2's `.50 BMG` belt and the mortar's `81mm-he` / `81mm-smoke` shells (`EMPLACEMENT_AMMO`), their projectiles (`mortar-he`, `mortar-smoke`), the M2 and M252 items (tag `mounted`: never a soldier's, never in Give), `MG_NEST` and `MORTAR_PIT` (`EMPLACEMENTS`, appended to `CONTENT_REGISTRIES`); a projectile action's `dispersion` (`dispersionAt`, `dispersionOffset`: a landing circle that grows with range, seeded per shot); the high arc's table (`arcRange`, `flightTime`, `arcTable` / `arcAt`: range → pitch and flight time for the targeting view) |
| `src/sim/smoke.ts` | `smokeExtent(cloud)`: radius and density by age (`extentAt` with the cloud's area definition: swell, fade) — shared by LOS, the renderer's fog and the smoke visuals; `SMOKE_SWELL`, `SMOKE_FADE`, `SMOKE_BLOCKS_SIGHT` read from `SMOKE_AREA` |
| `src/sim/smoke-clouds.ts` | The smoke clouds' numbers for the code that reads clouds (a cloud is an area of `SMOKE_AREA` since P5): `SMOKE_RADIUS`, `SMOKE_DURATION`, `MAX_SMOKES`, `SMOKE_WIND_SHARE`, `SMOKE_DRIFT_MAX`, `smokeDrift` |
| `src/sim/areas/` | Areas (foundation F5, [design/foundation.md](design/foundation.md) §3.7, §5.2 P5): `types.ts` (`AreaDef` — `radius`, `duration`, `swell`, `fade`, `pool`, `drift`, `sight`, `carve`, `apply`, `smotheredBy`, `spread`, `damp`, `max` —, `AreaEntity`: `SmokeCloud`'s names, `def`, `item`, `strength`, `doseIn`, `source`, `flood`), `area.ts` (the `area` kind, `AREA`, phase 60: age, carves, drift, spread, smothering, doses, the end; `areaDef`, `areaExtent`, `spawnArea` (no events: the sandbox's), `startArea(ctx, id, at)` (play's: `area`, and `smoke` for a sight blocker), `endArea(ctx, a, reason)`), `flood.ts` (`Flood`: the tiles an area fills from its centre — octile steps, no corner cutting, never through or over a wall or a tall block; `floodFrom`, `floodReach`, `floodHas`, `floodsPoint`, `floodGaps` for sight), `apply.ts` (`doseArea`, `smotherArea`, `inArea`, `soldiersIn`, `wetness`, `discCover`), `drift.ts` (`areaDrift`, `driftArea`) |
| `src/sim/soldiers.ts` | Movement (run speed by weapon × the load, `items/weight.ts`; accel 40 m/s², counter-strafe braking 52 m/s², walk = ½), spawning |
| `src/sim/content/` | The content registries (foundation P3a; [design/foundation.md](design/foundation.md) §3.2, §3.5): `categories.ts` (the eight inventory categories, 0–3 today's slots), `ammo.ts` (kinds of round), `items-legacy.ts` (today's five weapons and three grenades as item definitions, every number the old table had; the grenades' `PIN_TIME` / `THROW_TIME` / `REDRAW_TIME`), `kits.ts` (P3b: `SANDBOX_KIT`, what a soldier spawns with; `RACK_DEFAULTS` — data, not registries), `teams.ts` (P6a: `TEAM_DEFS` — raiders, task force: name, skins, spawn group, the sandbox roster's bot names and primaries —, `SANDBOX_TEAMS`, and `TEST_TEAM_DEFS`: the N-team proofs' `test-militia`), `projectiles.ts` (P4: today's three grenades as `ProjectileDef`s — `GRENADE_BOUNCE`, `HE_BLAST`, `FLASHBANG_POP`, `HE_PROJECTILE`, `FLASH_PROJECTILE`, `SMOKE_PROJECTILE`), `actors.ts` (P6b: `ACTOR_DEFS`, the soldier: the crouch round's heights and speeds, radius, hit points, speed, profile), `areas.ts` (P5: `AREA_DEFS` — `SMOKE_AREA` with every number the smoke code had, `FIRE_AREA`, `FIRE_PATCH_AREA`, `GAS_AREA`, `FLARE_AREA`, `ZONE_AREA`), `index.ts` (`CATEGORIES`, `AMMO`, `ITEMS` filled in one order, … `TEAMS`, `PROJECTILES`, … `ACTORS`, `AREAS`, `CONTENT_REGISTRIES`, `contentHash`); the deathmatch's team `everyone` (P6b) is in `teams.ts` |
| `src/sim/items/` | Items v2, the sim side (foundation P3a, P3b): `types.ts` (`ItemDef`, the eleven `ActionDef` shapes, `TriggerDef`, `SpreadDef`, `AmmoUse` / `ReloadDef` …), `behaviours.ts` (`ActionBehaviour`, the `BEHAVIOURS` code registry by action kind), `trigger.ts` (`pullTrigger`: the trigger gate every firing behaviour goes through), `hands.ts` (`stepHands` once per tick per living soldier: timers, switching, E / G, reload, `useHeld`, recovery), `wielder.ts` (`HandState`, `Hands`, `Wielder`, `wielderOf`, `mountOf`, `MUZZLE_DISTANCE`), the behaviours `hitscan.ts` (one trigger pull → `shot`, `bullet` — both saying the item's `mode` when it has modes —, `whizz`, `impact` / `hit`; a round's `armourPierce`: the share of it through kevlar), `melee.ts` (a swing), `throw.ts` (pin, hold, throw: `throwGrenade`), `zoom.ts` (`scopeTo`); `targets.ts` (who a round or a blade can hit); the inventory (P3b): `inventory.ts` (`ItemInstance`, `newItem`, `held`, `heldDef`, `handCategory`, `pickOf`, `owns`, `carried`, `nextOnBelt`, `stow` / `unstow`, `bestItem`, `lastFallback`, `fillKit`, HANDS), `switching.ts` (`equip`, `switchTo`, `cycleCategory`, `handleSwitching`: keys, a belt's key again, a given item — `holdItem` —, the wheel, Q; `useUp`: a kind used up in hand), `reload.ts` and `spread.ts` (moved here). Events name items by id (P7a): nothing converts an item to a legacy id. The mechanics (P3c): `weight.ts` (`load`), `carry.ts` (`carryItems`: once a tick over everything carried), `heat.ts`, `spin.ts`, `regen.ts` (magazines that refill, batteries), `modes.ts` (`fireOf`: the Fire a mode makes), `channel.ts` (`Soldier.busy`: channelled uses), `passives.ts` (worn equipment in `applyStatus`), and the behaviours `toggle.ts` (modes, on / off, `Command.equip`'s worn toggles), `consume.ts`, `deploy.ts`, `detonate.ts`; P4's `projectile.ts` (a launcher: the trigger gate, `shot`, then `launchProjectile` of what the loaded ammunition names, level or at a solved pitch) |
| `src/sim/items/switching.ts`, `items/reload.ts`, `loadout.ts` | Keys by category, the wheel, Q, a belt's next kind; reloads of an item's `ReloadDef` in a pair of hands (magazine stages, shells), `stageDuration`, `reloadOf`; `heldItem` (the gun or blade in hand), `setScope`, `resetLoadout` (the kit), and the tests' and debug API's shortcuts `putIn` / `holdNow` / `armWith` |
| `src/sim/items/spread.ts`, `hitscan.ts`, `death.ts` | Spread cone of an aimed action in a hand state (`coneOf`; `spreadCone(s)` for the crosshair; the stance's steadiness × the statuses' accuracy), recoil patterns + seeded jitter; **the one 2.5D line rule** `traceLine` (a DDA through tiles, corner rule, a tile blocks only where the line is below its top) and `traceRay` (level at the muzzle's height, then circles); death (`killSoldier`: the assist, then the game mode's `onKill` — the score —, its respawn delay, the `death` event, the statuses that end with it, the mode's `onDeath` — the Sandbox: the gun flung along the blow, `dropOnDeath`) |
| `src/sim/drops.ts`, `pickup.ts`, `respawn.ts`, `dummies.ts` | Items on the floor and racks as entities (`PICKUP`: the very item instance let go of; `RACK`: `spawnDrop`, tumble, settle; racks and item spawns that refill with a fresh one, `placeRack`); E's use of an item (`pickUp`), G drop, swaps, `give` (`pickup.ts`); respawn (when and where the game mode says — the Sandbox: 3 s, bots 4 s, Space after 0.5 s, the team's points in turn, `spawnInTurn`; a null delay keeps the dead down, `NO_RESPAWN`); training dummies (`DUMMY`) |
| `src/sim/projectiles/throw.ts` | (Pin / hold / throw: `items/throw.ts`.) The one throw, aimed at the cursor: `THROW` (pitch 18°, 1.2 m, ≤ 14 m/s, ≤ 16 m; `maxFlight` for a throwable with no fuse), `throwLaunch(map, thrower, def)` (speed solved by bisection with the thrown projectile's own bounce physics on the map's floors without walls, within its fuse), `launchAt`, `throwSpeed`, `flatReach`, `throwTicks`, `fuseTicks`, `throwArc(map, thrower, projectile)` (the arc the client draws) |
| `src/sim/projectiles/blast-push.ts` | A blast that pushes (`BlastPayload.push`: the HE's) shoves loose things: `pushLoose` (loose pickups, then the projectiles its motion lets it — grenades, duds → `push`), the pure rule `blastPush` / `pushVelocity` for the client's corpses and particles; `PUSH` |
| `src/sim/projectiles/blast-reach.ts` | What a blast reaches (the playtest round's walls, P5): `blastReaches` (an open line from where it went off under the line rule, or from one of `BLAST_WRAP`'s eight points 0.4 m round it that the centre reaches — a little wrap round a doorway's edge, never through a wall) for the blow, the pushes and the smoke's hole; `blastReachAlong` (how far along a direction, at its height: the client's fire, smoke and dust) |
| `src/sim/smoke-carve.ts` | CS2-style smoke carving: `carveBullet` / `carveBlast` into `SmokeCloud.carves` (a blast carves only a cloud it went off in or whose heart it reaches: `blastReaches`), `pruneCarves`; queries `carveRadius`, `carveOpenAt`, `smokeDensityAt`, `denseSpans` (outside a cloud's flood left out); `CARVE` |
| `src/sim/weather.ts` | Weather as the sim sees it (weather round, [tracks/weather.md](tracks/weather.md)): `windAt(rules, time)` (the one wind: the rules' base with deterministic gusts and veer; smoke drifts on it, and every drawing of wind reads the same function), `withinVisibility`, `CLEAR_VISIBILITY`, `DEFAULT_WIND` |
| `src/sim/los.ts` | **The** line of sight, on `traceLine`: `lineOfSight(map, smokes, a, b, az = 0, bz = 0)` (the line rule between two heights; `smokes` is `world.sightBlockers()`; dense smoke hides what is more than `SMOKE_SEE_DEPTH` = 0.75 m into it, carved holes and what lies outside its flood left out), `soldiersSee` (eye to eye: the bots, and the bodies the player sees), `clearLine` (no smoke: blasts and sound), `tilesClear` (along the floor: reach); `denseLength`, `smokeSeeReach` (the eye row's per-cloud rule) |
| `src/sim/bot-memory.ts` | A bot's memory (plan M2.3), `BotBrain.memory`: what it SAW (`SeenFact` `{ id, x, y, at }`: the newest four enemies, the latest first) and the last thing it HEARD (`HeardFact` `{ x, y, at, kind, r }`: a place, off by up to `r` m, never who; `kind`: shot, step, blast, melee, beam, noise, drone, bang, or `hit` — a blow felt). The senses write (`see`, `hear`; `blurOf(d)`: 12 % of the distance); brains read: `seenOf(m, id)`, `lastSeen`, `foeSeen(brain)` (the soldier brain's target), `lastHeard`, `ageOf(fact, now)`, `doubtOf(fact, now)` (m it may be off by now), `leadOf(m)` (where to go and look: a sound leads only if it came after the last sight) and `isSight`. A bot fires only at what it saw |
| `src/sim/brains.ts`, `src/sim/guards/` | The brains (`brains()`: "soldier" — `bots.ts` —, "guard"): `brainOf(ctx, s)` is the one its mode names for a bot (`GameModeDef.brain`: a heist's guards), else its actor's; a `BrainDef` is `think` (its command, inside the bots' look) and `heard` (a sound has gone into its memory). **The guard brain** (`guards/brain.ts`; its mind `BotBrain.guard`: `GuardMind`, plain state; how well it does it `GUARDS`, content/guards.ts, one definition per bot difficulty: notice speed, the suspicious mark, search time, how many answer an alarm): patrol (`route.ts`: its post's route — `guard-post` `params.route`; `waypoint` markers and placements of that route in ascending `params.order`, ties and none nearest next, `params.wait`, `params.look` — walked, its light on, doors opened and shut behind it: `house.ts` `doorBehind`); eyes (`eyes.ts`: `Soldier.notice` fills while a thief is in its view — the perception service's rule within its field of view — by the thief's `Soldier.exposure`, the distance and the angle, and drains otherwise); suspicion (`mind.ts` `suspect` → `reportSuspicion`, `Soldier.alert` 1: a glimpse past its mark, a sound from its memory, a door it believed shut found open — it shuts it; `tasks.ts` `look`); the lamps (`beat.ts`: its beat — the lamps whose light falls on its way, in its mind from the start; `lamps.ts`: a lamp one of them has seen dark — and those that went out with it: its switch's, or every lamp when it is the fuse — they all know dark; while one of its beat is dark a guard is warier — torch on, `lampWary` times as quick to notice — and keeps its route; after `lampWait` s `lampHands` of them — the nearest to the switch or the fuse box of those that walk a route they know the dark falls on and are free — go and put it back, suspicious of the dark; a guard that keeps a post never leaves it for a lamp: a pulled fuse is half a minute of dark, not a lure); a door it left open in a hurry it goes back and shuts once calm (`GuardMind.ajar`: an errand, no suspicion); the alarm (a clear sight → `reportSight`; `alert` 2: the nearest `responders` run to where the thief was last seen and search `search.ts`'s spots while the mode's clock runs, then calm, wary, routes the other way round); the arrest (`arrest.ts`: only a thief in its clear sight this tick — chased, stunned by the item whose hints say it stuns, cuffed by the item with a restrain action). `alert.ts`: `ALERT`, `ALERT_WHY`, `setAlert` — every change of `Soldier.alert` is an `alert` event (who, level, was, where it looks, why, the thief). Off its rounds a guard's keys unlock nothing (`bot-doors.ts` `opensNow`) |
| `src/sim/bots.ts`, `bot-senses.ts`, `bot-nav.ts`, `bot-traffic.ts`, `bot-blind.ts`, `bot-arms.ts`, `bot-difficulty.ts`, `bot-grenades.ts` | Bots think inside `step()` (patrol / engage / search / blind), see by the perception service (`visibleEnemy`: its rule, plus the bot's own field of view, spawn guard and nearest-first), hear sim events into their memory (`hearEvent` → `heardBy`: less far deafened; a place a little off, and a bot not fighting goes to look: `investigate`), A* with shortcuts (`bot-nav.ts`); round the soldiers in the way (`bot-traffic.ts`): steer round them (`avoid`), unstick, give way — the one nearer a passing place backs off to it; how well they do it is their difficulty (`BOT_DIFFICULTIES`, content/difficulties.ts, read by `difficultyOf`: reaction, aim, spray control, awareness, HE grenades — `bot-grenades.ts` — strafing, crouching; Normal the bots from before); flashbangs blind them (`sightScale`, `blindAimError`, `turnScale`, `panic` scaled by `panicOf`, `recover`; `BLIND`); what they fight with (`bot-arms.ts`, P3c: the items' hints `ItemDef.bot` — `hintsOf` —, and `weaponChoice` over everything carried, raised by `Command.item`) |
| `src/sim/bot-man.ts`, `bot-operator.ts` | Bots on the emplacements: `manIntent` (a bot with no fight on walks to a free nest within `MAN.near` — a mortar pit within `nearPit` — of its path, now and then, and presses E there); `operate` (the seated bot's tick: a gunner traverses onto the enemies it sees inside its arc and fires bursts that let the barrel cool — `OPERATOR.hot`, `coolTo` —, leaves when flanked, idle or hit hard; a mortar crew lays on the team's sightings within its reach, never where the blast and the dispersion would reach a friend, walks its fire onto a remembered contact, and leaves when an enemy comes close) |
| `src/sim/map-types.ts` | Map vocabulary: solid heights, floor/wall materials, flags, surfaces, props, markers, `MapDef`, `MapData` (Dust Valley appended: floors asphalt / concrete / gravel, walls rock / concrete, flags `Lane` / `Paint` / `Bay`, prop `streetlight` + `STREET_ARM`, `PropSpec`, `MapDef.props` / `entities` / `roads` / `radarRange`, `MapData.entities` / `roads`) |
| `src/sim/map-parser.ts` | ASCII + legend → `MapData` (built-in characters listed in `BUILTIN_LEGEND`), then the def's props anywhere, typed placements and road graph, all checked |
| `src/sim/map-placements.ts` | What a map places for what comes next: `EntityPlacement` `{ kind, x, y, angle, params }`, the `PLACEMENT_KINDS` registry (car, pickup, humvee, tank, mg, mortar, drone-station, item: category, footprint, open sky), footprint helpers, `placementTeam` (a placement's spawn group: any whole number; P6a); the `RoadGraph` (nodes, edges with widths and kinds) and its checks (`roadsConnected`, `roadProblems`, `roadNeighbours`) |
| `src/sim/game-map.ts` | Tile queries (`isSolid`, `heightAt`, surfaces, `obstacles`) for collision, A*, hitscan, grenades — over this sim's own tile layers: the parsed map's with `state.tiles` applied (`setTile`, `applyTiles`, `version`; `tiles` for the level textures) |
| `src/sim/collision.ts`, `pathfinding.ts` | Copied from Sonic Sense (`moveCircle`, A*) |
| `src/sim/random.ts`, `hash.ts` | RNG stored in the state; FNV hash of plain data |
| `src/sim/skins.ts` | Team skins, the sim's half (skins round, [tracks/soldier.md](tracks/soldier.md)): `validSkin(skin, count)`, `botSkin(seed, id, worn, count)` (a bot is dealt one of the skins its team wears least, by a hash of the seed and its id: no gameplay RNG drawn); a team's count is its definition's `skins` (P6a: `SKINS_PER_TEAM` is gone) |
| `src/sim/registry.ts` | The foundation's registries ([design/foundation.md](design/foundation.md) §3.2): `Registry` (ordered, append-only definitions by id; plain data only, deep-frozen), `deepFreeze`, `contentHash(registries)` |
| `src/maps/` | Map definitions + registry: Dust Valley (`dust-valley/`, the default since Phase 2), Dust Yard (`dust-yard.ts`, `?map=dust-yard`; `RANGE` — a lane per dummy, the plank platform —, `SPOTS`, one lookout) and the M0 `test-yard` (tests, `?map=test-yard`). Notes: [tracks/world-light.md](tracks/world-light.md) |
| `src/maps/builder/` | The map builder (maps as data, the seed of the map editor): `MapBuilder` keeps a map in layers (solid class, floor, wall, flags per tile; road tiles; markers; props, placements, lookouts; the road graph) and `encodeMap` writes the `MapDef` the parser reads (ASCII rows with a legend it allocates). Shapes: `structures.ts` (`road` — a band that joins the graph, `lanes` for its centre line —, `building` solid or hollow with doors, `partition`, `wallRing` with gates, `colonnade`, `sandbagNest`, `mortarPit`, `helipad`, `parkingBay`, `clearLanes`), `nature.ts` (`ridges`, `outcrop` with lobes, `patch`, `scatter`, `fillCracks`, `sealBorder`, `connectPockets`), `blocks.ts` (`cityBlock` + `courtyards`: town blocks of houses, alleys and courtyard houses) |
| `src/maps/dust-valley/` | Dust Valley, 192 × 128 m: `layout.ts` (districts, road nodes, `SPOTS`), `terrain` (ridges, hardpan, the wadi), `roads` (every stretch, street lamps), `base`, `checkpoint` (+ the crossroads), `village`, `compound`, `town` + `town-quarters`, `desert` (outcrops, the oasis, the ruins, scattered cover); `index.ts` builds it (`buildDustValley`) |
| `src/net/` | The way between a server and a client, with nothing of either: `link.ts` (two ends, two lanes, a close that says why), `loopback.ts` (the in-process transport), `ws-link.ts` (the same on a WebSocket: the client's end, the frames, the close codes), `address.ts` (a server's address as it is typed and as a socket takes it), `protocol.ts` (the messages: plain data), `delta.ts` (a state's patch, made against a shadow and applied in place), `delta-since.ts` (the patch against an older state, from the shadow's stamps), `chain.ts` (`Chain`: which states a client may take when they come as datagrams, and its events once and in order), `datagram.ts` (a lane's datagram as bytes, and the numbers an end has taken), `lane.ts` (`LaneClient`, the lane's two ends: token, probes, the fall back to the stream, what was lost), `lane-server.ts` (`LaneHub`: a server's one socket for all its clients), `lane-loopback.ts` (the lane whole, in one process, for tests), `replica.ts` (`ReplicaSim`: a never-stepped `Sim`, loaded and patched) |
| `src/server/` | `match-server.ts` (`MatchServer`: the authoritative sim, its clients, its 64 Hz ticks, what each client is sent, replays recorded and played), `server-options.ts` (`ServerOptions`: what it is made with), `sending.ts` (`Sending`: a client's state as it travels — whole or as a patch — and the shadow of what it holds), `acting.ts` (a client's actions: who may ask for what, each player's place through a restart), `playing.ts` (a replay played: its inputs, the hash held against the recorded one; `PlaybackInfo`), `checks.ts` (the shapes a client's messages are held to), `latency.ts` (`Latency`: every client's round trip, measured by an echo and told beside the roster; `Echoes`: a seat's own), `seat.ts` (a client as the server knows it; `ShareFilter`: the per-client filter's seam), `door.ts` (a hello judged: who is let in, who is told why not), `seating.ts` (which bot's place a player takes, and gives back), `command-buffer.ts` (a client's commands kept until their ticks come: each tick's once, in order, on time or not at all; how they arrived, for the client's clock; how old the picture was that each was sampled on, for lag compensation — `judgedBy`: the command as the sim is given it) |
| `server/` | The dedicated server's process (Bun; not in the page's bundle): `main.ts` (`bun run server`; `bun run server:build` compiles it: `program.ts`), `config.ts` (the file and the command line), `loop.ts` (the 64 Hz clock, what each tick took), `dedicated.ts` (`Dedicated`: the match a process hosts — the door, the seats, the filter, the next match, the wait while nobody plays), `ws-host.ts` (the listening socket: origins, sizes, rates), `udp-host.ts` (the datagram lane's socket: `Bun.udpSocket`, the tokens, the conditioner's loss), `announce.ts` (what it says to whoever started it; the addresses to give), `parent.ts` (ending with whoever started it) |
| `src/client/join/` | A server elsewhere, from the client: `join.ts` (`joinServer`: ask, be let in or told why not, hand over the match), `recent.ts` (the addresses and the name the page remembers), `status.ts` (what the page says of its server: `__scrim.ext.server`) |
| `src/client/net/` | The client's timing on a link that takes time ("The client's timing" above): `tuning.ts` (every number, with what it buys), `server-clock.ts` (the server's clock from when its states arrive), `playout.ts` (the states shown behind it, evenly), `command-clock.ts` (the commands stamped ahead of it), `prediction.ts` (the player's own soldier — body and hands — stepped at once and put right against every state; `OwnPose`), `prediction-record.ts` (what of the copy the replica's record shows: `BODY`, `HANDS`, what is held), `prediction-events.ts` (what it says at once, and which of the server's events are copies of that: `OwnEvents`, `HANDS_EVENTS`, `SERVERS_WORD`), `prediction-stand-ins.ts` (what it throws, flown ahead of the world until the server's own is shown: `StandIns`, `AheadPose`), `timeline.ts` (one frame of the three; `NetStats`), `lag.ts` (`?ping=…`: a loopback that takes time, the server on real time) |
| `src/net/conditioned.ts` | `conditionedEnd`: a link's end made to take time on a real transport — what it sends and what it is sent wait their way's time (`net/conditions.ts`), nothing overtakes on a stream, a close is heard after what came before it; on the clock and the timers handed in. A join asks for it (`JoinRequest.net`: `?join=…&ping=…`) |
| `src/net/conditions.ts` | What a way of a link does to its messages: latency, jitter, loss; a stream that stalls, or datagrams that are lost (`LinkConditions`, `Way`) |
| `src/ui/net-graph.ts`, `src/client/systems/net-graph.ts` | The net graph: ping, jitter, states a second, how far behind the world is drawn and how much is known ahead, the commands' lead, ticks the server held, the last correction, a trace of the buffer; `__scrim.ext.net` |
| `src/client/listen.ts`, `replica-driver.ts`, `driver.ts` | How a game gets its match: `openMatch` (a `MatchServer` in the page behind a loopback link — single player —, or the sim stepped in the page behind `GameOptions.local`), its server made with the match's interest filter (`shares(filtered)`: every client its player's share, an operator the whole unless `GameOptions.filtered`); `ReplicaDriver` (the game's `SimDriver`: its sim a replica of the server's; `replica-options.ts`: what it is made with, `ListenServer`, `PREDICTED`; `replica-asks.ts`: the actions it asked for and their answers); `LocalDriver` (the fallback) |
| `src/client/game.ts` | `Game` (implements `ClientContext`): commands, systems, camera, render, over the sim its driver advances (`client/driver.ts`); its match is built by the recipe (`sim/recipe.ts` `createMatch`: the teams, `freeForAll`, and the roster — `addBots`: a count per team, each team's definition's names and primaries, the other teams' bots first each round; `DEFAULT_BOTS` `[0, 1]`: the player and Viper), and what its settings ask of it goes as actions (`client/match-settings.ts`). Beside it: `local-player.ts` (`LocalPlayer`: the local player's soldier — its aim, a tick's commands, the camera and the controls going with it through a respawn, a take-over, a portal, a warp), `frame-loop.ts` (`FrameLoop`: the page's frames — the loading frames until one is whole, the settings' cap, a hitch dropped, a halt on what a frame throws), `level-follow.ts` (the level's textures and the shaders' needs following the match's tiles) |
| `src/client/url-options.ts` | Page URL → `GameOptions`: `?manual` (bots' AI off), `?ai`, `?bots=FvE` (`AvBvC`: a count per team), `?teams=a,b,c`, `?ffa`, `?mode=tdm|dm`, `?limit=`, `?minutes=` (P6b), `?map` (see Debug API) |
| `src/client/loop.ts` | `FixedStep`: accumulator, `alpha`, `timeScale` (slow motion), step cap |
| `src/client/interpolate.ts` | `Interpolator`: previous-tick poses by id — soldiers, and every entity whose kind has `interpolate` (grenades, pickups; the header's `angle`); `follow(events)` forgets a soldier on `spawn` / `leave` (a respawn is a jump, not a glide) |
| `src/client/fade.ts` | `ScreenFade`: the post chain's fade to black, cut on a restart (0.7 s) and the local respawn (0.45 s, the camera snaps under it), on real time |
| `src/client/controls.ts` | `CommandSampler`: input → `Command`, latching presses; `SLOT_ACTIONS` (keys 1–7 → a category's index); `pinOut` (a throw in hand, pinned) |
| `src/client/camera.ts` | Sonic Sense camera: height 20.4, 15-tile view, look-ahead 30 % (≤ 5 tiles), shake, kick, scope push; the view it eases to (`baseViewHeight`, `baseHeight`, `lookAhead`, `lookAheadMax`: a seat's view — the nest's wider one, the mortar's targeting pull-up — sets them, `systems/seats.ts`); its view is a 16:9 box scaled to cover the window (`aspect`: a window of any shape shows no more world, `client/view-box.ts`), and on foot the settings' zoom goes no further out than the match's screen while the fog hides anything |
| `src/client/mounts.ts` | Mounts as the client sees them (emplacements): `mountAt` / `MountFrame` (a mount's pivot, yaw and pitch this frame), `mountArc`, `onGun` / `gunDir` (a mounted gun's muzzle and direction), `mountLook`, `handsOnMount` (where a seated soldier's hands go: the gun's grips, the mortar's loader cycle — `loaderHand`, `loaderHolds`), `eventMount` (the mount an event's `mountId` names), `aimedItem` (what the cursor's height is measured for) |
| `src/client/system.ts` | `ClientSystem`, `ClientContext`, `FrameInfo`, `FrameStats` — the plug-in contract |
| `src/client/systems/` | The systems; `registry-<track>.ts`, one list per track; `index.ts` concatenates them (world, soldier, effects, audio, ui, perf, looks). World: `sky` (time of day, eye adaptation, haze), `weather` (+ `weather-drips`: the one wind for the frame, the overcast, lightning, the roofs' drips, `FrameView.weather`), `fog`, `map-lights`, `props` (+ prop casters; palms drawn as a trunk and an overhead crown), `roofs` (the faint roof layer over covered tiles, `__scrim.ext.overhead`; overhead round), `ambience`; soldier: `soldiers` (rigs, corpses, flashlights; hides enemies out of sight); effects: `effects` (+ `effects-core`, `-guns`, `-impacts`, `-grenades` (the held grenade's arc, the trail, the bounces), `-blasts`, `-post`, `-decals`, `-palette`, `-wall-blood`, `-wall-marks`, `-pools`), `projectiles` (P4: round a projectile with no grenade look — a rocket's flame, light and smoke trail from `thrustShare`, a glint on anything fast; `__scrim.ext.projectiles`: `define`, `launch`, `flying`), `areas` (P5: what the world's areas show by their looks, `client/looks/area-looks.ts` — `area-fire` (a pool's fuel and its flames in slices, embers, haze, a flickering shadowed light, a scorch), `area-gas` (the wisps and tendrils), `area-flare` (the red core, sparks, light), `area-plume` (a column of smoke placed from the clock, never through a wall), `area-env` (what they keep: accumulators, the scorch's mark, the haze); never fogged; `__scrim.ext.areas`: `add`, `start`, `clear`, `list`, `get`, `blast`, `stats`), `effects-clouds` (a smoke grenade's cloud: its puffs, cut at walls by its flood); audio: `audio`; ui: `hud` (+ `hud-pings`: the sound fronts); perf: `perf-stress` (off unless a benchmark asks); looks: `entities` (P7c: the world's entities drawn by kind through `client/renderers/`; `__scrim.ext.entities.stats()`), `looks` (models on display for the scenarios, `__scrim.ext.looks`: `show`, `models`, `use`, `wield`, `reset`, `stats`) |
| `src/client/renderers/` | Entity renderers (foundation F7, P7c; [design/foundation.md](design/foundation.md) §3.10, §5.2 P7c): `types.ts` (`EntityRenderer`, `RendererFactory`), `index.ts` (`ENTITY_RENDERERS`: the per-track lists concatenated; `renderers-looks.ts` today), one file per kind — `dummy.ts` (the dummy's rig, its tracer-timed wobble and fall), `pickup.ts` (weapons on the floor and on racks — a racked gun lies on the rack's top — and the drop lag), `projectile.ts` (what flies: its item's model, or `shell.ts`'s plain shell; a smoke grenade's canister under its cloud — the areas are drawn by the `areas` system and the clouds by the effects' `effects-clouds.ts`, not by an `area` renderer yet) —, `thrown.ts` (how a thrown thing is turned and drawn: `ThrownPose` — tumbling, rolling, lying flat, settling —, `drawThrown` with its footprint), `orient.ts` (the atlas's turns as quaternions), `fog.ts` (`seenByEye`: the fog of war for entities) |
| `src/client/renderers/emplacement.ts`, `renderers-emplacements.ts`, `systems/seats.ts`, `systems/effects-mortar.ts`, `systems/effects-mounts.ts`, `systems/registry-emplacements.ts` | The emplacement drawn (its sandbags are the map's tiles, drawn by the scene; the gun on its tripod turned by the mount's yaw and kicked by its shots, the growing brass pile, heat haze over a hot barrel — a shock of kind 1 —; the mortar's tube laid at its pitch on the bipod, the rounds by the pit, the round in the loader's hand), the seat's camera (`seatsSystem`: the look's view, the targeting lean `TARGETING_LEAN`), the mortar's effects (the launch's flash, smoke puff and dust ring; a shell's streak and its shadow on the ground as it falls — `SHADOW` —; the crater: scorch decal, clods, column, ring — `CRATER`), a mounted gun's flash, light and brass (`mountMuzzle`, `ejectFromMount`) |
| `src/client/rig/` | The soldier's CPU rig (soldier track, [tracks/soldier.md](tracks/soldier.md)): `rig` (events → pose), `gait` (planted feet), `torso`, `ik`, `body` (`BODY`, `RigPose`), `holds` (`HOLDS` by an item look's hold style, moved by its `holdOffset`; `WEAPON_GEOMETRY`: today's models' anchors), `actions` / `reloads` / `keys` (keyframed actions: reload keys by the look's reload style on its model's anchors — `reload-cylinder`: a revolver's —, cycle keys by its cycle style; `toggle`: a toggle's hands by the look's `toggle` style — a can screwed off and stowed, or fetched and screwed on, the model showing it go — and a charge's hammer drawn back on the action channel), `death` (+ `FALLEN`: where the body lies), `drop-lag` (the gun let go of at death, drawn a tracer's flight behind the sim: kept by the pickup renderer), `dummy` (a dummy's wobble and fall: the dummy renderer's), `space` (`DRAW_SCALE`, body space), `pack` (the `uExtra` layout), `draw` (entities, shadows, `FLASHLIGHT`), `anchors` (muzzle, ejection port, magazine well), `fall-room` (`layFall`: a body goes down on its own floor, short of walls and props), `fallen` (+ `lyingPoint`: where the fog of war judges a fallen body), `skins` (the kits: `RAIDERS`, `TASK_FORCE`, the test militia's `MILITIA`, their parts' codes and the team colours they are made with; which team wears which is its look's, `client/looks/team-looks.ts`) |
| `src/client/looks/` | Item looks (foundation F7, P7a; [design/foundation.md](design/foundation.md) §3.10, §5.2 P7a): `types.ts` (`ItemLook`, `GunLook`, `GrenadeLook`, `SoundLook`, `ShotVoice`, `IconDef`, the style ids), `item-looks-legacy.ts` (today's eight), `icons.ts` (`ICON_DEFS`, `WORLD_ICON`), `fire-styles.ts` (`FIRE_STYLES`), `anchors-legacy.ts` (today's models' anchors), `index.ts` (`ITEM_LOOKS`, `ICONS`; `lookOf` — in a mode too: `lookOf(item, mode)`, the look with what its `ModeLook` changes —, `iconOf`, `itemAnchors`, `firesPellets`, `strikeOf`, `FALLBACK_ITEM`, `CLOUD_CANISTER`); the Phase 3 arsenal's families in `arsenal/` (`<family>.ts` looks and icons, `<family>-models.ts`; the pistols' `pistol-kit.ts`, `pistols-models-a/b.ts`, `pistols-sounds.ts`, `pistols-icons.ts`); beside them the model atlas's models (P7b: `models.ts`, `model-*.ts`; `model-items.ts` draws an item with its look's model) and the team looks (P6a: `team-looks.ts` — `TEAM_LOOKS` by team definition: HUD colour, body colour, ring paint, sleeve shade, its kits as the soldier palette's rows, the Kit picker's settings field; `teamLook`, `teamCss`, `skinOf`, `skinIndex`, `kitChoices`, `pickedSkin`, `paletteRows`, `paletteBase`, `paletteRow`); the mode HUDs (P6b: `mode-huds.ts` — `ModeHudModel`, the generic model every mode's HUD fills: title, goal, score tiles, clock, leaderboard, banner; `MODE_HUDS` by mode id, with the roster a page opens with; `modeHudOf`, `modeChoices` — and `mode-hud-match.ts`: `tdmHud`, `dmHud`) |
| `src/client/looks/emplacements/`, `looks/emplacement-looks.ts` | The emplacements' looks: the M2 (`M2_MODEL`: receiver, heat-lit barrel, the belt can on its mag anim, the charging handle; tripod; the brass piles) and the M252 (tube, bipod, baseplate with its shell crates; the HE and smoke shells), their item looks (the M2's `ShotVoice`, the steam of an overheat, the cover's clank; the mortar's launch), the shells' `ProjectileLook`s (`incoming`: the whistle, the blast's size), and `EMPLACEMENT_LOOKS` by emplacement id (`EmplacementLook`: the seat's camera view — the nest's 19 m, the pit's 64 m targeting pull-up —, the bipod yoke, where the ready rounds lie, the launch's smoke and dust) |
| `src/client/wall-splash.ts`, `wall-splash-marks.ts`, `face-marks.ts`, `blood-pool.ts` | Pure geometry for the effects (effects track): the spray behind a shot body and where it marks walls (the one line rule), its drips and the pool at the wall's foot; bullet holes and blast soot on faces; the pool under the dead (smooth growth, the move rule when a blast shoves the body). `client/rig/fallen.ts`: where each fallen body lies, published by the soldier system for the effects |
| `src/client/smoke-light.ts` | Light through smoke (smoke-lights round, [tracks/smoke-lights.md](tracks/smoke-lights.md)): `SMOKE_LIGHT`, the per-light cull (`smokeMask`, `markSmokeLights`: which lights' reach touches a cloud), the smoke rows (`smokeRow`: s0, s1 and ten steps of the smoke a light's ray crosses), their reading (`rowDepth`, `rowTransmit`: the full layer whole, the fading band half), `transmit` / `glowTransmit` (a surface / the smoke's own glow), the exact reference `pathDepth`; the CPU twin of `render/glsl/smoke-light.ts` |
| `src/client/smoke-veil.ts` | The smoke veil (smoke round, [tracks/smoke.md](tracks/smoke.md)): `smokeVeil` (how much of a point the camera sees through the cloud column above it: `smokeExtent` density with a soft rim, a height profile, the carves' openness with a tunnel's root shut, the camera's tilt, thinner round the local eye), `soldierVeil`, `tagVeil` / `tagOpacity` (name tags, radar blips), `VEIL`; the CPU twin of `render/glsl/smoke-veil.ts`. The cloud's look on the same volume: `render/glsl/smoke-look.ts` |
| `src/client/smoke-flood.ts` | A cloud's flood as it is seen (the playtest round's walls, P5): `floodSoft(flood, x, y)` — 1 inside, softly 0 just before a wall's face (`FLOOD_EDGE`), 1 for a cloud with no flood — the CPU twin of `render/glsl/smoke-flood.ts`, which the veil, the smoke's look, the light rows and the eye's row read |
| `src/client/weather.ts`, `weather-sky.ts`, `lightning.ts`, `weather-roofs.ts`, `weather-cover.ts` | The weather (weather round, [tracks/weather.md](tracks/weather.md)): `WeatherState` (`ClientContext.weather`: the panel's preset eased into a mix, the ground's memory — wet, puddles, snow cover —, the roofs' drain, the lightning), `rulesOf` (the sim's wind, visibility 3.912 / σ and step hearing), `PRECIP_BUDGET`; `overcastSky` / `lightningSky` on the frame's `SkyView`; strikes and their flicker; where roofs drip; where snow lies and the lee of walls (CPU twins of the scene shader's rules) |
| `src/client/tracer.ts` | `TRACER_SPEED` (300 m/s, PLAN §4), `tracerTime()` and `firesTracers` / `TRACER_SOURCES` (a blow's source flies as tracers: the hitscan items, read from ITEMS): the effects show what a bullet strikes when its tracer gets there (`FxEnv.whenTracerArrives`), and the audio plays the impact, the body hit, the marker's tick and the hurt then too (a cue's delay is game time: `realDelay` stretches it in slow motion); `HeardShots` (behind a server's filter an unseen shooter's shot comes as its `sound`: what that round strikes in sight waits for a tracer from where it rang out — every tracer clock keeps one, good for a frame); `TracerClock` (each shooter's last muzzle from the sim's `shot`; jobs keyed by body on the tracers' own clock: game seconds added up frame by frame, as the tracer particle and the effects' delays age) holds the rig's flinch and fall, the ui's hit marker, damage number and kill-feed row until then (`rig/drop-lag.ts` draws the gun the fallen let go of that far behind the sim) |
| `src/client/shown-vitals.ts` | `ShownVitals`: health, armour and life as shown — the sim's plus the damage still in flight (capped at what a killed soldier had), alive while its killing round flies; the HUD, name tags, radar blips (`UiEvents.vitals`, `__scrim.ext.ui.vitals(id)`) and the effects' low-HP / down layers read it, so an enemy's round hurts the local player when it lands |
| `src/client/perf-debug.ts` | `__scrim.ext.perf` (perf track): GPU pass timings, benches, stress, CPU profile |
| `src/client/looks/model*.ts` | The models (foundation F7, P7b; [design/foundation.md](design/foundation.md) §3.10): `model-types.ts` (`ModelDef`, `PartDef`, `MaterialDef`; the numbers the atlas and GLSL share: `SHAPE`, `ANIM`, `DETAIL`, `FINISH`, `PART_FLAG`), `model-parts.ts` (the primitives: `box`, `tube`, `ball`, `disc`, `ring`, `cluster`, `custom`), `model-kit.ts` (a gunsmith's words: barrel, muzzle, suppressor, scope, red dot, rail, stock, grip, magazine, drum, belt, rotary, light, slide), `model-materials.ts` (`MATERIAL_DEFS`), `model-legacy.ts` (today's eight as custom parts, `legacy-<item>`), `model-guns.ts` / `model-grenades.ts` (their ports to parts), `models.ts` (`MATERIALS`, `MODELS`, `modelRow`, `modelAt`; the `models` scenario's showcase is its own, `tools/scenarios/looks-showcase.ts`, handed to the page it drives), `README.md` (how to add a material or a model, and what the atlas holds), `model-items.ts` (what each item is drawn with: its look's `model`; `itemModelRow`, and the scenarios' `useModel`, `wield`), `model-draw.ts` (`drawModel`, `drawLying`: the `model` shader's quad and parameters, a weapon's rest pose on the floor) |
| `src/client/visibility.ts` | `Visibility` (`ClientContext.visibility`): the local player's view as the sim's rule gives it (`sim/perception/player.ts` `playerView`: what a server's interest filter asks too), its first eye moved to where the picture has it between two ticks. `canSee(x, y, z = 0)` = `viewSeesPoint`; `canSeeSoldier(x, y, eyeZ, id)` = `viewSeesBody` (eye to eye; told which soldier, the dark's rule and its veil's); `view`: the screen (a rule of the match), which the GPU's fog darkens outside of; `eyeSight(rules)` = `sightReach` |
| `src/client/systems/soldier-presence.ts` | Who the state held last frame (the soldiers system's): a state a server sent holds only the bodies its player may know, so a soldier goes out of it and comes back with no `leave` or `spawn` — one that showed fades where it stood (and is taken back if it returns while it fades), one that lay dead lies on, one that comes in mid-match fades in (lying where it is, if it comes in dead) |
| `src/client/systems/soldier-corpses.ts` | The bodies left behind (the soldiers system's): `Corpse`, `keepCorpse` / `takeCorpse` / `ageCorpses` / `corpseFade` — MAX_CORPSES at once, CORPSE_TIME s each (the sim's REMAINS_MOST, REMAINS_TIME), then faded. A body kept while its soldier still lay dead (`down`: it went out of the state so) is that soldier's still, drawn and fogged as one in the state, until the roster says the soldier is up; a server's `remains` lays one the player never saw fall, or takes one away |
| `src/client/sight.ts` | CPU reference of the occlusion rows (the GPU pass's exact walk): `marchReach` (the line rule per angle from a height: hard reach, the low run, the origin's own tile, joined runs), `sightAlong` (the eye's texel), `rowSees` / `rowSeesAt` / `shadowEnd` (the shader's verdict), `canSeePoint`, `eyeRow`, `sampleRow`, `occlusionRows` |
| `src/client/world-props.ts` | Palm sizes and sway, lamp flicker, awnings, prop sun-shadow casters (`casterFor`, `cullCasters`) |
| `src/client/overhead.ts` | The overhead layer (overhead round, [tracks/overhead.md](tracks/overhead.md)): `OVERHEAD` (on / off: the perf A/B), `OVERHEAD_ORDER`, `overheadDraw` (marks an entity overhead, raises `DrawLists.overheadTop`); the roof layer's tiles — `roofTiles` (covered, no taller than the roof, no awning), `roofRects` (non-overlapping rectangles with their region's material `ROOF_OF_FLOOR` / `ROOF_MATERIAL`, beam direction and origin, outline `edges`), `roofsInView` |
| `src/client/frame-builder.ts` | `FrameBuilder`, `EntityList`, `LightList`, `DrawLists` |
| `src/core/scope.ts` | `Scope`: what a match must let go of when it ends, collected as it is attached (`add`, `listen`, `timeout`) and released last-in first-out by `dispose()`, which reports every failure instead of stopping at the first; `Releasable` (a function, a `{ dispose() }`, a list of them, or nothing) |
| `src/client/session/` | The page's session (shell SH.3): `machine.ts` (the pure state machine: boot → menu → loading → playing ⇄ paused → results → menu, `reduce`, `inputOf`, `worldOf`), `spec.ts` (`MatchPlan`: a match's `GameOptions` as the URL or the menu's setup gives them; `restartSpec`, `changedSpec`, `matchLabel`), `session.ts` (`Session implements MatchHost`: ends the game that runs and builds the next on the same renderer, input and audio engine, behind the curtain; `restart(over)` — the match again, with options changed: the console's `record`; `replaying`; `restage(map)` — the menu's backdrop on another stage, `client/looks/backdrops.ts STAGES`, the menu staying up: dark with a frame, changed in the dark, up as a camera's cut; `play`, `join`, `restart`, `change` and `leave` return false where the machine refused them) |
| `src/render/frame-fence.ts` | `FrameFence`: has the GPU drawn what it was asked to? (`mark()` a sync object after the frame, `passed` read once a frame, never waited on) |
| `src/ui/shell/curtain.ts`, `ui/css/curtain.css` | The curtain between two worlds (the session's `CurtainPort`): down while one match ends and the next is made, printing what is really waited for (`Session.progress`: the level, the programs a backend still builds, the first frame) |
| `src/client/config/` | The registry of settings (shell SH.4): `registry.ts` (`SettingDef`: id, type — toggle, choice, range, key —, range or choices, default, label, help, tab, `scope` player or match, `apply` kind; `SETTINGS`, `SETTING_TABS`, `settingValue`, `formatSetting`), `defs-*.ts` (every setting, tab by tab), `store.ts` (`SettingsStore`: what the player keeps, by id, in `scrim:settings:v2`; `migrateV1`), `apply.ts` (`applySetting`: a field of the world's settings and `applySettings`, a property or flag on the page's root, the devices' bindings, the app's window), `host.ts` (`SettingsHost`: `get`, `set`, `reset`, `on`, `fields`, `bindings` — the one way a setting is read and changed live). Nothing is a setting outside it (`tests/settings-registry.test.ts`) |
| `src/client/console/` | The console without a page (shell SH.5): `parse.ts` (a line as words: quotes, numbers, the caret's word), `defs.ts` (`COMMANDS`: a command is a definition — `id`, `group`, `may` anyone or operator, typed `args`, one line of `help`, a behaviour looked up by name in `COMMAND_RUNS`; `define(def, run)`, `refusalOf`), `commands/*.ts` (the definitions, group by group; `index.ts` registers them in one order), `args.ts` (`ARG_KINDS`: what an argument is — an item, a map, a mode, a vehicle, a weather, a team, a soldier, a key … — how it is read and what the completion offers, from the game's registries), `variables.ts` (every setting is a variable by its id: printed alone, set with a value through `SettingsHost`; `readValue`), `complete.ts` (`completionsFor`, ranks, `putWord`), `history.ts` (`scrim:console:history:v1`), `log.ts` (`ConsoleLog`, `GAME_LOG`: the scrollback and the game's own log), `env.ts` (`ConsoleEnv`: the settings, the session, the world that runs, `request`; `standing`: is a match played, does the player run it, has its mode the sandbox's tools — `GameModeDef.tools` —, is it a replay), `core.ts` (`ConsoleCore.run(line)`, `.complete(line, caret)`), `page-env.ts` (the env over the page's `Session`). Commands change the game by the paths everything else takes: an action (`request`), a setting (`SettingsHost.set`), the session (`play`, `restart`, `change`, `leave`, `join` — each answers whether the session's machine took it: a line typed while a world is being made says "Not now" and changes nothing) |
| `src/ui/console/`, `ui/css/console.css` | The page's console: `model.ts` (pure: the line, its caret, the candidates, Tab's walk, the ghost; `reduce`), `view.ts` (the sheet: head, scrollback, list, entry, foot), `console.ts` (`GameConsole`: the backquote brings it down over anything; while it is up the page under it gets nothing — `Input.hold`, `holdNav`, a veil for the pointer; `__scrim.ext.console`). The lines are set in Martian Mono (`--k-mono`) |
| `src/core/bindings.ts` | The input bindings as data: `BINDABLE` actions, `DEFAULT_BINDINGS` (tokens: `KeyW`, `Mouse1`, `Alt+Mouse1`, `WheelUp`, `Pad7`; two keys and a gamepad button an action), `compileBindings` → `BindingTable` (what `Input.setBindings` reads), `conflictsOf`, `withSlot`, `tokenLabel`; `FIXED` and `RESERVED` (Esc, Enter: never rebound) |
| `src/ui/settings/` | The settings page (SH.4) over the registry: `model.ts` (pure: tabs, the focus on each, a key waited for, a question asked; `reduce` → effects `set`, `reset`, `preview`, `capture`, `close`), `rows.ts` (a tab's rows and how each prints), `figures.ts` (the pictures beside a value: a kit as worn, the crosshair as drawn), `view.ts`, `screen.ts` (`SettingsScreen`, `__scrim.ext.settings`), `gpu.ts` (the Video tab's small print) |
| `src/ui/pause/`, `src/ui/results.ts`, `src/ui/match-screens.ts` | The pause menu and the way on from a match's end (SH.6), each a pure model and the kit's parts; `MatchScreens`: their glue over a match — one `NavDevices`, their sounds, and how far the frame behind them is held (`PostParams.hold`: the bloom chain reused as the blur, `render/bloom.ts heldChain`); the game's input stands back from a key they take, however it reached the page (`Input.claimKeys`) |
| `src/ui/key-labels.ts` | The keys the game prints follow the bindings: `keyLabels(bindings)` (an action's first key's label → the label of the key it has now), `formatKeys(text, labels)` (ui/dom.ts), `relabelKeys(root, labels)` |
| `src/ui/form.ts`, `src/ui/focus.ts` | A panel's rows on the kit's parts (slider, switch, choice, chevrons), each bound by a getter and a setter (the sandbox panel takes its rows from the registry and sets through `SettingsHost`); the DOM's own focus for the panels that walk it |
| `src/audio/ui-bus.ts`, `src/audio/previews.ts` | The interface's sound on a chain and — live — an audio context of its own, which runs on while the world's is held (`AudioCore.hold(held, away)`; `ui`, `uiReady`, `uiStart`, `preview(bus)`); a level's preview: a short sound at the level its bus has now |
| `src/audio/guard.ts`, `src/audio/master-chain.ts`, `src/audio/meter.ts`, `src/ui/sound-notice.ts` | The guard on the master chain: one sample that is no number silences a filter and a compressor for good, so `AudioCore.watch()` (once a frame, from the director's update) reads two taps a few times a second — what the chain is handed, what it gives out — and `ChainWatch.judge` says "not a number" or "runaway" (a level no sound reaches, 32, twice running; from 1e4 on at once). On a fault the mix is cut, the chain made anew (`masterChain`), the director lets its beds and loops go and starts them again; the bus is named a reading later (`nameFault`), kept in `FaultBook` (`stats()`: `restarts`, `fault`, `lastFault`, `silenced`) and said once (`SoundNotice`: a toast, a line in the game's log); a bus that still carried a fault three times in half a minute is left out of the mix until the match ends. The interface's chain has the same guard. `SoundMeter` (`__scrim.ext.audio.meter()`, with `fault`, `guard`, `oldRain`): the buses and the chain's two ends, phase by phase, for `tools/scenarios/sound.ts` and `bun run desktop:sound` — taps on buses and on the chain, never on a source |
| `src/client/desktop-api.ts`, `src/client/desktop-bridge.ts` | What the desktop app exposes to its page (`window.scrimDesktop`: `quit`, `windowMode`, `setWindowMode`, `onWindowMode`) and the page's side: `desktopBridge()` (null in a browser), `canQuit`, `quitApp`, `DesktopWindow` (the settings' `WindowPort`). The app's side: `desktop/preload.ts`, `desktop/bridge.ts` (`serveBridge`: only the game's own page is answered), `desktop/window-mode.ts` (`WindowModes`). And the datagram socket of the page's link to a server (`lane`: `laneSocket()` is it as a lane takes one; the app's side: `desktop/lane.ts` `LaneRelay` — pinned to the server the page joined, bounded —, `desktop/lane-socket.ts`: "The lane") |
| `src/client/boot/shader-history.ts` | `ShaderHistory`: has this machine prepared these shaders before (a mark a program, by its sources and the GPU's name, in `scrim:shaders:v1`)? The loading states say so the first time (`ui/loading-screen.ts`, the curtain's `LoadProgress.first`) |
| `src/client/game-options.ts`, `local-aim.ts`, `match-layer.ts` | `GameOptions` (what a `Game` is built from); the local player's aim point and air target (a match's own: `Game.aiming`); the match's DOM layer `#ui` (`matchLayer()`, emptied by `Game.dispose`) |
| `src/client/particles.ts` | Pooled CPU particles (ported); two pools: `glow` and `lit` |
| `src/client/post.ts`, `sky.ts`, `settings.ts`, `perf.ts`, `debug.ts` | Post defaults, time of day, sandbox settings, adaptive resolution (M6: judged on trimmed one-second windows, backoff, undoes drops that do not pay; [tracks/perf.md](tracks/perf.md)), `window.__scrim` |
| `src/client/quality.ts` | Graphics quality presets (low / medium / high): resolution ceiling, light budget, particle budgets, bloom levels; applied by `Game.applySettings` |
| `src/client/perf-debug.ts`, `src/client/systems/perf-stress.ts` | `__scrim.ext.perf` (GPU timings, benches, CPU timing, A/B shader variants) and the stress top-up (16 lights, ~3,000 particles) |
| `src/core/element-size.ts` | An element's CSS size, measured only after a ResizeObserver / window resize marks it stale (no forced layout per frame) |
| `src/client/debug-ext.ts` | `registerDebug(track, helpers)`: per-track helpers under `__scrim.ext.<track>`; it returns their removal, and what a match's systems register is collected and taken out again as the match ends (`collectDebug`, the Game's) |
| `src/render/frame.ts` | `FrameView` and everything in it — the renderer's only input |
| `src/render/frame-uniforms.ts` | The std140 `Frame` block: layout table → GLSL + `packFrame` |
| `src/render/renderer.ts` | Passes, targets, program build queue (`ProgramRegistry`), adaptive `renderScale`, `bloomLevels` (quality) |
| `src/render/model-atlas.ts`, `model-code.ts`, `model-bounds.ts` | The model atlas (P7b; its second encoding, M4.7): `packAtlas` (every model and material into an RGBA32F texture: a row a model — a 24-texel header: bounds, rest pose, held magazine, pivots, 16 bins of parts along x; then 5 texels a part, 64 parts a row, a model of more continuing in pages of its own after the last model's row, which only the `model-paged` program's loop follows — and the materials in columns of their own, a row each), `ModelAtlas` (the texture on `TEX_UNIT.models`; `sync` packs it again when a registry has grown), `atlasRows`, `atlasUse` (how full each limit is), `modelBins`; `MAX_PARTS` 256, `ITEM_PARTS` 32, `MAX_MATERIALS` 2048, `MAX_ROWS` 2048. `model-code.ts`: a part's code as two floats, field by field (`CODE`: shape, animation, flags; material, pattern, custom part — the order the loop reads them in), `packCode` (a value past its field throws, naming the model and the part), the shader's readers (`CODE_GLSL`). `model-bounds.ts`: `modelBounds`, `partBox`, `partExtent`, `partRadius`, `turnQuat` |
| `src/render/gpu-timer.ts`, `entity-list.ts` | Per-pass GPU timer queries (off and free unless asked; the overhead round's `overhead` pass); the entity draw list (quads that cannot reach the view are skipped, stable order, no allocation) by group (`ENTITY_GROUP`: alpha, additive, overhead) |
| `src/render/gl.ts` | Copied from Sonic Sense (programs, textures, render targets) |
| `src/render/level-textures.ts` | Tile texture + wall-distance field (open ground far from any solid or roof is filled tile by tile: Dust Valley builds in ~170 ms), built from the sim's tiles; `markTile` rebuilds round a changed tile (the sim's `tile` event, `client/game.ts`) |
| `src/render/occlusion.ts`, `occlusion-layout.ts` | Occlusion rows: the pass, and the texel layout + sight constants shared by GLSL and the CPU reference (`client/sight.ts`) |
| `src/render/weather.ts` | The weather pass (weather round): rain, splashes and snow as instanced quads with no per-drop data, after the lit particles (GPU timer `weather`); `weatherOnScene(view.weather)` — false: the renderer draws the weather-free copies |
| `src/render/weather-free.ts` | The weather-free copies (`NO_WEATHER`) of the scene, every entity look and both particle batches, queued with the rest; `withoutWeather`, `WeatherFreePrograms.pick` |
| `src/render/decals.ts`, `decal-layout.ts` | The world decal map (effects track): `DECAL_RES`, `DECAL_KIND`, two layers (permanent marks; + fading footprints) |
| `src/render/melt.ts`, `melt-layout.ts`, `glsl/melt.ts`; `src/client/snow-melt.ts`, `client/systems/snow-melt.ts` | Heat melts the snow (fix round): the melt map (`MeltMap`: a half float per texel, `MELT_RES` 8 a metre, heat stamps drawn with a MAX blend, rebased every `MELT_REBASE` units), its model (`meltLeft`, `stampValue`, `meltBase`: a patch is bare `stored − clock`, 0..1; the clock runs with the snowfall, `REGROW_RATE`), the scene's `meltAt` (`glsl/weather-surface.ts`: bare, wet, dark ground with a ragged edge); what is hot, by data (`HEAT`, `heatNow`, `blastMelt`, `beamMelt`: `AreaDef.heat` — fire, fire patch, flare —, `StatusDef.heat` — burning —, burning hulls and wrecks, every `explode`, every `beam`), sent only while snow lies |
| `src/render/face-decals.ts`, `face-slots.ts`, `face-layout.ts` | The wall-face decal layer (effects track): an atlas of 192 face slots handed out only to marked faces (least recently marked reused first) and a lookup texture (a texel per tile, a channel per side); `DecalMap` routes face stamps to it |
| `src/render/glsl/` | `common` (header, `WORLD` samplers + tile decode, noise, SDF, `projectWorld`), `lighting` (+ `lighting-sun`, `lighting-fog`), `materials` (+ `-floor`, `-wall`, `-top`, `-ground`: asphalt with its painted lines, concrete, gravel, road paint and bays; `-rock`: natural rock, cast concrete), `occlusion`, `scene`, `post`, `particles` (+ `particle-fire`: the fire kinds, P5), `smoke-flood` (a cloud's flood, P5), `wall-cut` (soft quads cut at walls, P5), `decals`, `palm`, `entity-common`, `entities` (merges `entities-<track>.ts`), `entity-*` (`entity-props*`: palms, lamps, yard props, roof props, awnings, street lamps; `entity-soldier*`, `entity-weapon` (today's weapons' GLSL, custom parts of the atlas), `entity-dummy`; `entity-grenade`; `entity-model`: any model of the atlas; `entity-roof`: the faint roof layer, with `overhead` — rain beads, the lamps' light through canvas — shared with the awnings), the model loop `model` (+ `-defs`, `-shapes`: flat, solid and impostor primitives; `-materials`: finishes, wear, patterns; `-custom`), the weather's `weather-surface` (snow, blowing sand and snow, wet ground and puddles), `weather-mist`, `weather-precip` (rain, splashes), `weather-snow` |
| `src/audio/` | Synthesized, spatial sound for every sim event (audio track): [tracks/audio.md](tracks/audio.md); what an item sounds like is its look's `SoundLook` (P7a: each gun's `ShotVoice`, its casing, cycle, reload clicks, draw, clatter); the weather's (`weather-mix`, `weather-sound`: the rain's beds, drips, splashing and crunching steps, thunder; the snow's hush on the sfx bus) |
| `src/audio/synth-mortar.ts` | The emplacements' own sounds (the M2's shots are its `ShotVoice`, its belt change the reload's clicks): `mortar` (the tube's clank as the round drops — `TUBE_DROP` — then the thoomp), `whistle` (a falling shell's whistle, played on the `incoming` event 1–2 s before it lands, pitched down as it falls) |
| `src/ui/` | The DOM overlay in `#ui` (ui track): HUD, crosshair, kill feed, radar, name tags, damage numbers, scoreboard, pause and settings, sandbox panel (its Give group: `ui/give-picker.ts` — every item from `ITEMS` by family, given through `Sim.give`, refilled through `Sim.refill`), debug views; driven by `client/systems/hud.ts` (+ `hud-pings.ts`: sound pings in the world). `ui/ui-events.ts` keeps the one list of sound pings (the world's fronts and the radar read it). The radar zooms (M: near — the map's `radarRange`, else 22 m —, far `RADAR_FAR` × that, the whole map) over a plan drawn once per resolution (`ui/radar-map.ts`: walls, roads, placements, spawns); it shows enemies only while the team sees them, then where they were last seen (`ui/radar-contacts.ts`), and washes out under a flashbang's whiteout (`ui/radar-glare.ts`). Any number of teams (P6a): the scoreboard has a section per team in play, the kill feed, name tags, radar blips, marks, spawns and placements and the debug hitboxes take the team looks' colours (`teamCss`; the radar's `RadarColors`), the panel has a bots row per team, friends are the relations' (`friendly`). The game mode (P6b): its bar and end banner (`ui/mode-hud.ts` prints any `ModeHudModel`; nothing in the sandbox), the panel's Mode group (`ui/mode-picker.ts`: another mode reopens the page in it), the scoreboard's foot. Assists (the playtest round): the scoreboard's K · A · D, the kill feed's "Killer + Assister [icon] Victim" with a flash icon for a flash assist (`rowHtml`). Notes: [tracks/ui.md](tracks/ui.md) |
| `src/ui/seat-hud.ts`, `ui/targeting.ts`, `ui/targeting-model.ts`, `ui/css/targeting.css` | A seat on the HUD: `seatedHud` (the mount's belt or shells, its round, heat and reload in the ammo block: `mountReload`), `seatHint` ("[E] Man the M2"; seated "[E] Leave · [C] Duck", the mortar's "[1]–[2] shell"), `seatedCone` (the crosshair's spread from the mount's hands); the mortar's targeting view (`TargetingView`: a canvas over the pulled-up camera and a panel in the HUD's design language) drawn from `targetingModel` — the tube's least and most range, where it is laid with the circle its next shell lands in, the range and flight time, the team's sightings (seen now, last seen fading over `CONTACT_MEMORY`) and its shells in the air with where and when they land |
| `tools/shot.ts`, `tools/build.ts` | Playwright screenshots (real GPU under WSL, `SHOT_GPU=0` for SwiftShader; `SHOT_VIDEO=1` saves `<outDir>/<scenario>.webm`): a scenario starts once the shaders are built and a first frame is drawn (the GPU warmed up), and a run fails (exit 1) on a browser error, a fatal page error, a failed check or a shader build that does not finish; production build |
| `tools/perf-diff.ts`, `tools/png.ts` | Before / after pixel diff of two shot directories (mean, PSNR, share over a threshold) |
| `tools/bench-world.ts` | The world's queries under load: 64 moving bodies on Dust Valley (a scripted crowd; 32 v 32 bots), ms and bytes allocated per tick (JSC's GC log) |
| `tools/scenarios/` | Shot scenarios: `core.ts` (basic, walls, move, live, fight, custom), one `<track>.ts` per track (+ `*-kit.ts` helpers), the lead's `signature.ts` (PLAN §8 moments: stills and a real-time clip each) and `m6.ts` (sound pings, prop shadows); the pistols' `arsenal-pistols.ts` (+ `-kit`: the nine in hand and on the floor at three hours, firing, the R8's hammer, fan and cylinder reload, the USP-S's can off); the looks' `looks.ts` (`models`: every primitive and material; `arsenal`: today's weapons beside their ports, in hand and on the floor, with contact sheets, `looks-sheet.ts`; `arsenal-perf`); `index.ts` merges; `common.ts` helpers (`run`, `fail`, `holdUntil`, `reopen`, `reopenLive` (the same onto the live loop), `warmUp`, and the harness's own `openGame` / `waitForGame` with its timeouts `PAGE_TIMEOUT` / `LOAD_TIMEOUT`, sized from what the d3d12 GPU was measured to take); the teams' `teams.ts` (P6a: `teams-three` — a third team on Dust Yard, each team in its own colour, fighting: the kill feed, the scoreboard and the radar in three colours —, `teams-ffa`: a free-for-all); the modes' `modes.ts` (P6b: `modes-tdm`, `modes-dm` — the mode HUD's states: playing, Tab, the end banner, the next match, the last seconds, time's up —; `assists`: a kill-feed line with a damage assist and one with a flash assist, the scoreboard's K · A · D) |
| `tests/` | `bun test`: parser, collision, loop/interpolation/commands, sim determinism + reset, camera, render contracts, frame builder, smoke, registries, conventions (sim purity — the sim imports only `src/sim/**` and the pure core —, no `console.log`, module size, no cross-project imports); the world (`sim-world`: the store, phases and same-tick rules; `sim-spatial-hash`: the hash against brute force; `sim-placements`: item spawns; `sim-world-soak`: every golden script with `verify()` after each tick; `world-fixtures.ts`: `dummies`, `grenades`, `pickups`, `racks`, `addGrenade`, `addPickup`); the inventory (`sim-inventory`: the kit, uids, keys and belts, the wheel and Q, `give`, instances kept through the floor, and every golden script with uids unique and hands on what is carried; `sim-fixtures.ts`: `arm(sim, s, id)`, `slotItem`, `handSlot`, `holdSlot`, `raise`, `belt` / `setBelt`, `lastSlot` / `setLastSlot`, `emptySlot`); the golden master (`tests/golden/`: fifteen scripts whose event logs and view digests, in `tests/golden/recorded/`, every change must reproduce byte for byte; foundation §5.1); each track's `sim-*`, `world-*`, `soldier-*`, `effects-*`, `audio-*`, `ui-*`, `perf-*`, `looks-*` (the atlas: packing, codes, bins, the GLSL's numbers; the items' models, the ports' anchors); the lead's `integration-*` (input → every sim feature; Dust Yard soak, grenades, fog of war vs the sim's line of sight, URL options; night flashlights, tracer-timed impact sounds, sound pings, prop casters in light rows, bots on long sightlines) and `heights-*` (the client half of the line rule: soldiers eye to eye, things at their height, the eye row's dead zone, light rows over low blocks); teams (P6a: `sim-teams` — relations, the setups, allies, neutrals, a free-for-all, scoring —, `sim-teams-three` — a third team: spawns, rounds, three sides of bots, alliances —, `teams-looks` — the team looks, the palette, the roster, the draws and the fog of war through the real Game —, `teams-lint`: no two sides' teams compared in `src/`); projectiles (P4, with the test-only rocket, 40 mm round, mortar shell and friends of `projectile-fixtures.ts`: `sim-projectiles` — today's three as definitions, a projectile and a throwable that are only data —, `sim-projectile-sweep` — a segment through the world and bodies —, `sim-projectile-motions` — flight, arming and duds, strikes, a skip, no tunnelling at 150 m/s, the rocket, triggers —, `sim-projectile-launch` — launchers, solved pitches, the predicted arc, `incoming`, determinism); modes (P6b: `sim-modes` — the Sandbox behind the interface, a toy mode through every point the sim asks, actors —, `sim-match` — Team Deathmatch and Deathmatch: scoring, limits, a draw, the freeze, the next match, spawning away, determinism —, `sim-assists` — the ledger, the 41 threshold, flash assists, no teamkill or suicide assists, a real fight —, `ui-mode-hud` — the mode HUDs' models, the view's markup, the URL options, the panel's link, the Game in each mode —, `ui-assists`); areas (P5: `sim-areas` — the kind, smoke on it, its events —, `sim-area-flood` — the flood and sight in it —, `sim-blast-walls` — what a blast reaches —, `sim-areas-apply` — doses, smothering, rain and roofs, creeping, gas and the mask, flares by night, zones, a bottle of fire, determinism —, `smoke-walls` — a cloud's and a blast's look at a wall, the GPU's twins —, `areas-looks` — every area's look, none past a wall, the plume against a wall; `world-fixtures.ts`: `addCloud`, `areas`, `clouds`) |

## Contracts

### Sim (`src/sim/`)

- **Input** is only `Command`s: `ReadonlyMap<soldierId, Command>` per `step()`. Missing soldiers idle; bots build
  their commands *inside* the sim (`botCommands` in `sim/bots.ts`, from the state the last tick left) so a server runs
  them too; a command given for a bot drives it instead (tests, replays). Commands are sanitised.
  Buttons are held state and the sim edge-detects them against `Soldier.buttons` (`pressedNow`), **except**
  `IMPULSE_BUTTONS` (Next, Prev, Last): the client sets those on exactly one tick per press, and the sim acts on every
  tick they are set (`hasButton`), so two wheel notches on consecutive ticks are two switches.
- **State** is `SimState`: plain JSON-safe data (no classes, Maps, typed arrays). It holds the fields the plan names
  (hp, armour, team, velocity, aim, inventory + ammo, draw/reload/fire timers, burst, spread, recoil, scope, grenade
  hold, flashlight, status effects, last hit, score, respawn, the bot brain) **and the rules** (`state.rules`; `sim.rules`
  is an accessor), so hashes and snapshots cover everything that changes behaviour. Add fields, never repurpose them.
- **Events** go through `sim.events` (a typed `Emitter<SimEventMap>`, `core/events.ts`) and `sim.log` (this step's
  `SimEvent[]`). Listeners are called once the tick — or the action — is whole, in emission order, each one isolated
  (what one throws goes to `events.onError`, else it is thrown again after all have run); the sim's own consumers (the
  bots' hearing, the spawn guard) hear an event as it is emitted. A listener gets the event's fields exactly as they
  were emitted and, as a second argument it may ignore, the event's stamp (`EventStamp`): `tick` (an action's events:
  the tick the action takes effect on) and `seq`, its number within that tick; `events.onAny` hears every event (a
  recorder, a server). A listener reads the state and never writes it; an action it dispatches waits for the next tick.
- **A soldier's own step** (`sim/soldier-step.ts` `stepSoldier(ctx, s, cmd, hands)`) is apart from the sim that calls
  it in roster order, and **prediction's seam** (`sim/predict.ts`) takes it on a client's replica: `InertContext` keeps
  the step's events (collected), spawns (an inert `World`), blows (cancelling hooks) and dice (its own copy of the
  state's top level) to itself; the few places that write another body or an entity directly ask
  `SimContext.predicting` and do nothing in a prediction (what E acts on, a status dosed on someone else, a carve, a
  detonator). `predictSoldier(ctx, id, cmd, tick, hands)` writes the soldier alone; outside it stay a blow taken,
  death and respawn, the separation pass, seats and what E did.
- **Field groups** (`sim/field-groups.ts`): every field of a soldier, of each entity kind, of an item and of the state
  is `public` (a name, a team, a score, the rules), `presence` (known to whoever perceives the body: where it is, how it
  aims, its hit points — the bar over its head —, what it carries by its kind and what is in hand as it is set; of the
  world, what whoever sees a place sees and then remembers), `team` (its side's: armour, a team's sightings and pings,
  which mines a team has found), `owner` (ammunition, timers, inventory) or `server` (a bot's mind, the dice, the shot
  counter). The tables are typed by the records, so a new field needs its group to compile — and read as types by
  `sim/known.ts`, so a field's group is also whether client code can read it ("What a client may read", above);
  `projectState(state, groups)` copies a state down to a set of groups, `entityUnchanged(e, copy, groups)` asks
  whether a copy still stands. Which set a player gets for a body is the interest filter's.
- **What each client may know** (`sim/interest/`, plan principle 6): a server asks `interestFilter(sim)` — its
  `ShareFilter` — for every seat after every tick. The share's state is whole-shaped (a replica loads it; nothing reads
  a hole), with `state.roster` beside the bodies; a body or a thing out of the player's knowledge is simply not in it,
  and what stands still is kept as last seen until the place is seen again. The share's events are the tick's by
  their classes, plus `sound`, `heard`, `kill`, `remains` (`sim/events-interest.ts`) and the filter's own `entity`,
  `entityEnd`, `areaEnd`, `smokeEnd`, `tile` (`late`). A new event type needs a rule in `EVENT_RULES` to compile and a new entity
  kind one in `KIND_INTEREST` (a test names it); a new sound that carries says how far in its rule, its definition
  (`StatusDef.heard`, `AreaDef.heard`) or its event (`noise.audible`), and `tests/audio-cues.test.ts` holds every
  reach to the audio's. A share is to be read, never written, and read now: what is everyone's in it is the sim's own state (the next tick writes it), what is cut for the player is the filter's (copies shared by every client that is sent the same: `sim/interest/pass.ts`) — whoever keeps a share copies it. On the client: bodies in and out of
  the state fade (`client/systems/soldier-presence.ts`), the dead lie on (`soldier-corpses.ts`), the HUD reads
  `rosterOf(state)`, `leftUnseen(reason)` tells an end that was only a leaving of sight, and a system that takes
  `explode` or `shot` for what it shows takes their `heard` / `sound` too where the unseen one matters to it (the
  fallen are shoved by a blast heard; a blow waits for a tracer from a shot heard: `client/tracer.ts` `HeardShots`).
  `tests/interest-same.test.ts` plays one match whole and filtered and holds the two pictures, and what is heard,
  together.
- **Snapshots** (`sim/snapshot.ts`): `sim.snapshot()` is the whole sim as plain, JSON-safe data — the state (a copy),
  the seed and the mode's knobs (a reset asks for them again), the actions that wait for the next tick, the next
  event's number — and `sim.loadState(snapshot)` makes any sim on the same map go on exactly from it: the state object
  is refilled in place and what is derived is built again (the map's tiles, the world's indices). A client's replica
  is a never-stepped sim that loads the server's. `tests/sim-snapshot.test.ts` saves and loads every golden script at
  several ticks. A snapshot is only as old as its build (the state's fields grow); what lasts is a replay (inputs).
- **Replays** (`sim/replay.ts`, D23): a match as its inputs — the engine's fingerprint and the content hash, the recipe
  and seed, the commands (one entry where a soldier's changes) and the actions by step, the state's hash every second.
  `ReplayRecorder` is told each step by whoever steps the sim (the page's `MatchServer`; `?record=1`,
  `__scrim.game.replay()`); `playReplay` runs one headless and checks its hashes (`bun tools/replay.ts record|check`);
  `?replay=<file>` plays one in the page — its server's ticks take the recorded inputs and the game watches
  (`client/replay-driver.ts` `replayOptions`) —, with everything a live match shows. The
  same hashes in Bun and V8 (`tests/sim-replay.test.ts`).
- **Sandbox actions** outside `step()` — `addSoldier`, `removeSoldier` (emits `leave`), `reset` (emits `reset`, then a
  `spawn` per soldier; same seed, rules and roster — skins included —, so ids repeat), `setSkin` (a soldier's look;
  emits nothing), `give` (an item into a living soldier's inventory, raised as a pickup is: the give-weapon picker;
  emits `give`, then `drop` / `switch` as they happen; foundation P3b), `refill` (the Give panel's "Refill ammo":
  every carried magazine and reserve full, a used-up belt kind back to one — `items/inventory.ts` `restock`; emits
  nothing, as `setSkin`), `takeControl(fromId, toId)` (the sandbox tools: the player takes bot `toId`'s body — its
  brain goes — and `fromId` becomes its team's bot with a fresh brain; emits `control`, which the Game follows by
  moving `localId`; `homeId` stays the player's own) — are the only writes other tracks may make
  (the ui panel, the Game dressing the player). Their events reach handlers as the action returns; the log drops them
  at the next `step()`.
- **Determinism:** fixed `TICK_DT = 1/64`; randomness only from the state's three streams (`sim/random.ts`:
  gameplay `state.rng` — `nextRandom` —, the bots' `state.rngBots` — `botRandom` —, cosmetic `state.rngCosmetic` —
  `cosmeticRandom`: a draw of one never moves another) or stateless `shotJitter(soldier, shotIndex)`. `stateHash()` hashes the whole state, canonically (`sim/hash.ts`: a value's JSON
  image — −0 as 0, NaN and ±Infinity as null — so it is the same on both sides of a wire; about a tick's cost at
  5 v 5); `tests/sim.test.ts` guards it (also that
  `reset()` reproduces a fresh sim exactly), `tests/conventions.test.ts` keeps DOM, WebGL, client code, clocks
  and `Math.random` out of `src/sim/`, and the golden master (`tests/golden/`) holds today's behaviour tick by tick.
  Ids are behaviour too: shot jitter, the bots' sway and a blast push's direction use them.
- **Determinism across engines (D18):** the sim gives the same bits in JavaScriptCore (Bun: tests, golden master,
  dedicated server) and V8 (Chrome, the desktop app, Node), so single player, replays and prediction agree with a
  server. Its maths is `smath` (`src/core/smath.ts`: sin, cos, tan, atan, atan2, asin, acos, exp, log, pow, cbrt ported
  from fdlibm, `hypot`/`hypot3` as `sqrt(x*x + y*y)`), never the transcendental `Math.*`, `Math.pow` or `**` (a square is
  `x * x`): those differ between engines in their last bits. Exact, and used as they are: + − × ÷ %, `Math.sqrt`, abs,
  floor, ceil, round, trunc, sign, min, max, fround, imul. `tests/smath-lint.test.ts` enforces it over every module the
  sim's results depend on (src/sim, src/maps and what they import, read from the import graph), and
  `tests/golden/v8.test.ts` runs the golden master under Node: every log byte for byte, the same state hashes.
- **Smoke** size and density come from `smokeExtent()` (`sim/smoke.ts`) — the sim's LOS, the renderer (`uSmoke`) and
  the smoke particles must all use it. A cloud drifts downwind in the state (fix round; since the weather round
  `smokeDrift(rules, time)` in `sim/smoke-clouds.ts`: `SMOKE_WIND_SHARE` 5 % of the one wind, gusts included, ≤
  `SMOKE_DRIFT_MAX` 0.3 m/s, ≈ 0.1 m/s in the default breeze; its carves with it, never off the ground its canister
  lies on); `SmokeCloud.x, y` is its
  centre now, `originX, originY` where the canister lies (the effects draw it there). Everything reads the centre
  from the state each frame, so sight, the eye row, the veil and the puffs move together (`tests/smoke-drift.test.ts`).
- **Areas** (P5, foundation §3.7): smoke, fire, gas, a flare's light and a mode's zone are one entity kind, `area`
  (phase 60), each an `AreaDef` in `AREAS`; code never names an area (content and looks do). A cloud is an area whose
  kind blocks sight: the code that reads clouds takes `world.sightBlockers()` (in id order) where it took
  `state.smokes`. Every area fills only the tiles it can **flood** from its centre (`AreaEntity.flood`,
  `sim/areas/flood.ts`: octile steps, no corner cutting, out to its radius × 1.08 + 0.75 m; a cloud over open floor and
  low cover, a pool over floor at its own level; never through or over a wall or a tall block); the area is its disc
  within its flood — for sight (the dense spans leave out the rest), for doses (`inArea`), for smothering, and on the
  screen (`SmokeView.flood`, `uSmokeFloodA/B`, `floodSoft`: softly cut just before a wall's face). It doses its status
  every `apply.every` s on the bodies in it (× its strength and density, credited to its owner, friendly fire deciding
  as for a blast); a dense smotherer reaching its heart lowers its strength (fire "smothered" at 0); the rules' `rain`
  and `wet` age it faster and lower it (`AreaDamp`; not under a roof). `startArea` emits `area` (and `smoke` for a
  sight blocker), its end `areaEnd` (and `smokeEnd`). The client draws them by `AREA_LOOKS` (the `areas` system; the
  smoke clouds by the effects), never hidden by the fog of war.
- **Tick order** (`Sim.step`): bots without a command think → for each soldier in roster order: movement,
  flashlight, `stepHands` (grenades in hand included), or `stepDead` → the world's phases (`PHASE`, in order, each
  kind's entities in id order): loose (weapons on the floor tumble and expire) → spawners (racks and item spawns
  refill) → static (dummies) → status (status effects hold, fade and deal their damage) → projectile (everything in
  flight — grenades, rockets, shells — flies and goes off) → area (clouds age) → mode (the game mode's `tick`: its
  clocks and win checks, sim/teams/modes.ts) → team sight (`stepTeamSight`: what each team sees now that everything
  has moved). While the mode freezes play (a match's end) the soldiers are not stepped (they stand, velocity 0), bots
  do not think and the dead stay down; the world's phases go on.
  An entity made during the tick steps in its own phase if that has not started yet (a grenade thrown this tick
  flies this tick). `Sim.emit` also feeds every event to bot hearing (`hearEvent`). A soldier killed this tick
  starts its respawn clock next tick (every respawn takes exactly the delay).
- **The world** (`sim/world/`, foundation §3.3): every world object but the soldiers is a plain record in
  `state.entities`, in id order — a header (`id, kind, x, y, z, vx, vy, vz, angle, owner, team, dead`) and its kind's
  fields, written by one factory per kind: dummies (`DummyEntity`), grenades (`ProjectileEntity`), weapons on the
  floor (`PickupEntity`, `rack`: what holds it) and racks and item spawns (`RackEntity`). `ctx.world` spawns them (an
  id from `nextId`, shared with soldiers; what the map places at populate — racks, item spawns — from its own
  range, `MAP_IDS`, so it never shifts the others), removes them (`dead` until the phase ends; never between ticks)
  and finds them: `all(kind)`, `get(id)`, and the spatial hash's `near` / `along` (4 m cells, synced at each stage,
  padded by `HASH_PAD`, ids ascending — every sim query that scanned all bodies now asks it and gets the same
  answer). Events `entity` / `entityEnd` (with a reason) announce them. E acts on the nearest entity whose kind has
  an `InteractDef` (`sim/world/interact.ts`: in reach, clear floor line, ties to the newest).
- **Rules** (`SimRules`; what the sandbox panel's `SandboxSettings` name is asked for by a `setRules` action, what
  follows from the hour and the weather is written by the sim's environment — the "pushed" and "the client sets" below
  are how these rules came about, not how they are set now): god mode (humans only), infinite ammo
  (the default; grenades too), armour, `botsAi` (off: bots stand still), `botsFire` (off: they aim, never fire),
  `respawnDelay` 3 s, `botRespawnDelay` 4 s, `friendlyFire` (off), `botFlashlights` (appended in M6: each bot presses
  F until its light agrees, AI on or off; the client sets it from the time of day, `flashlightsAt(hours)`: darkness ≥
  0.7, in `rulesFrom` and whenever the hour changes, so the sim stays pure), and `botViewHalfWidth` /
  `botViewHalfHeight` (appended in the feedback round: a bot's "screen", 13.3 × 7.5 m by default; `rulesFrom` pushes
  the view height setting at 16:9). Appended in the weather round: `windX` / `windY` (the one wind, m/s, the way it
  blows; `sim/weather.ts` `windAt` adds the gusts), `visibility` (m; `CLEAR_VISIBILITY` 1000 = no limit) and
  `stepHearing` (the share of their range at which bots hear running steps), pushed by the Game from its
  `WeatherState` whenever they change (`weatherRulesDiffer`). Appended in the playtest round: `botDifficulty` (every
  bot's, `BOT_DIFFICULTIES` id, "normal"), `teamBotDifficulty` (per team over it, for a mode) and `solidSoldiers` (on:
  living soldiers keep their personal spaces apart — `ActorDef.crowdRadius`, 0.8 m between two soldiers, while walls,
  props, cover and rounds meet the 0.3 m body — slide round each other and overlaps are eased apart,
  `sim/separate.ts`; off: they pass through). Appended in the sandbox tools: `gloom` (the client's, from the hour and
  the moonlight: `client/sky.ts` `gloomAt`) — **dark sight** (`sim/dark-sight.ts`): past `DARK_SIGHT.near` / gloom a
  soldier is seen only while `Soldier.lit` (judged once a tick before team sight: its flashlight, a muzzle flash not
  suppressed, a glowing status, an area's `light`, a lamp's pool, someone's beam), by bots, team sight and the fog of
  war alike (`Visibility.canSeeSoldier(x, y, eyeZ, id)`); a `Passive.darkSight` worn on (night vision) sees in the
  dark; `Soldier.exposure` (0..1, judged with `lit`: 1 lit or by day, the moon's share 1 − gloom in the dark, in
  between where a lamp's pool, a beam or a flare's light fades out; 0 dead) is what a guard notices a thief by and
  Heist's light gem — and `noReloads` (`items/reload.ts` `spendRound`, the one place a firing spends a round: nothing spent).
- **One 2.5D line rule** (`traceLine` in `sim/hitscan.ts`, PLAN §3 "Scale"): a line from (x0, y0, z0) climbing
  `rise` m per m is blocked by a solid tile only where its height inside that tile is below the tile's top (off the
  map: always); a falling line meets a low block's top (`LineHit.nz` 1), anything else a face. Bullets and pellets
  (`traceRay`, level at `AIM_HEIGHT` 1.2), the knife (level at its action's `height`, 1.1), the muzzle pull-in, sight, HE,
  flashbangs, blast pushes and the audio's occlusion all walk it; movement (`moveCircle`, bot shortcuts) and reach
  (`tilesClear`: a pickup, the ui's pickup hint) keep every solid. **Thin posts** (fix round): `GameMap.stems` — a
  palm's trunk, the floodlight's pole (`PROP_INFO.stem` radius, taller than any line) — follow the same rule in
  `traceLine` (`LinePost`, `LineHit.post`: a bullet strikes the trunk, wood or metal), so bullets, the knife, sight,
  HE, flashbangs and blast pushes stop at them; reach and the audio's occlusion pass `TILES_ONLY`. Props below chest
  height (barrels, the well, racks, the range signs' boards) are no stems: level bullets and eye-to-eye sight pass
  over them, and their floor dead zones are not modelled. A bullet that runs out of range over a low block
  lands on its top (`impact` z = the top, nz 1, the top's surface). Notes: [tracks/heights.md](tracks/heights.md).
- **One vertical aim** (`traceShot` in `sim/shot-line.ts`; the crouch round, foundation P3c): a round flies in a
  straight line from the muzzle (the wielder's chest) through its aim point. By default — the aim every soldier takes
  without a thought — chest to chest: the chest of the first body along the aim in plan where the round enters it,
  else level (standing to standing that is `traceRay`, to the bit). A command's `aimZ` (at `aimDist`, sanitised to
  0..20 m; `Soldier.aimZ`, `Wielder.aimZ`: null for none) replaces the default: the line goes on past it to the first
  solid, the floor (coming down) or the first body whose band — the floor to its stance's top — it crosses inside its
  circle, through the side or down through the top. The client sends no `aimZ` for a gun (a drone overhead and a mine
  on the floor will); bots never do (`reaches()`, their fire discipline, is chest to chest).
- **Line of sight** is one rule, `lineOfSight(map, smokes, ax, ay, bx, by, az = 0, bz = 0)` in `sim/los.ts`: the line
  rule between the two heights, and a cloud at density ≥ `SMOKE_BLOCKS_SIGHT` hides what lies more than
  `SMOKE_SEE_DEPTH` (0.75 m) into it along the line (per cloud; a grazing chord hides nothing). Soldiers see each
  other eye to eye (`soldiersSee`: `EYE_HEIGHT` at both ends, so it is mutual): over crates, sandbags and low walls.
  Bots see by it; flashbangs use it from the flash to the eyes. The player sees by it too, within `eyeSight(rules)`
  = min(`EYE_SIGHT_MAX` 48 m, `rules.visibility`) (weather round: the limit the bots share): `Visibility.canSeeSoldier()` is `soldiersSee` (bodies, corpses, name tags, radar blips, awnings, the pings
  of shots and steps), so whoever can see and shoot the player over a low wall is drawn; `Visibility.canSee(x, y, z)`
  asks from the eye to a thing's own height (muzzle flashes and tracers at `AIM_HEIGHT`, grenades at theirs, blasts,
  impacts and decals where they are). The GPU's eye row is the same line per angle (a light's row from eye height,
  `SMOKE_SEE_INTO` = `SMOKE_SEE_DEPTH`; no farther than the frame's sight, `uWeather2.w`): behind a low wall the floor is hidden only in its dead zone,
  far × 1.6 / (1.6 − h), and seen beyond; anything above about 1.2 m is seen. `tests/integration-dust-yard.test.ts`
  and `tests/heights-sight.test.ts` hold them together ([tracks/heights.md](tracks/heights.md)). Sound uses
  `clearLine()` (the same line, no smoke); blasts use `blastReaches()` (`sim/projectiles/blast-reach.ts`, P5: an open
  line from where it went off, or from one of eight points 0.4 m round it that the centre reaches — a little wrap round
  a doorway's edge, never through a wall) for the blow, the pushes and the hole in smoke, and the client's blast fire,
  smoke and dust start where `blastReachAlong()` says.
- **Smoke carving** (`sim/smoke-carve.ts`): a bullet whose ray crosses a cloud adds a carve to `SmokeCloud.carves` —
  a capsule of `CARVE.bullet.radius` (0.45 m) round the part of the ray inside the cloud — and an HE blast a disc of
  its radius (4.5 m) — only in a cloud it went off in or whose heart it reaches; a carve's open radius is `carveRadius()` = radius × (1 − (age / refill)²), refill 1.75 s
  (bullet) / 3 s (blast); at most `CARVE.max` (16) per cloud and `CARVE.total` (32: what a frame carries, `MAX_CARVES`) over all clouds (the most filled-in gives way), pruned once filled. Only
  the *dense* stretches of a line count toward `SMOKE_SEE_DEPTH` (`denseSpans`: the cloud's disc less the open
  carves), so `lineOfSight` — bots, flashbangs, `Visibility.canSee` — sees down a fresh tunnel. The eye row must walk
  the same rule per angle (`smokeSeeReach(cloud, eye, dir, max)` is the CPU reference of one cloud's cut). Hitscan
  damage ignores smoke.
- **Sight is one rule** (`sim/perception/`, plan M2.1): a soldier sees another when it is on its screen (`botView`:
  the rules' view rectangle round it, leaned along its aim by `VIEW.lookAhead` × aim distance, ≤ `lookAheadMax` — the
  camera's `LOOK_AHEAD`, `LOOK_AHEAD_MAX`, a test holds them equal; a whiteout shrinks it, `sightScale`, to nothing
  at `BLIND_LIMIT` 0.5), within the rules' visibility, made out in the dark, and the line between their eyes is clear
  (smoke hides nothing from eyes that see heat) — or all of that through a linked pair of portals. `canSee` is that
  rule; the bots and the teams' sight ask its parts inside a look, so a pair's line is traced once whoever asks.
  A *player* sees by `playerView` (`sim/perception/player.ts`): the same line rules from its eyes, over its screen as
  a rule of the match, which the client's fog and a server's filter both ask.
- **Bots' sight** (`sim/bot-senses.ts` `visibleEnemy`): the service's rule, and the bot's own choice of whom to look
  at — in its field of view (or within 3 m, or its current target), not under spawn protection, the nearest.
- **Seen and heard are different things** (`sim/bot-memory.ts`, plan M2.3; defects B1–B5): a sight is who, where and
  when; a sound is a place (off by up to 12 % of its distance, wandering slowly per bot: `heardBy`), when and what
  kind — never who. Firing, suppression (a machine gun's `suppress`), the blind spray, an HE grenade, pre-aim, the
  quick re-sight and the launcher's group read sights only; a sound only sends a bot that is not fighting to search
  (`investigate`), and a search times out (`BOT.searchTime`, its clock running whatever else the bot does). A hit
  gives a direction — a guess `SENSES.hitGuess` (8 m) back along the blow — unless the bot heard the blow's own sound
  within `SENSES.heardFresh`. A drone is a target only when seen (`canSeePoint`); its buzz is a sound (`droneBuzz`).
  Running steps carry `SENSES.hearStep` × `rules.stepHearing`.
- **Flashbangs on bots** (`sim/bot-blind.ts`): below `BLIND.limit` a bot's aim error grows by `BLIND.aimError` ×
  amount and its turn rate falls (`turnScale`); at or above it the bot enters mode `blind` (panic, the harder the
  whiter: `panicOf` — maybe a 0.3–0.7 s wild spray at where it last saw its enemy if it was fighting one, likelier the
  whiter, then it turns away from the flash and backs off, a shuffle just past the limit, a stagger at full, while
  `blindHold` lasts), and on recovery searches with a fresh reaction plus `BLIND.daze` (0.3–0.6 s, once). The bang's
  `deafened` shrinks its hearing, `dazed` its turn and aim (the status mods).
- **Damage** (`sim/damage/`, foundation F2): every blow is a `DamageInfo` (attacker, source, raw damage, where and
  which way; appended: its `type` from `DAMAGE_TYPES`, `penetration`, `byId`, `fromAbove`, and a round's `offset`
  from the body's centre) handed to `applyDamage(ctx, targetId, info)` (the damage dealt): the `damage` hooks may
  change or cancel it (`ctx.hooks`), then the body's `ResistanceProfile` (`PROFILES`: the type's scale; its hit
  zones — the soldier's and the dummy's centre ×1.25, body ×1, graze ×0.75 by the offset, the blow marked with its
  zone —; facing armour against the penetration by the face struck; the threshold), then a soldier's kevlar takes
  half of an armour-taking type (god mode spares humans), hp, `lastHit`, `hit` (appended `damageType`, `zone`), the
  status the type carries, death; or an entity kind's own `damage` (the dummy's). `heal(ctx, id, amount, source)`
  caps at the max, runs the `heal` hooks, emits `heal`.
- **Status effects** (`sim/damage/status.ts`, `status-phase.ts`): `STATUSES` (blinded, deafened, dazed, burning,
  bleeding, gassed, spotted) as data; a bearer's statuses are plain records in the state (`Soldier.status`; an entity
  kind with a `status` list). `applyStatus` doses one (its hold, by default the definition's × the amount; the stack
  rule max / add / refresh; emits `status`); the status phase holds, fades (at `decay`; 0 ends it with the hold) and
  ends them (`statusEnd`), and deals a damaging one's damage in whole-point pulses through `applyDamage`, credited to
  whoever dosed it. `statusMod(bearer, key)` is the product of the mods (speed: movement; accuracy: the spread cone;
  turn, hearing: bots), exactly 1 with none. What does not outlast death ends at it; a respawn clears them.
- **Flashbangs** (`sim/projectiles/flash.ts`, the `flashbang` payload; its numbers are its definition's): the light doses `blinded` on eyes that see the flash — direct glare by facing
  (`flashFacing`) and distance, reflected glare by distance, much stronger where the flash is enclosed
  (`enclosureAt`: a roof over it, walls close round it) — holding `FLASH.holdMax × a²`, fading at the status's 0.6/s;
  the bang doses `deafened` by distance (half through a wall; `sim/projectiles/bang.ts`) and, close, `dazed`. The client shows the
  whiteout as the blindness is (no floor), rings and muffles by the deafness (the tinnitus cue comes with the local
  `deafened` status: the audio director hears every event, `CUE_EVENTS`), fades what the HUD pins to the world — name
  tags, damage numbers, the pickup hint — with the whiteout (`ui/floaters.ts` `glareFade`) and washes the radar out
  with it (`ui/radar-glare.ts`: bleach, a white wash, an afterimage of the pop, a bloom).
- **Explosions deafen** (`sim/projectiles/bang.ts`, the user's ask after P2): an HE blast's bang doses `deafened` like the
  flashbang's (the HE's `HE_BLAST.bang`: whole within 3 m, out by 14 m, half through a wall), on everyone near before
  its blow lands: numb ~4 s at arm's length; the audio muffles and rings by it, a bot hears less far meanwhile. Every
  blast payload may have a `BangDef` of its own (`BlastPayload.bang`).
- **Team sight** (`sim/team-sight.ts`, the user's ask after P2): each tick, per team, the enemies any living member
  sees (the perception service's `canSee` rule, asked in one look) or that wear a `spotted` status a member dosed; `state.sightings` keeps each one's last place and time
  for the enemy's present life. No randomness, nothing else written (the golden master is unchanged). The radar shows
  an enemy only while its team sees it (or the local eye has it on the actual screen), then a mark where it was last
  seen, fading over 3 s (`ui/radar-contacts.ts`); bots and a server can read the same records. A team shares its sight
  only if it is allied with itself (P6a): a free-for-all's members see for themselves (no records; the radar's local
  eye), and allies of another team keep their own.
- **Teams** (`sim/teams/`, foundation F6, P6a; [design/foundation.md](design/foundation.md) §3.9, §5.2 P6a): a
  soldier's `team` is an index into `state.teams`, the teams in play (`TeamState`: its definition's id in `TEAMS`,
  the map's spawn group it spawns at, its score), and how two sides stand is `state.relations` (n × n, row a toward
  column b: `REL.Ally`, `Enemy`, `Neutral`; a side toward itself is `REL.Self`). A team allied with itself is a team;
  one hostile to itself is a free-for-all. Every friend-or-foe rule asks `relation` / `friendly` (Self or Ally) /
  `hostile` (Enemy), each from its own side — never `a.team === b.team` (`tests/teams-lint.test.ts` keeps it out of
  `src/`): rounds and blades pass friends unless `rules.friendlyFire` (never their shooter), an HE spares the
  thrower's friends but not the thrower; bots fight, hear and look back at enemies only; a kill of an enemy scores
  (`kills`, and the killer's team's `score`: the Sandbox's scoring, a game mode's since P6b); a neutral is struck,
  never fought, its death scores nothing. A sim is made with its teams (its game mode's — the Sandbox's raiders (0)
  and task force (1), `versus(2)`: today's rules exactly — unless `SimOptions.teams`, `relations` name others),
  `addSoldier` refuses a team not in play, a reset keeps them (scores zeroed). A team spawns at its spawn group's
  markers (`teamSpawns`: every spawn if the map has none of them, or if its group is -1: the deathmatch's `everyone`); a placement's
  `params.team` is a spawn group (`placementTeam`, `teamOfGroup`). The client never compares teams either: the fog
  of war on bodies, corpses and effects, the name tags, the smoke veil and the radar's friends ask
  `friendly(state, me, s)`; a team's colours and kits are its look's (`client/looks/team-looks.ts`).
- **Game modes** (`sim/teams/modes.ts`, foundation F6, P6b; [design/foundation.md](design/foundation.md) §3.9,
  §5.2 P6b): a sim is made with its mode (`SimOptions.mode`: the Sandbox by default — today's rules to the bit —,
  "tdm", "dm"; `modeOptions` over its knobs), a `GameModeDef` in the code registry `modes()`: its teams and relations
  (unless the options name others), its rules (under the options'), `setup` (its state, `state.mode.state`: plain
  JSON, made again on a reset), `loadout` (what a soldier joins and respawns with: the sim makes soldiers bare and
  dresses them), `spawnAt`, `respawnDelay` (null: down until the mode brings it back), `onKill` (the score, before
  the `death` event; the assist), `onDeath` (what the body leaves: the Sandbox flings the gun), `frozen` and `tick`
  (in `PHASE.Mode`). Team Deathmatch and Deathmatch play matches (`sim/teams/match.ts`): to a score limit or a
  clock, a draw on a tie, frozen at the end (`mode` "end"), the next match after an intermission (every score 0,
  everyone respawned; `mode` "start"). What the HUD shows of a mode is its mode HUD's (`client/looks/mode-huds.ts`
  `MODE_HUDS`: one generic `ModeHudModel` — tiles, clock, leaderboard, banner — printed by `ui/mode-hud.ts`; the
  sandbox's is nothing). **Actors** (`ACTORS`, `sim/teams/actors.ts`): a soldier's body — `Soldier.actor`, its
  team's (`TeamDef.actor`: "soldier" for every team): the stance's heights and crouch (sim/stance.ts reads its
  actor's), radius and hit points at spawn, the heal cap, the resistance profile, the speed factor.
- **Assists** (`sim/assists.ts`, the playtest round; CS2's rules, every mode): each soldier's ledger of its present
  life (`Soldier.ledger`, emptied at every spawn and at death) keeps its enemies' hit points off it and their solid
  doses of a status with an `assist` amount (the blinded whiteout, 0.5); at an enemy's kill one assist goes to the
  other enemy who took 41+ (the most; a tie to the first), else to whoever dosed the solid whiteout the victim died
  in (the latest, not the killer's); a teamkill, a suicide or a death to the world has none. The mode credits it
  (`Soldier.assists`; the match modes only while a match runs); `death` names it (`assisterId`, `flashAssist`); the
  scoreboard shows K · A · D and the kill feed "Killer + Assister [icon] Victim".
- **Breakable tiles** (`sim/damage/tiles.ts`): `MATERIALS` gives each wall material its hp (0 for all today: nothing
  breaks) and what it breaks into; `damageTile` and `changeTile` keep the changed tiles in `state.tiles` (sorted, as
  they now are), apply them to the map (`GameMap`: its own layers, `version`) and emit `tile`; a reset puts the parsed
  tiles back; the client rebuilds its level textures round the tile, the audio's echo rooms follow the version.
- **The throw** (`sim/projectiles/throw.ts`): one mode. `throwLaunch(map, { x, y, aim, aimDist }, def)` leaves at
  `THROW.pitch` from `THROW.height` with the speed (≤ `maxSpeed`) that, flown by `stepGrenadeBody` with the thrown
  projectile's own bounce numbers over the map's floors with no walls, roofs or props, ends `min(aimDist,
  THROW.maxRange)` along the aim within its fuse (at rest, or where the fuse runs out; no fuse: `THROW.maxFlight`); the
  thrower's velocity is not added. `throwArc(map, thrower, projectile)` is `predictArc` of that launch for exactly
  those ticks (`throwTicks`) — for a throwable that goes off on impact (a bottle), to its first contact, where it
  breaks —: what the client draws.
- **Blast pushes** (`sim/projectiles/blast-push.ts`): a blast that pushes (the HE's) shoves every loose pickup (not on
  a rack), then every projectile its motion lets it (`pushable`: grenades and duds, not a rocket or a shell in flight), by
  `blastPush` (strength 1 − d / 6 m along the floor direction away from the blast, blocked by `clearLine`) ×
  `PUSH.drop` 6.5 / `PUSH.grenade` 8 m/s, lift 0.45 of it, with spin; each emits `push`. The client applies the same
  rule to corpses (`PUSH.corpse`) and particles (`PUSH.particle`) on `explode`. Living soldiers: no knockback.
- **Grenade collisions** (`sim/projectiles/posts.ts`, the bounce motion): props that block movement are upright
  cylinders (`GameMap.posts`: radius `PROP_INFO.block × scale`, top `PROP_INFO.top × scale`, taller than any throw
  without one); bodies (living soldiers, standing dummies: as tall as their stance, and nothing rests on one) are
  gathered as the projectile phase starts, and each
  grenade meets those one tick's flight can reach (the world's hash). `predictArc(map, launch, body, seconds)` runs the
  same exact physics (props in, soldiers out), so the arc the client draws is the flight.
- **Projectiles** (`sim/projectiles/`, foundation F4): everything in flight is an entity of the `projectile` kind
  (`ProjectileEntity`: `def` what flies, `item` what launched it, `fuse`, `resting`, `bounces`, `travelled`, `armed`,
  and `age`, `dudAt`, `strike`), configured by a `ProjectileDef` in `PROJECTILES` (content: today's HE, flash and
  smoke with every number the grenade code had). Each tick, in id order: it ages and its fuse burns (-1: none), its
  motion flies it (`MOTIONS`: `bounce`, today's grenade physics; `ballistic`, gravity and linear drag solved exactly;
  `rocket`, a motor pushing along its heading to its top speed with a little wobble in its id's phase, then
  ballistic), it arms (`arm`: distance and time), announces a strike `incoming` s ahead (`incoming` event, predicted
  from the map alone), and goes off — its fuse run out; resting (`rest-or-fuse`: smoke); striking something armed
  (`impact`); a body near once armed (`proximity`) — out of the world ("went-off"), then its payload (`PAYLOADS`:
  `blast`, `flashbang`, `area`, `none`; a handler takes a `PayloadSource` — id, owner, team, item, where — so mines,
  barrels and wrecks will set theirs off the same way: `setOff`). The swept motions sweep each tick's straight path
  against the world (`sweepWorld`: a wall's face below its top, the map's edge, the ground coming down, a covered roof
  or ceiling, stems, low props; walked tile by tile with the corner rule) and, with `hitsBodies`, the bodies in the way
  (`bodiesAlong`: circles and boxes with height bands, padded by its radius, through the hash): nothing tunnels at any
  speed. A shallow strike may skip (`skip`); otherwise, armed and impact, it goes off `STRIKE_GAP` off the surface, or
  it is a dud (`dudAt`) tumbling on as a bounce body, gone `DUD_LINGER` s after it went dud once it rests
  ("expired"). A launcher (`items/projectile.ts`) fires through the trigger gate: `shot`, then `launchProjectile`
  (`launch` event) of what the loaded ammunition names, along the aim through its cone and recoil, at the action's
  speed and pitch — level (toward `Command.aimZ` when given), or solved to come down on the ground under the aim
  point (`solvePitch`: the low arc or the high, over flat ground with the motion's own flight); `predictLaunch` is
  its arc. The client draws a projectile without a look as a plain shell (`client/renderers/shell.ts`) and adds a
  rocket's flame, light and smoke from `thrustShare` (`client/systems/projectiles.ts`).
- **Appended state** (M2–M5): `Soldier.sinceShot`, `spawnPrimary`; `SimState.racks` (since P1 racks are entities);
  `SimRules.friendlyFire`,
  `botRespawnDelay`; `BotBrain` goal / stuck / dodge fields and `stuckCount`. Events appended: `shot.tracer?`,
  `shot.spread?`, `hit.distance?`, `pickup.fromRack?`; the M0 grenade events are now emitted. M6: `SimRules.botFlashlights`.
  Details, numbers and tuning knobs: [tracks/sim.md](tracks/sim.md).
- **Appended state** (the feedback round): `SimRules.botViewHalfWidth`, `botViewHalfHeight`; `BotMode` `"blind"`;
  `BotBrain.flashX` / `flashY` (where the flash that blinded it went off), `sprayTimer`, `dazeTimer`;
  `SmokeCloud.carves: SmokeCarve[]` (`ax, ay, bx, by, radius, at` — the cloud's age when carved — `refill`).
  `Soldier.grenadeHold` 2 (the lob) is no longer used. Events appended: `smokeCarve` (smokeId, source bullet / blast,
  the axis, radius, refill) and `push` (the blast's grenadeId, drop or grenade, its id, where it was, the velocity
  change). Notes: [tracks/feedback.md](tracks/feedback.md).
- **Appended state** (the skins round): `Soldier.skin` (which of its team's skins it wears, `sim/skins.ts`; kept
  through respawns and restarts), `SoldierInit.skin`. Notes: [tracks/soldier.md](tracks/soldier.md).
- **Appended state** (foundation P2): `Soldier.status` (it replaced `flashBlind` / `flashHold`: `blindness(s)`,
  `blindHold(s)`), `SimState.tiles`; `SimContext.hooks`; `EntityKindDef.damage`. Events appended: `status`,
  `statusEnd`, `heal`, `tile`; `hit.damageType`, `hit.zone`, `death.damageType`. Content appended: `DAMAGE_TYPES`,
  `PROFILES`, `STATUSES`, `MATERIALS`.
- **Appended state** (the radar round): `SimState.sightings` (`Sighting`: team, id, seen, x, y, at, by, life; sorted by
  team, then id). Event appended: `sighting` (team, soldierId, seen, by, x, y).
- **Appended state** (foundation P3b): `Soldier.items`, `hand`, `lastHand`, `picks`, `busy` (they replaced `slots`,
  `grenades`, `grenadeKind`, `activeSlot`, `lastSlot`), `SimState.nextItemUid`; `PickupEntity.item` is an
  `ItemInstance`, `RackEntity.weapon` an item id; `SoldierInit.primary` / `spawnPrimary` item ids; `Command.slot` a
  category index; `switch.slot` widened to one. Events appended: `give`. Gone: `Slot`, `SLOT`, `SLOT_COUNT`,
  `WeaponItem`, `fullItem`, `activeWeapon` (the sim reads `heldDef`).
- **Appended state** (foundation P7a): events name items by id — `weapon` (shot, bullet, impact, dryfire, reload,
  drop, pickup), `kind` (pin, throw, bounce, rest), `from` / `to` (switch) are `ItemId`s, a blow's `source` (hit,
  death, `Soldier.lastHit`) a string (an item, or "world"): the same strings for today's eight. Appended: `melee.item`
  (the blade swung), `explode.item`, `flash.item`, `smoke.item` (what was thrown); `ProjectileEntity.item` is the item
  thrown (its look), beside `def`, what flies. Gone: `sim/items/legacy.ts`, `DamageSource`, `shownSource`;
  `sim/weapons-data.ts` (a test fixture now). (`grenadeOf`, which let only today's three grenades fly, went with P4.)
- **Appended state** (foundation P3c): `Soldier.aimZ`, `burstLeft`, `charge` (the last two also `HandState`'s),
  `ItemInstance.locked`, `regen`, `Busy.item`, `hold`; `Command.aimZ`, `item`, `equip`, `seat` (optional),
  `BUTTON.Gadget`; types `BotHints.reach`, `Passive.recharge`, `StatusDef.heal`, `WORN_SLOTS`, `ButtonState.bit`,
  `ActionBehaviour.finish`, `EntityKindDef.deploy` / `detonate`, `DeploySpot`; content: today's weapons' `bot` hints,
  the `mending` status. Events appended: `charge`, `overheat`, `busy`, `toggle`, `use`, `deploy`, `detonate`; the
  `entityEnd` reason "replaced".
- **Appended state** (foundation P6a): `SimState.teams` (`TeamState`: def, spawns, score), `relations`;
  `SimOptions.teams`, `relations`; `createState(seed, rules, teams)` (`TeamSetup`, `sandboxTeams()`); `TeamId`
  (`Team` is its old name: any index now), `NO_TEAM`; content: `TEAMS` (appended to `CONTENT_REGISTRIES`; the
  `test-militia` third team is test-only: in `TEAMS` for a test or a `?testdefs` page alone). Gone: the `TEAMS` constant of `sim/types.ts`,
  `SKINS_PER_TEAM` (a team's `skins`), the kit's `BOT_PRIMARIES` (a team's `roster`).
- **Appended state** (foundation P6b): `SimState.mode` (`ModeInPlay`: `id`, `state`), `Soldier.actor`, `assists`,
  `ledger` (`Contribution`: by, damage, dosedAt); `SimOptions.mode`, `modeOptions`; `SoldierInit.actor`;
  `TeamDef.actor`; `StatusDef.assist`; `createState(seed, rules, teams, mode)`, `createSoldier(id, init, uids,
  loadout?)`, `resetLoadout(uids, s, loadout)`, `fillLoadout`, `kitLoadout`, `LoadoutEntry`; content: `ACTORS`
  (appended to `CONTENT_REGISTRIES`), the team `everyone`. Events appended: `mode` (mode, what — "end" / "start" —,
  winner, match); `death.assisterId`, `death.flashAssist`. Gone: `SOLDIER_PROFILE` (the actor's `profile`).
- **Appended state** (foundation P4): `ProjectileEntity.age`, `dudAt`, `strike` (`def` a projectile id, `travelled`
  and `armed` counted now); `SimContext` unchanged. Events appended: `launch` (soldierId, projectileId, def, item,
  where and how fast, `mountId?`) and `incoming` (projectileId, def, item, ownerId, x, y, z, eta) — silent cues for now;
  `explode`, `flash`, `smoke` and `push` name whatever went off by their `grenadeId`. Content: `PROJECTILES`
  (appended last to `CONTENT_REGISTRIES`). Moved (P4.1): the grenade modules into `sim/projectiles/`
  (`grenades.ts` → `projectile.ts`, `grenade-physics.ts` → `motion-bounce.ts`, `grenade-posts.ts` → `posts.ts`,
  `grenade-throw.ts` → `throw.ts`, `blast.ts`, `blast-push.ts`, `flash.ts`, `bang.ts`), the smoke clouds into
  `sim/smoke-clouds.ts`. Gone: `FUSE` (the definitions' `fuse`), `GRENADE` (their bounce numbers), `HE`, `FLASH`,
  `BANG`, `ENCLOSE` (their payloads'), `explodeHe` (`blast`), `spawnGrenade` (`spawnProjectile`), `grenadeOf`.
- **Bots on long sightlines** (M6; the hints since P3c: `ItemDef.bot`, `BOT.swapBack`): no gun is fired from beyond
  its reach (its hints' `fireRange`: Scattergun 13 m, sidearm 30 m); out there a bot rushes in, and a gun out of
  reach gives way to a lesser one that reaches (`weaponChoice`, `sim/bot-arms.ts`: its guns best first, the knife
  last), which the bot fires walking in until the target is well inside the better one's reach. An item without
  hints is never a bot's weapon.
- **Items** (foundation P3a, [design/foundation.md](design/foundation.md) §3.5): everything a soldier holds is an
  `ItemDef` in `ITEMS` (`src/sim/content/`), plain frozen data — a category (`CATEGORIES`: its index is today's slot),
  a weight, `ammo` (the rounds it loads from `AMMO`, magazine, reserve, a `ReloadDef`) and one `ActionDef` per button,
  Fire and Alt, whose `kind` picks the behaviour that runs it (`BEHAVIOURS`, `src/sim/items/behaviours.ts`: hitscan,
  melee, throw and zoom for today's eight; toggle, consume, deploy and detonate since P3c). The sim reads the definition of what is in hand (`heldDef(s)`), never an item's id, so
  an item that is only data fires, swings and moves by its own numbers (`tests/sim-items-behaviours.test.ts`).
  `stepHands` keeps the old order and `useHeld` the old button order (a zoom Alt on its press → R → Fire → Alt's own
  action while Fire is up); every firing behaviour goes through `pullTrigger` (the kept press, dry fire, the shell
  reload a press cuts short) and supplies what a round does. Behaviours take a `Wielder` — a `HandState` (a Soldier's
  own fields, so a Soldier is one), where it is and what it aims at — so a mounted gun will fire through the same code;
  `wielderOf(s)` fills one scratch object per tick. Events from a mount's hands carry `mountId` (appended to shot,
  bullet, impact, dryfire, reload, melee, scope, pin and throw; absent for a soldier's own). `WEAPONS`, today's
  weapon table as a view of `ITEMS`, is a test fixture since P7a (`tests/weapons-view.ts`; nothing in the game reads
  it; `tests/sim-items-legacy.test.ts` holds it to the old table).
- **Looks** (foundation P7a, [design/foundation.md](design/foundation.md) §3.10, `src/client/looks/`): everything a
  player sees and hears of an item is its look (`ITEM_LOOKS`, by the item's id: a registry of plain frozen data) —
  the model it is drawn with (P7b's atlas) and its anchors, how the rig holds it (hold style, `holdOffset`), reloads
  it (a reload style keyed on the model's anchors) and works its action (a cycle style), its fire style
  (`FIRE_STYLES`: a gun's, a shotgun's pellets, a blade's, a throw's), its `GunLook` (flash, light, kick, casing,
  magazine, smoke, tracer, exit wound) or `GrenadeLook` (size, arc and trail colours), its `SoundLook` (a
  `ShotVoice`, casing, cycle, reload clicks, draw, clatter, bounce) and its icon (`ICONS`: SVG paths). Events name
  items by id (P7a widened `weapon`, `kind`, `from` / `to` and a blow's `source` from today's unions: the same strings);
  the effects, the audio, the rig, the HUD and the kill feed look an event's item up (`lookOf`, `iconOf`,
  `itemAnchors`, `firesPellets`, `strikeOf`) and read its styles, never its id: `tests/looks-lint.test.ts` keeps
  item ids out of the code (content, looks and maps aside) and `tests/looks-items.test.ts` holds every look to its
  item. An item without a look shows nothing of its own (no flash, no sound, empty hands, the world's icon). A new
  gun is a definition, a look and a model (the recipe: foundation §5.2 P7a; `tests/looks-new-gun.test.ts`). A gun
  with modes looks by the mode it is in (`ItemLook.modes`: a model, fire style, `GunLook` and voice per mode id — a
  suppressor on or off): shots and bullets carry `mode`, and the effects, the shot's voice, the muzzle anchor, the
  model in hand (the rig's `WeaponPose.mode`) and on the floor (the pickup's instance) follow it; the `suppressed`
  fire style (no sparks, a faint tracer; its look: a small flash, no light). The mechanics sound as the look says
  (`SoundLook.charge`: a revolver's hammer on a charge's start; `toggle`: a selector's click, a can's thread through
  the channel and its seat — `audio/synth-mechanics.ts`); a revolver throws no brass and dumps its empties on its
  reload (`GunLook.dump`, the `cylinder` reload style); the HUD names a mode by its label (`ItemMode.label`: the chip after the gun's name; a change of it
  called out under the crosshair, `ui/mode-callout.ts`).
- **The inventory** (foundation P3b, `src/sim/items/inventory.ts`, `switching.ts`): a soldier carries item instances
  (`Soldier.items`: `ItemInstance` — its own `uid` from `state.nextItemUid`, `def`, `count` (a stack), `mag`,
  `reserve`, `ammo`, `mode`, `heat`, `spin`, `on`) by category index, then in the order they came; `hand` is the uid
  in hand (-1: nothing — a dead soldier whose gun flew; `heldDef` is then HANDS, bare hands), `lastHand` what Q goes
  back to, `picks` per category the uid last held in it (what its key raises), `busy` a channelled use (null: none; P3c's
  `items/channel.ts`). `Command.slot` is a category's index (sanitised to `CATEGORIES`): keys 1–4 as ever, 5–7 heavy,
  deployables, consumables; a belt (a category that cycles: the grenades) moves to its next kind still carried on its
  key again; the wheel steps through the categories that hold something; Q falls back, when what was left is gone, to
  the one before it, then the knife, sidearm, primary, grenades, heavy, deployables, consumables. A kind used up stays
  on its belt at 0 until the next spawn (`carried`: one left, or infinite ammo); a throw uses one up (`useUp`: the next
  of it after its `redraw`, else the belt's next kind, else what was held before, else the best). Pickups carry the
  very instance let go of (magazine, reserve, uid); racks and item spawns a fresh one; E into a full category lets go
  of its pick (a gun tossed aside), `give` the same. The spawn kit is data (`content/kits.ts`). A load over 8 kg
  slows its soldier (`load`, `items/weight.ts`: 2.5 % of the run speed a kilogram, to 0.6; today's loadouts weigh
  5.7–6.9 kg). `Command.item` raises a given item as its key would.
  Inventory space is shared by pickups, grants and the HUD (`items/space.ts`): slots 1, 2 and 5 hold one weapon;
  slot 3 holds the knife (the category's `reserveTag` pocket) plus one other melee weapon, cycling on 3 again.
  Other keyed categories accept every distinct kind (`CategoryDef.capacity: 0`), with each item's own stack limit.
  Cycling and stacking are separate: `stacked: false` keeps independent melee weapons' magazines and fuel intact.
  Worn gear still shares its physical slot (eyes, face, arm, shoulder), with one body armour item. Walking over loose
  items collects anything that fits without replacement, including stack refills and empty worn slots; E replaces
  occupied slots. Racks, pickup hooks and the recent-own-drop cooldown keep their rules.
- **Item mechanics** (foundation P3c, `src/sim/items/`; every one proven by test-only items, none used by today's
  eight): the trigger's `burst` (count rounds per press at its own rate) and `charge` (hold to charge; fires full or
  on release); `spin` (spins up while its button is held; `needsSpin` fires only at full spin) and `heat` (rounds heat
  it; at `lockAt` it overheats — nothing fires — until it cools to `unlockAt`; the HUD's heat bar); `modes` (a mode
  reshapes Fire: `fireOf`) and the `toggle` behaviour (the next mode, or on / off, at once or over a channel); worn
  equipment (carried, never held; `Command.equip` toggles a worn slot over its toggle time; while on, its passive
  keeps statuses its tags block off and scales doses — `applyStatus` — and its battery drains); `AmmoUse.regen`
  (magazines that refill while not fired); channels (`Soldier.busy`: a consumable used, a deployable placed, a
  toggle's time — the hands busy, cancelled by letting go, a switch, a drop or death); `consume` (heal — over time
  as `mending` —, cleanse by tag, refill reserves), `deploy` (an entity kind's `deploy` factory at a spot on the
  floor, ahead or on a wall; `maxOwned` where a kind keeps a cap — the drone, the ammo box; mines have none) and `detonate` (every entity of a kind the soldier owns, through the kind's
  `detonate`). `carryItems` runs heat, spin, regen and batteries after the hands each tick. Details and the recipes
  for the items of phases 3–6: foundation §5.2 P3c.
- **Seats and mounts** (Phase 7 emplacements, [tracks/emplacements.md](tracks/emplacements.md), `src/sim/seats/`):
  an entity with a crew (its kind's `crew(e)`: a `CrewDef` — seats and mounts —; its state `seats`, the soldier in
  each or -1, and `mounts`, a `MountState` each: an item instance and a pair of hands, `yaw`, `aimDist`) is manned by
  E (`takeSeat`) and left by E, by `Command.seat` to another of its seats, by death or by leaving the game
  (`leaveSeat`: "left", "moved", "died", "gone"; the trigger let go, a reload stopped, the soldier's own item raised
  again). A seated soldier (`Soldier.seat`: the entity, -1 none; `seatIndex`) is stepped by `stepSeated` instead of
  `stepSoldier`: it stands where its seat is (moving with its mount's traverse; later a vehicle's base), and its
  command drives the seat's control — "aim" turns the seat's mounts toward the aim point at their turn rate inside
  their arc, and the buttons work the first mount's hands through `mountWielder`: the same `useHeld`, reload, heat
  and spread code as a soldier's own gun, its events carrying `mountId` (the entity), the soldier credited. A
  mount's shells land inside `ProjectileAction.dispersion` (seeded per shot). The one kind today is the emplacement
  (`EMPLACEMENTS`: MG nest, mortar pit; the map's `mg` / `mortar` placements); a vehicle is the same crew on a moving
  base (the recipe: tracks/emplacements.md). Seated, the hand holds nothing: what it held is put away
  (`Soldier.putAway`, appended by the playtest round: a pulled pin back in, the scope dropped) and raised again as it
  leaves; a trigger held down as it sits fires nothing until let go (`MountState.latched`). Appended state: `Soldier.seat`, `seatIndex`, `BotBrain.manGoal`,
  `manCooldown`, `manIdle`; `EntityKindDef.crew`; `ProjectileAction.dispersion` (`DispersionDef`); `Command.seat`
  (P3c's) is read now. Events appended: `seat` (soldierId, entityId, seat, taken, reason, where). The golden master
  is unchanged (nothing in the frozen maps has a crew).
- **The drone** (Phase 7, [tracks/drone.md](tracks/drone.md), `src/sim/drone/`): a crewed entity with one **remote
  seat** (`SeatDef.remote`: the soldier stays where it stood, a body; `control` "fly": its command is the drone's
  stick, facing, height and drop, integrated in the control phase). Launched by the kit's deploy (`DeployAction.pilot`
  seats the owner; `sky`: only under open sky) or a station's E; `leaveSeat` "lost" when the link is cut. A body at
  altitude (a band round its height): rounds aimed up (`Command.aimZ`) meet it, including rising into it from below;
  a blast reaches a banded body by its 3D distance. Spotting doses `spotted` (by the pilot) for team sight. Appended:
  `EntityKindDef.footprint` (walked round: the emplacements' guns, the stations' tables), `BodyKind` "drone", the
  `drone` event (launch, drop, empty, home, descend, land, dock, pickup, down, flat, lost, crash, gone), `DRONES`;
  the bounce motion's `predict` for impact-fuzed projectiles. Client: `Camera.follow` / `eye` / `sky` (the view and the
  eye a remote seat looks through; `Visibility.update(…, sky)`), `PostParams.feed*` (`uPost9`).

### Maps

ASCII rows plus a legend. Built-in characters (`BUILTIN_LEGEND` in `map-parser.ts`):

| Char | Tile | Char | Marker (on sand) |
| --- | --- | --- | --- |
| `.` `,` `_` `:` `=` | sand, packed earth, paving, stone, planks | `A` `B` | team 0 / team 1 spawn |
| `-` `;` | covered paving, covered stone | `D` | training dummy |
| `n` `x` `s` | low (0.95 m): sandstone, crate, sandbags | `w` | bot waypoint |
| `#` `X` | wall (2.2 m): sandstone (trim), crate stack | `P` `L` `F` `o` `O` `R` | palm, lantern, floodlight, barrel, well, rack |
| `H` or space | tall (3.0 m) sandstone block (trim) | `^` `v` | dome, vent (make the tile a tall roof) |
|  |  | `a` | awning (on covered paving) |

A legend entry is `{ tile?: TileSpec, marker?: Marker }` and may not shadow a built-in. Tile heights are stored in the
tile texture as bytes of 1/80 m, so the standard heights are exact and doors can sit anywhere in between. A rack
marker may name its gun (`{ kind: "prop", prop: "rack", weapon: "longshot" }` → `PropPlacement.weapon`); a marker's
`label` reaches `PropPlacement.label` (the range signs' distances, prop kind `sign`). Dust Yard puts its spawns on
paving with its own legend (`@` team 0, `$` team 1), since the built-in `A` / `B` stand on sand.

**Props** (`PROP_INFO` in `map-types.ts`): `block` (the circle bodies walk round), `onRoof`, `light` (colour, reach,
height: lanterns hang at 1.8 m under the 2.2 m roof), and `top` — the height of the body grenades fly over and land
on, which is also what its shader draws (`#define`s in `entity-props-yard.ts`; for the barrel and the well, how tall
its sun shadow is too): barrel 0.92, well 0.85, rack 0.84, sign 1.13 m; palms and the floodlight pole have none
(taller than any throw).

**Lookouts** (`MapDef.lookouts`, appended in the fix round): tile rectangles where the local player's camera leans
`LOOKOUT.lean` (0.8) of the way to the cursor, up to the lookout's `reach` (m), instead of 0.3 capped at 5 m, so far
targets can be aimed at (Dust Yard's range platform: the 35 m dummy); `client/systems/lookout.ts` (world registry)
eases the camera's `lookAhead` / `lookAheadMax` in and out. Bots' screens keep the plain lean.

**Covered tiles** have a roof at `COVERED_ROOF_HEIGHT` (2.2 m): below it nothing gets sun and sky light is
reduced (`roofAt()` in `lighting.ts`, used by floors, wall faces, entities and lit particles). Solids never count as
open sky, so pillars inside an arcade keep it roofed; flag a solid `covered` to roof its top too. Since the overhead
round the roof is drawn as a faint layer (`client/systems/roofs.ts`, `glsl/entity-roof.ts`: the skin a hint of the
material its floor gives it, the beams and the outline stronger, the local soldier cut away), the rain falls onto it
and splashes there, and snow lies on it; an awning's tile is the awning's.

**Maps as data: the builder** (`src/maps/builder/`, Phase 2). A big map is authored by code over layers, not typed
as ASCII: per tile a solid class (the height), a floor material (open ground, or a solid's roof), a wall material and
flag bits; markers at tile centres (spawns, waypoints, dummies); props, typed placements and lookouts anywhere; the
road graph. `encodeMap` writes the same `MapDef` the parser reads (a built-in character wherever one means exactly the
tile, else the next free character, Latin letters past ASCII), so the ASCII format stays a loader and a def round-trips
(`tests/map-builder.test.ts`). Shapes are plain functions over tile rectangles (roads, buildings, walls with gates,
nests, pits, town blocks, rocks); randomness only from `b.rng(salt)`, so the same seed builds the same map.

**Props anywhere** (`MapDef.props`, `PropSpec`): after the grid's markers, at any point, their cosmetic seed and
default rotation from where they stand.

**Typed placements** (`MapDef.entities`, `sim/map-placements.ts`): one generic shape for what comes next —
`{ kind, x, y, angle, params }`, the kind a `PLACEMENT_KINDS` definition (car 4.4 × 1.9, pickup 5.3 × 2.1, humvee
4.9 × 2.3, tank 7 × 3.6 m — too tall for a covered roof —, mg, mortar, drone-station, item), `params.team` for a team's
own, `params.item` for what an item spawn holds. Nothing in the sim consumes them yet; the parser checks the kinds,
the map tests keep every footprint on open ground of its own, the radar and its plan draw them.

**The road graph** (`MapDef.roads`): nodes at junctions and bends, edges along road centre lines with their drivable
width and kind (highway, road, street, track) — for vehicle bots, plan on the graph, then drive the lane. The builder's
`road()` paints a band and adds its edge (`lane` records a narrower drivable width, a checkpoint's). Dust Valley's tests
hold it connected, every edge at least the tank's width + 2 m and clear of walls and props along its whole length, and
room to turn the tank on the spot (a 3.9 m disc) at every junction and bend.

**Living and industrial ground** (`glsl/materials-terrain.ts`): floor names `grass` (layered blades, dry tufts),
`mud` (churned clods, damp pockets), `metal` (two-metre steel plates, raised tread, rust and recessed fasteners),
and `brick` (staggered fired bricks, chipped bevels and mossy mortar) work anywhere a `FloorName` does — for example,
`b.paint(rect(10, 20, 6, 4), "grass")`. Turf and mud blend through bare soil at their borders; sand still drifts over
neighbouring edges. Each material has its own rain darkening, film and drainage. Metal uses the metal impact /
footstep surface, brick stone, and turf / mud earth. The floor changes no collision or movement rules. Doghouse
uses them in its gardens, courts, workshops and loading aprons. `bun tools/shot.ts terrain /tmp/terrain-shots` checks
six views at play scale, close up and in rain (`TERRAIN_ONLY` filters comma-separated view names).

**Made ground and rock** (appended materials): asphalt (bleached, patched, cracked; an edge line wherever it meets
other ground; a dashed centre line along tiles flagged `TILE_FLAG.Lane`), concrete, gravel; walls of natural `rock`
(bedded faces, wind-scoured rounded tops — the ridges and outcrops) and cast `concrete` (barriers, T-walls). Flags
`Paint` (white road paint over the tile: a helipad's H, crossings) and `Bay` (a yellow line round the flagged area:
parking bays, a pad's border) paint any made ground. Street lamps (prop `streetlight`: a pole, an arm `STREET_ARM`
out over the road, a shadowed point light under its head from dusk to dawn, `client/systems/map-lights.ts`).

**Bulkhead lights, and the modes a map suits** (appended, the Depot): prop `bulkhead` is a caged lamp on an outside
wall — placed at the wall's face, looking along `rot` out of it; its light hangs `BULKHEAD_OUT` m before it, for the
sim's lamp (`sim/lamps/lamps.ts`: on a circuit like any lamp) and the client's light (`client/systems/map-lights.ts`:
a lantern's, a little whiter) alike; its model (`client/looks/fixtures/bulkhead-model.ts`, a fixture) is drawn by the
props system, its glass glowing by its lamp's power. `MapDef.modes` names the game modes a map suits
(`src/maps/modes.ts`: `mapSuits`, `FIGHT_MODES`; absent: every mode): the menu's setup, the sandbox panel's Map group
and a session's change of mode offer or keep a map for those only — a hint for the hosts, never a rule of the sim.

**A mode's night eye** (appended, Heist): `ModeHud.nightEye` (`client/night-eye.ts` `NightEye`: the least moon, sky
and bounce light its night is drawn with, the share under a roof, the wall bases' occlusion). The sky system applies
it to the frame's `sky` by the hour's moon share, so a dark night's picture can be read where no lamp reaches, while
the sim's night — `rules.gloom` and `dark`, what is lit — is untouched; night vision's gain follows what is drawn. A
mode without one is drawn as the sky has it. Heist's is `client/looks/heist/night.ts`.

### Renderer (`FrameView`, `src/render/frame.ts`)

- `camera`, `time`, `dt`; `sky` (sun direction/colour/softness, sky and ground ambient, covered ambient, AO strength,
  time of day, wind, heat, and `casters?`: ≤ `MAX_CASTERS` (16) prop sun-shadow casters, `CasterView`); `fog` (eye,
  enabled, outside dim/desaturate/cool, 150° focus cone);
  `lights` (≤ 16: position + height, colour, radius, cone, `shadowRow`; appended in the smoke-lights round
  `smokeMask?` / `smokeGround?`: the clouds its reach touches and their ground, set by the FrameBuilder's
  `markSmokeLights`); `shocks` (≤ 8: ring or heat haze);
  `smokes` (≤ `MAX_SMOKES` = 16, the sim's own cap, so the eye's row, `Visibility.canSee` and the bots always agree;
  from the sim via `smokeExtent`; P5: `SmokeView.flood`, the sim's flood, read by every look of a cloud); `entities` (`EntityDraw.depth?`: soldiers, dummies, models (weapons, grenades) and
  shells in flight write depth, so brass or blood on the floor under them is hidden; `EntityDraw.overhead?`: a
  canopy — a palm's crown, an awning, a lantern, the roof layer — drawn after the particles under it, overhead
  round; `EntityDraw.entityId?`: the sim entity drawn, which a view may leave out); `windows?` and `hide?` (the portal
  gun, appended: each `WindowView` a portal's window on the floor — with a `view`, a `FrameView` of its own rendered
  first into a 320² target, the live view round the other end of its pair, `hide` being the portal it looks out of;
  without, a swirl — render/portal-views.ts; GPU passes `portals`, `windows`); `glow` and `lit` particle batches (`ParticleBatch.low?`: the first `low` under the overhead layer, the rest
  above every canopy drawn, `DrawLists.overheadTop`); `decals` (new
  stamps; `DecalStamp.z?`: the surface height it marks, −1 any; `DecalStamp.face?`: a mark on a wall face, for the
  face layer) and `clearDecals` (one frame after a restart); `post`; `weather?` (`WeatherView`, weather round: the mix,
  the ground, the sight, blowing dust and snow, the flash, the mist's and sand's drift, how many drops, splashes and
  flakes to draw).
- **Uniform block** (`frame-uniforms.ts`): one layout table (name, array size by its `#define`, comment) generates both
  the GLSL `Frame` block and `packFrame`'s offsets. Append fields at the end only (a test pins the M0 offsets). Counts:
  lights `uCam3.z`, shocks `uCam3.w`, smokes `uFog2.z` (`LIGHT_COUNT`, `SHOCK_COUNT`, `SMOKE_COUNT` in GLSL). Post
  parameters go to the composite as plain uniforms. Appended in M1: `uWorld` (x: caster count), `uCasterA[16]` (base
  xy, top, body radius), `uCasterB[16]` (kind 0 cylinder / 1 palm, seed, crown radius, sway). Appended in M3:
  `uArcs[MAX_ARCS = 4]` (damage arcs: world angle toward the source, strength). `MAX_SMOKES` rose from 8 to 16 in M6.
  Appended in the fix round: `uLightD[MAX_LIGHTS]` (x: a light's distance² falloff, `LightView.falloff`, default
  `LIGHT_FALLOFF` 0.35; a muzzle flash by day uses 0 and reaches further, so its shadows read against the sun). Appended in the
  weather round: `uWeather` (rain, snow, mist, extinction σ), `uWeather2` (wet, puddles, snow cover, sight: the eye
  row's reach), `uWeather3` (blowing dust, blowing snow, flash, storm), `uWeather4` (the flash's direction,
  overcast), `uWeather5` (the mist's and the sand's drift). The smoke-lights round fills `uLightD`'s y, z, w (smoke
  rows 1 / 0, the ground its clouds stand on, the mask of its clouds) and appends `uSmokeLit` (x: lights crossing
  smoke, `SMOKE_LIT` in GLSL). Appended in P5 (the playtest round's walls): `uSmokeFloodA[MAX_SMOKES]` (each cloud's
  flood window: x0, y0, w, h; w 0: no flood, the whole disc) and `uSmokeFloodB` (their rows, one float per row of
  tile bits, `MAX_FLOOD_ROWS`; a side at most `FLOOD_MAX_SIDE`), read by `glsl/smoke-flood.ts`. Appended in the fix
  round: `uMelt` (the snow's regrowth clock less its rebased part, 1 once anything melted), with `FrameView.melt?`
  (`MeltView`: the clock, `any`, `clear`, this frame's `MeltStamp`s — discs, and strips along a beam).
- **Occlusion rows** (`occlusion-layout.ts`): an RGBA16F texture, `OCC_ANGLES` (512) × `OCC_ROWS` (1 + 16), rebuilt
  every frame by one pass; texel i covers the angle `(i + 0.5) / 512 · 2π − π`. Every row is the one 2.5D line rule
  per angle from an origin at a height: row 0 the eye (`EYE_HEIGHT`; its reach also cut `SMOKE_SEE_INTO` into dense
  smoke, the sim's rule), row 1 + i light i (lights with `shadows: true`, numbered by the FrameBuilder). R hard reach
  (first solid at least as tall as the origin, its own tile excepted: a lamp on a wall), G / B the low run (lower
  solids, the origin's own tile included — a flashlight held over a crate; a later run starting inside the first
  one's floor shadow joins it), A its height. A point is lit (seen) within R and, past the run, where the line from
  the origin to it clears the run's far edge (`rowShadow` in GLSL, `rowSees` on the CPU). Since M6 the frame's prop casters cut the light rows too (`casterCut`): a
  prop at least as tall as the light (a palm trunk, a pole) stops it, a lower one (a barrel, the well) becomes the low
  run when it comes first; the eye's row is cut only by the thin posts among them (`stemCut`: casters at least as tall
  as the eye on the open floor — palm trunks, the floodlight's pole — exactly the sim's `GameMap.stems`, fix round).
  `client/sight.ts` is the CPU
  reference (`occlusionRows(grid, eye, smokes, lights, casters)`); the world `occlusion` scenario compares the two
  texel by texel. **Smoke rows** (smoke-lights round): the texture is `OCC_TEX_ROWS` tall; above the occlusion rows,
  light i's `SMOKE_ROW_TEXELS` (3) rows from `SMOKE_ROW0` hold, per angle, where its ray first enters and last leaves
  the clouds its reach touches (s0, s1) and the smoke crossed at ten steps between them ((k/10)^1.5 of the way),
  written only while a light crosses smoke (`glsl/smoke-light.ts smokeRowTexel`; `client/smoke-light.ts smokeRow` is
  the CPU reference, the `smoke-lights` scenario compares them texel by texel).
- **LIGHTING** (`glsl/lighting*.ts`, one module for floors, walls, entities and lit particles): `occRow(row, dir)`,
  `occReach`, `lightShadow(i, pos)` (reads the two nearest texels and blends their shadows; `glsl/light-rows.ts`, the
  row reading every light loop shares — the rain's drops and splashes and the snow's flakes too, fix round), `pointLights`,
  `sunShadow(pos, n)` = roof × `sunMarch` (exact walk of the height field, soft penumbra) × `casterShadow`
  (`gSkipCaster`: a prop's own base), `roofAt`, `coveredAt`, `coverDepth`, `wallAO`, `ambientLight`, `shade`,
  `rowLight(row, origin, height, pos)` (a row read like a light's: the two nearest texels' verdicts), and the fog of
  war: `visibilityAt(p, z)`, `visibility(p)`, `seenAtZ(p, z)`, `seenAt(p)`, `applyFogAt(col, p, z)` (entities and
  particles at their height; soldiers and dummies at `EYE_H`: `bodyOutAt`), `applyFog(col, p)` (on the ground),
  `applyFogSurface(col, pos, n)` (the scene; wall faces at the face point's height). Props finish through `propOut`
  (fogged at their own height over their base; veiled inside a smoke cloud as a body is, smoke-lights round); the
  arcade's awnings through `roofOut` (always seen, like the roof they hang from, only the focus cone dims them; fix
  round). Light through smoke (smoke-lights round, `glsl/smoke-light.ts`): `pointLights` dims each light crossing
  smoke by the smoke on its path (`lightSmoke`: the smoke rows) and by `gLightVeil` (the scene's veil over the point:
  a lamp's pool under a cloud is hidden as a body is); `smokeGlow` (the light the smoke over a point scatters to the
  camera, the scene adds it × (1 − veil)); `smokeLampMask` / `smokeLampsIn` (a cloud's puffs lit per fragment by the
  lights that can reach them, `lightSmokeGlow`: the beam and the light scattered on inside the cloud).
- **Weather** (weather round, [tracks/weather.md](tracks/weather.md)): the scene lays snow before the decals and
  blowing sand and snow and the wet after them (`glsl/weather-surface.ts`), stretches highlights on a water film
  (`specLobe`), and adds the mist after the fog of war, with it on or off (`glsl/weather-mist.ts`, in `applyFogAt` /
  `applyFogSurface`). Every entity and lit particle takes the mist at its own fragment's point and height (`propOut`
  and `roofOut` at `rayPoint(z)`, `bodyOutAt` at the body's point, shadows and rings through `mistOver`; the fog of
  war keeps its own judging point: `warFogAt`), glows scatter and flames dim by `mistTransmit`. The renderer builds
  weather-free copies of the scene (`SCENE_CLEAR_FS`), every entity look and both particle batches
  (`render/weather-free.ts`, `#define NO_WEATHER`, and since the smoke-lights round `NO_SMOKE_LIGHT`) with the rest,
  draws them whenever `weatherOnScene(view.weather)` is false and no light crosses smoke (`lightsCrossSmoke`), so
  clear weather without smoke-crossing lights costs nothing.
  Rain, splashes and snow are the weather pass (`render/weather.ts`), after the lit particles, before the additive
  entities; a lightning flash is the sun for its moment (`client/weather-sky.ts` `lightningSky`).
- **Entity shaders** are merged from per-track lists (`glsl/entities-world.ts`, `-soldier.ts`, `-effects.ts`, `-looks.ts`): a new
  look is a new `entity-*.ts` exporting a fragment shader built on `ENTITY_PRELUDE` (`over()`, `finish()` lit by
  `LIGHTING`) plus one line in the track's own list. Ids must be unique (tested). Parameters: `uEnt`, `uHalf`,
  `uP[4]`, `uExtra[16]` (rig joints).
- **Models** (foundation §3.10, P7b): a gun, a grenade, later a projectile, a vehicle or an emplacement is a `ModelDef`
  of parts (`client/looks/`), packed into the model atlas (`render/model-atlas.ts`, texture unit 11, `uModels`) and
  drawn by one GLSL loop, `drawModel(s, row, origin, yaw, pitch, roll, anim, anim2, px)` (`render/glsl/model.ts`;
  it needs `SOLDIER_PRELUDE` and `WEAPON_LEGACY` + `MODEL_CUSTOM` before it). Two builds: `WEAPON_GLSL` (the soldier
  shader: `MODEL_HELD` — solid parts met as impostors, no fine noise, no turret code, so the loop costs the soldier
  program few registers) and `MODEL_LOOP` (the `model` shader: every primitive in full 3D). Parts are laid in the
  order written: within a few millimetres of height a later part goes over an earlier one, so a detail comes after
  what it sits on. The soldier shader draws the held item's row (`uExtra[15].x`) — its rotary barrels' turn and its
  heat in `uP[3].xy`, and what is worn for it (`uP[3].z`: a minigun's ammo pack, and the feed chute between the two
  models' `hose`s, atlas H7: `entity-soldier-kit.ts`) —; the `model` entity shader (`entity-model.ts`) draws one
  model where it is: `uP[0]` origin + yaw (a legacy weapon: where it lies), `uP[1]` row, pitch, roll, scale (< 0 the
  soldiers' draw scale), `uP[2]` action, light, spin, heat, `uP[3]` the base the fog of war judges and the height
  it judges it at (P7c: the floor it lies on — a rack's top — or the height it flies at; its contact shadow lies
  there), the contact shadow's strength; `uExtra[0]` the magazine's state, turret yaw, barrel pitch, wheel turn —
  every draw sets it (a stale value would move another's parts). Draw it with `client/looks/model-draw.ts`
  (`drawModel`, `drawLying`); the entity renderers draw weapons on the floor and on racks and thrown grenades with it
  (`client/renderers/`).
- **Particles:** 12 floats each (pos+size, rgba, vel+stretch+kind; a per-particle seed rides in the kind's fraction).
  Kinds are append-only (`client/particles.ts`). Glow (additive): 0 glow, 1 spark, 2 ring, 3 streak, 4 star (muzzle
  flash), 5 tracer (halo), 6 flame, 7 front (a sound ping: Sonic Sense's wavefront, its width in metres in `stretch`).
  Lit (alpha, lit by `LIGHTING`): 0 puff, 1 dust, 2 chunk, 3 droplet, 4 casing, 5 slab, 6 wall mark, 7 smoke, 8 brick,
  9 flare (emissive star), 10 tracer core, 11 fire, 12 carved smoke (a cloud's puff), and appended in P5: 13 gas (a
  toxic cloud's wisp, lit as smoke), 14 flames (a slice of a burning pool's flames at one height, blue its height's
  share) and 15 fuel (a pool's fuel burning on the ground) — both emissive, in world space (a layer's quads make one
  sheet), red the brightness, green the heat, alpha how fully it burns; their grain from the quad's size —, 16 core (a
  flare's burning core, its own HDR colour, alpha its white-hot heart); the fire kinds' shading is
  `glsl/particle-fire.ts`. Soft quads — puffs, blast smoke, fire, glows, flames, gas, a pool's flames — are cut where a
  wall stands between their centre and the fragment (`glsl/wall-cut.ts`, P5). The pool collides with the tile grid
  (`walls`), rests, reports landings (`stamp`); `spawnTracer`, `emit` (one frame only; drawn after the pool, in emit
  order). Details: [tracks/effects.md](tracks/effects.md).
- **Decals** (`render/decals.ts`): 16 texels per tile, RGBA8 premultiplied; the permanent layer (blood, pools, scorch,
  holes) and the map the scene reads (+ footprints, rebuilt through `DECAL_KIND.FadeLayer` while they fade). A stamp
  with `z` marks only tiles whose ground is at that height. Wall faces have their own layer (`render/face-decals.ts`):
  a stamp with `face` goes to its face's slot of the face atlas (64 × 48 texels per metre; `face.dry` darkens what is
  there instead); the scene reads it in `applyFaceDecals` where it shades a face (a lookup texel per face, the atlas
  only for marked faces).
- **Post layers:** `flash`, `whiteout` (the local soldier's `blindness`, as it is) + `afterimage` (+ `captureAfterimage` for one frame), `damage` + `damageDir`
  (world angle toward the source, `atan2(dy, dx)` with y down; the camera never rotates), `arcs` (up to 4 damage arcs,
  one per recent direction), `lowHp`, `scope` (+ radius as a fraction of screen height, centre in normalised screen
  coordinates; the camera is pushed 7 / 12 tiles along the aim per scope level; appended in the fix round:
  `scopeFromX/Y` + `scopeLane`, the line of fire kept through the black as a dim lane, `uPost6`; `scopeShows()` in
  `client/post.ts` is the same shape for the ui's tags and numbers), `fade` (driven by `client/fade.ts`: restarts and
  the local respawn fade in from black). Transient layers are zeroed
  each frame; systems raise them with `Math.max`.
- **Screen coordinates** in TypeScript are always normalised 0..1 with **y down** (`Camera.worldToScreen`,
  `screenToWorld`, `scopeX/Y`); shaders flip to GL's y-up themselves.
- **Texture units** (`TEX_UNIT` in `glsl/common.ts`): 0 tiles, 1 wall distance, 2 occlusion, 3 decals, 4 scene,
  5 bloom, 6 shock, 7 bloom source, 8 afterimage, 9 face-decal lookup, 10 face-decal atlas, 11 the model atlas
  (P7b), 12 a portal's window (while laid), 13 the melt map (fix round). 14+ are free for hooks.

### Hook points (documented in each file)

| Hook | Where | Milestone / track |
| --- | --- | --- |
| Occlusion rows (light shadows, eye LOS) | `render/occlusion.ts` `OcclusionMap.update(view, level)`; read via `occRow()` / `lightShadow()` in `lighting.ts` | done (M1), world+light |
| Sun shadow ray march | `sunShadow()` in `glsl/lighting.ts` / `lighting-sun.ts` (height field, penumbra from `uWallDist`, prop casters) | done (M1), world+light |
| Fog of war | `visibility()` / `applyFog()` / `applyFogSurface()` in `glsl/lighting-fog.ts`; `DrawLists.fog` (`systems/fog.ts`) | done (M1); sound pings done (M6: ui's `UiEvents` list, the lead's fronts and reach) |
| Materials | `glsl/materials.ts` (`floorMat(p, tile, ti)`, `solidMat(isTop, pos, n, tile, ti)`) | done (M1), world+light |
| Decal map | `render/decals.ts` `DecalMap.stamp(stamps, level)`; read by `applyDecals()` in `materials.ts` | done (M3), effects |
| Extra GPU programs | `ProgramRegistry.request()` from a hook's constructor (shares the parallel build queue) | any render hook |
| Fog of war for systems | `client/visibility.ts` `Visibility.canSeeSoldier()` (bodies) and `canSee(x, y, z)` (a point at its height): the local player's view by the sim's rule (`sim/perception/player.ts`); hide enemies (bodies, their grenades and effects) where they are false. Behind a server the state also lacks what the player may not know: read rows off `rosterOf(state)`, and take `entityEnd` / `areaEnd` with `leftUnseen(reason)` as a leaving of sight, not an end | done; every track that draws enemies |
| Client behaviour | a `ClientSystem` + one line in the track's `client/systems/registry-<track>.ts` | every client track |
| Entity looks | an `entity-*.ts` + one line in the track's `render/glsl/entities-<track>.ts` | world+light, soldier, effects |
| Entity kinds' renderers | a renderer in `client/renderers/<kind>.ts` + one line in the track's `client/renderers/renderers-<track>.ts` | done (P7c): dummies, weapons on the floor and on racks, projectiles; P5's areas next |
| Shot scenarios | the track's `tools/scenarios/<track>.ts` | every track |
| Debug helpers | `registerDebug("<track>", {...})` from a system's `attach()` → `__scrim.ext.<track>` | every track |
| Sandbox options | `client/settings.ts` fields; `ClientContext.applySettings()` | ui |
| Weather | `ClientContext.weather` (`WeatherState`); `client/systems/weather.ts` fills `FrameView.weather`; `render/weather.ts` `WeatherPass` (programs through `ProgramRegistry.request()`); the scene's `applySnow` / `applyBlowing` / `applyWeatherSurface` / `applyMist` | done (weather round) |

### Soldier (`client/rig/`, soldier track)

- **Body space** (`rig/space.ts`): soldiers are drawn `DRAW_SCALE` = 1.18× across the floor and 1.06× in height
  (the sim's circle stays 0.3 m). The rig works in body space, where the world is shrunk by `DRAW_SCALE` about the
  world's origin (a planted boot stays planted); a `RigPose` is in body space, and the soldier and weapon shaders map
  the camera ray into it (`setupBody()`). The CPU maps to the world only what the world sees: shadow capsules, the
  body's quad, the anchors, the flashlight.
- **Anchors** (`rig/anchors.ts`): `muzzleAnchor`, `ejectAnchor`, `magAnchor` `(soldier, item?, aim?, pose?, out?)`
  → world point + direction of the drawn gun's muzzle (flash, tracers), ejection port (brass), magazine well (a spent
  magazine), from the item's look's model's anchors (`itemAnchors`; hands with nothing a look knows stand in with
  the Carbine's, `FALLBACK_ITEM`). With the live pose they follow recoil, reloads and switches; without one, the ready
  hold.
- **Holds, reloads and cycles by look** (foundation P7a.2): the rig takes an item's hold style (`HOLDS`: rifle,
  pistol, blade, grenade, a machine gun's `lmg`, a minigun's `hip` — which hand carries it, how the elbows bend —
  moved by the look's `holdOffset`), its reload style's keys on its model's anchors (`mag-rifle`, `mag-pistol`,
  `bolt-right`, `shell-tube`, `belt-box`; timed by the item's `ReloadDef`) and its cycle style's (a pump the off hand
  rides, a bolt the firing hand works); a `melee` fire
  style swings. The soldier system hands the rig only items with a look (else empty hands).
- **`uExtra`** (`rig/pack.ts`): 16 vec4 of joints (pelvis, chest, head, knees, ankles, shoulders, elbows, hands,
  weapon grip + yaw, model row / pitch / action travel / magazine state); the model row is the held item's model in
  the atlas (`client/looks/model-items.ts` `itemModelRow`; `SoldierLook.held` draws another: a scenario's A/B). Entity
  parameters per look are in [tracks/soldier.md](tracks/soldier.md).
- **Flashlights**: an item worn on the left shoulder (`sim/content/items-equipment.ts` FLASHLIGHT, its lamp
  `sim/lamp.ts`): a shadowed soft cone (`core/light-cone.ts`, the same in the sim's dark rule) from the lens of the
  lamp the rig wears, at the sim's height, pitched down (`client/rig/lamp-light.ts`); an enemy's is kept when its
  body is hidden (light spills, like explosion light).
- **Team skins** (skins round; palette rows since P6a): four faction skins a team, the kits (`rig/skins.ts`: names,
  part styles, colours) its team look wears (`client/looks/team-looks.ts` `TEAM_LOOKS`: the team's colour, ring
  paint, sleeve shade and kits, by its definition's id). The soldier shader's palette is generated from them
  (`glsl/entity-soldier-skins.ts`; `-heads.ts` the headgear, `-parts.ts` the vests and packs): a row per kit, every
  look's kits in registry order, each with its team colour (`SK_TEAM`) and sleeve shade (`SK_SLEEVE`); a body takes
  its row in `uP[0].z` (`paletteRow`: its look's first row + its skin) and the shader branches on it (uniform per
  draw: one program for every skin of every team — a third team is four more rows), its shadow the ring's paint in
  `uP[2]`. Every skin keeps its team's colour on the head and shoulders. The settings page's Game tab shows the
  kit picked as its figure (`ui/kit-figure.ts`, `ui/settings/figures.ts`).
- **Falls** (fix round): `rig.onDeath(at, angle, lay?)` with `layFall(map, x, y, angle)` (`rig/fall-room.ts`): the
  full fall along the blow where there is room, else turned along a wall, lying flat with a shorter slide or
  crumpled against it (`death.ts` `fallLayout`); the blood pool gathers where it lies (`bleedAlong`). A fallen body
  is judged by the fog of war, and based, where it lies (`fallen.ts` `lyingPoint`, `SoldierLook.lie`).

### Client systems (`src/client/system.ts`)

```ts
interface ClientSystem {
  name: string;
  attach?(ctx: ClientContext): Releasable;                 // subscribe to ctx.sim.events; return what must be let go
  update?(ctx: ClientContext, frame: FrameInfo): void;     // advance own state (dt is slow-mo scaled)
  draw?(ctx: ClientContext, frame: FrameInfo, out: DrawLists): void;
  dispose?(): void;
}
```

**A match ends** (`Game.dispose()`, shell SH.3): the page runs many matches, one after another, on one renderer,
one input and one audio engine, so everything a match takes it gives back — by construction, not from a list
somebody keeps:

- a system's `dispose()` is called, and whatever its `attach` **returned** is released (`Releasable`: a function, a
  `{ dispose() }`, a list of either); both go on the Game's `Scope` (`ctx.scope`, `core/scope.ts`) as the system is
  attached, and the scope undoes them last-in first-out. A system that takes something later (a listener on the
  window, a timer) puts it on the scope itself: `ctx.scope.listen(window, "resize", …)`, `ctx.scope.timeout(…)`,
  `ctx.scope.add(() => …)`. `tests/session-dispose.test.ts` reads the source: a file of `src/client/systems/`,
  `src/client/renderers/` or `src/ui/` that adds more listeners to `window` or `document` than it takes off fails it;
- **sim events need nothing**: the match's sim ends with it (`SimDriver.close()` clears its emitter), so a listener
  on `ctx.sim.events` is never taken off by hand. Listeners must not depend on being called mid-step;
- **DOM**: a match's elements go under `#ui` (`matchLayer()`), which the Game empties; an element put anywhere else
  is removed in the system's `dispose`;
- **debug helpers** registered while a system attaches are taken out with the match;
- **audio**: the engine is the page's (`ctx.audio`); a match's voices and loops play into the per-match mix, which
  `AudioCore.cut()` drops whole as the match ends (the UI's own sounds play on `core.ui`, which stays — and, live,
  on a context of its own: `core.hold(true)` suspends the world's context in a pause, the interface's runs on;
  nothing of a match may be made into it — a match's sounds use its voices and `core.start`, the interface's
  `core.ui` / `core.preview(bus)` and `core.uiStart`);
- **GPU**: the renderer and its programs stay; the level's textures are replaced only when the next match's map
  differs (`Renderer.useLevel`); a system that makes its own GL objects deletes them in `dispose`;
- **module-level state is not a match's**: what a module keeps between frames lives on the Game or its systems.

`dispose()` returns what failed (a system whose `dispose` threw does not stop the rest); a disposed Game draws and
advances nothing. `tests/session-leaks.test.ts` starts and leaves twenty matches on the fake GL, DOM and audio
context and holds the page's listeners, nodes, GL objects, audio nodes and live Games level from the second on: a
system that leaks fails it.

**The session** (`client/session/`): one place decides which screen shows, which world runs and who has the input.
`machine.ts` is the table (`reduce(state, event)` → the next state and effects: open a world, show a screen);
`Session` carries the effects out: the input is taken, the world's sound fades, the curtain comes down, the old
Game is disposed and the next built on the same renderer, drawn under the curtain until a frame of it is whole
(its clock held) and the GPU has really drawn it (`render/frame-fence.ts`: a sync object, read once a frame — a
driver that finishes a program at its first draw does it under the curtain), then the curtain lifts and the match
fades in. A match asks through `ctx.host` (`MatchHost`):
`restart()` (the match again, a new one), `change({ mode?, map? })`, `leave()` (back to the menu; nothing on a page
without one), and reads `host.screen` / `host.menu`. A page opens on its main menu (`ui/shell/gate.ts`); one whose
address names a match (a mode, a map, bots, any game option — or `?menu=0`) boots straight into that match under the
page's own loading screen, no curtain, as it always did, and "Main menu" leads to the menu from there.

`ClientContext` gives read-only access to the sim (`sim`: a `SimView`) and `dispatch(action)` to ask it for a change, the camera (`shake`, `kick`, `scopePush`, `worldToScreen`), settings,
`weather` (the `WeatherState`: the sim's mix and ground, presented, with the picture's drain and lightning),
the two particle pools, the local soldier id, input, `visibility` (fog of war: hide enemy bodies where
`canSeeSoldier` is false and their grenades and effects where `canSee(x, y, z)` is at their height; never hide
explosion light or sound), `stats` (frame time, render scale, draw
counts), and `setPaused` / `setControlsEnabled` / `applySettings` / `restart`. `FrameInfo` carries `dt`, `realDt`,
interpolated `time`, `alpha`, the `Interpolator` and the local aim point. Draw order: world, soldier, effects, audio,
ui (sky first), then list order within a track. Systems listen for `reset` and `leave` to drop per-soldier state.

**Entity renderers** (`client/renderers/`, foundation P7c): the sim's world objects (`state.entities`) are drawn by
kind, one renderer per kind, by the looks track's `entities` system — it walks the world in id order, takes each
entity's pose between ticks from the `Interpolator` (the kinds with `interpolate`), applies the fog of war once and
calls the renderer:

```ts
interface EntityRenderer<E extends Entity = Entity> {
  readonly kind: EntityKindId;                                  // "dummy", "pickup", "projectile" …
  attach?(ctx: ClientContext): void;                            // its own events
  update?(ctx: ClientContext, frame: FrameInfo): void;          // once a frame, seen or not (a rig, a clock)
  visible?(ctx: ClientContext, e: E, pose: Pose): boolean;      // default: renderers/fog.ts seenByEye at pose.z
  draw(ctx: ClientContext, frame: FrameInfo, e: E, pose: Pose, out: DrawLists, cam: CameraView): void;
  drawAfter?(ctx: ClientContext, frame: FrameInfo, out: DrawLists, cam: CameraView): void;   // what they left behind
  forget?(id: number, gone: boolean): void;                     // on `entity` (false) and `entityEnd` (true)
  reset?(): void;                                               // on `reset`
  held?(): number;                                              // what it keeps (stats, bounded-memory tests)
  dispose?(): void;
}
```

A new kind's look is a renderer file and one line in its track's `renderers-<track>.ts` (foundation §5.2 P7c has the
recipe). The default fog of war is the effects' rule: drawn unless the local eye cannot see it at its height and it
is not the local player's own or a friend's (`friendly`); what belongs to no team (-1) always is.

`SandboxSettings` (`client/settings.ts`) already holds every panel and settings-menu field the plan names: time of
day, fog of war, sound pings, god mode, infinite ammo, armour, bots AI / fire, slow motion, screen shake, the debug
views, camera `viewHeight` / `cameraHeight` (pushed into the camera by `applySettings`), volumes (master, sfx,
ambience), damage numbers and the crosshair hit flash. Fog of war is on by default (PLAN §12.3). M6 appended
`graphicsQuality` (`client/quality.ts`; Settings › Video › Preset, remembered with the preferences). The weather round
appended `weather`, `weatherIntensity`, `windStrength`, `windFrom` (the panel's Weather group, remembered too). The
skins round appended `skinRaiders`, `skinTaskForce` (the kit the player wears on each team: Settings › Game › Kit,
remembered; the Game dresses the player in it, `pickedSkin`; since P6a a team look names the field
that remembers its kit, `TeamLook.pick`, and a team without one wears its classic look).

Every one of these fields is a **setting** in the registry (`client/config`, SH.4): a definition — id, type, range or
choices, default, label, help, tab, the player's own or a rule of the match, how it applies — that the settings page
(`ui/settings`) lists tab by tab, the store keeps (`scrim:settings:v2`, by id) and the host applies live
(`SettingsHost.set`). The settings page appended the video's parts under the preset (`renderScale`,
`adaptiveResolution`, `bloomQuality`, `filmGrain`, `lightQuality`, `particleQuality`, `weatherDetail`), `fpsCap`,
`volumeUi`, `walk`, the crosshair's `crosshairStyle` / `crosshairColor` / `crosshairSize`, `reduceFlashes`
(`client/post.ts flashGain`, `PostParams.darkGlare`), `teamColours` and `holdToFire`; the page's own (interface and
HUD scale, reduced motion) are custom properties and flags on the page's root, the bindings are tokens by action
(`core/bindings.ts`), and the window's mode is the desktop app's (`client/desktop-bridge.ts`).

### Input (`core/input.ts` → `client/controls.ts` → `Command`)

The devices read a `BindingTable` (`core/bindings.ts`): `Input.setBindings(table)`, compiled from the player's
bindings — each a setting (`bind.<action>`, `client/config`) rebound on the settings page — over `DEFAULT_BINDINGS`;
what follows names the keys an action has at first (`KEY_BINDINGS` is that table's keyboard half). The keyboard plus
the mouse (left = fire, right = alt, wheel = next / prev) and the gamepad map to
actions; the `CommandSampler` turns them into one `Command` per tick (`BUTTON_ACTIONS`, `SLOT_ACTIONS`): WASD /
arrows move, Shift walk, R reload, E use, **G drop**, F flashlight, C crouch, V the gadget (the d-pad's right; the
arm slot's action, unread until the riot shield), 1–7 the categories (`SLOT_ACTIONS`: 1–4 the
primary, sidearm, knife, grenades — 4 again cycles the grenade kind —; 5–7 heavy, deployables, consumables),
wheel / Q next, previous, last, Space respawn; Tab, M (the radar's zoom), F1 and Esc are the ui track's (scoreboard, radar, panel,
pause); the backquote is the console's on every screen (`RESERVED`: no action takes it), and while the console is up
the devices are held (`Input.hold()`: what was down comes up, and nothing is pressed until it is let go). The sampler also carries a vertical aim when the aim has one (`Aim.z` → `Command.aimZ`), and one-tick
requests with no key yet (foundation P3c): `holdItem(uid)` (`Command.item`), `toggleWorn(slot)` (`Command.equip`),
`takeSeat(index)` (`Command.seat`). Holding fire with a grenade up pulls the pin and releasing throws it at the cursor (`Command.aimDist` is the
throw's distance); alt does nothing with a grenade in hand. At an emplacement (Phase 7) E mans it and E again leaves
it; seated, the same command drives the seat (`sim/seats/control.ts`): the aim turns the gun or the tube, fire fires
it, R reloads it, C ducks behind a standing seat's cover, the number keys pick a mortar's shell (`Command.slot` is
then an index into its ammunition's types) and `Command.seat` moves to another seat.
`tests/integration-controls.test.ts` drives every binding through the sampler into the sim, and the `live` scenario
does it with real key, mouse and wheel events. The ui appended gamepad menu actions (`menuUp`, `menuDown`,
`menuAccept`, `menuBack`, exported with `PAD_BINDINGS`); menu keys never reach a command. Any open menu layer holds
the player's commands (`setControlsEnabled(false)`); the pause menu and leaving the window (live play only) pause the
sim (`setPaused`). A menu never throws a grenade: with the pin out (`pinOut`), the `CommandSampler` keeps Fire held
while the controls are away, and back in play until the player presses Fire again (letting go then throws; switching
weapons puts the pin back, as any switch does).

### Debug API (`window.__scrim`, `client/debug.ts`)

The API is the operator's hand on the match: `game.sim` is the sim that is stepped — the page's server's
(`Game.authority`, reached through the debug channel: `client/debug-channel.ts`; a game that is no operator of a
match in its page has none, and the API shows its own sim), not the replica the game shows — so a scenario reads
the truth and what it writes there lands in
the match (a soldier added, a field set by hand, `sim.step` wrapped, an event emitted for the client's effects: it
travels down the link like any other). The game's picture follows at the API's next call, at `ext`, and at the next
step or frame (`Game.sync`).

`ready`, `debugStep(seconds, fps?, command?)`, `hold(command | null)`, `teleport(x, y, id?)`, `setAim(x, y)` /
`setAim(null)`, `camera({ x, y, viewHeight, height } | null)` (pins fields in `Camera.view()`; null shows the
following camera again), `restart()`, `timeOfDay(hours | "noon" | "golden" | "night")`, `slowMotion(1 | 0.5 | 0.25)`,
`dump()`, `soldier(id?)`, `BUTTON` (bits for commands), the scenario kits' item shortcuts (foundation P3b; no event,
nothing drops; `id` defaults to the local player, `fields` sets `mag` / `reserve` / `count`): `arm(item, fields?, id?)`
(in hand at once, drawn and ready: a fresh one in its category, a belt's kind carried raised as it is),
`stow(item, fields?, id?)` (a fresh one in its category, the hands left alone), `pick(item, id?)` (hold the carried
`item` at once, the timers untouched), `held(id?)` (`{ item, category, instance }`), `carried(category, id?)` (the
instance a category's key raises), `ext.<track>` (per-track helpers: `world` `stats()` /
`props()` / `cpuRows(lights)`, `soldier` `stats()` / `pose(id?)` / `corpses()`, `effects` `stats()` / `arc(x, y, lob?)`,
`audio`, `ui` `stats()` / `feed()` / `layer()` / `key()` / `debug()` / `radarContacts()` / `radarGlare()`, `perf` `gpu(on)` / `timings()` / `reset()` (the stats card reads these), `bench()`, `cpu()`, `stress()`, `settle()`, `sceneVariant()`: [tracks/perf.md](tracks/perf.md), `weather` `set(fields)` / `settle(ground?)` / `strike(distance?, angle?)` / `lightning(auto)` / `state()`), and
`ext.session` `screen()` / `play(query)` / `restart()` / `leave()` / `join(address, name?)` / `hold(on)` (a match by
its address's options in the page, the way back to the menu, a server joined as the menu's Join a server does, the
curtain held down for a look), `ext.server` `status()` / `screen()` (the server the page is on: where the session
stands, who its player is, every body its client holds — a page that opened with a server's address answers it
before any game is there; what the join screen says), `screen` (the session's: `boot`, `menu`, `connecting`,
`failed`, `loading`, `playing`, `paused`, `results`, `halted`),
`game` for anything else — the world that runs **now** (the API follows the session's current match; `ready` is
false while one is being made) — e.g. `game.puppets` (a `Map` of soldier id → partial `Command`: a bot with one follows it,
its other fields idle; scenarios drive bots exactly with it). An error thrown by a frame, a shader program the game
cannot draw without that failed, and a lost GPU context halt the game for good (`Game.halt` / `haltOn`: the loop
stops, every system is disposed, so the sim, the bots and the audio stop) on the error screen (`#fatal`,
`ui/fatal-screen.ts`). Scenarios can fail a run with `fail()` from `tools/scenarios/common.ts`.

**The renderer guard** (`render/program-builds.ts`, `program-probe.ts`, `gl-errors.ts`; defects E1–E4, K4). A
program draws once into a scratch texel as it is built and `getError` is read (once per program, never per frame): a
link that reported success does not mean the program draws (ANGLE's D3D11 backend compiles a pixel shader for good at
its first draw). Programs built before the first frame are probed on every backend; one built in play only on FXC's
backend, where a first draw compiles nothing (elsewhere it is where the driver compiles for good, and would block the
frame). A program that fails to compile, to link or to draw is a state, `failed`. A **required** one stops the game
with an error naming the program and the backend: required is everything whose absence would hide gameplay
information from the player — the composite, the scene, the occlusion rows, both particle batches, the gas, and every
entity look not listed as cosmetic (`ProgramRegistry.request(…, need, effect)`, `COSMETIC_ENTITY_SHADERS`; of a
program and its weather-free copy one is enough). An **optional** one — what is cosmetic: bloom, shock and heat haze,
marks, melted snow, the weather's own programs and variants, frost, the thermal view, a portal's window, roof details,
shadows, the legacy looks — is skipped, and that is said three times: a line in the console, the boot report, and a
notice on screen for about 8 s that names the effects that are off in the player's words (`Renderer.skippedEffects`,
`ui/skipped-notice.ts`). The occlusion rows fail closed: they
read "everything blocked" (`OCC_BLOCKED`) until their pass has drawn them, so no light passes a wall and the fog hides
whenever it cannot. Without `KHR_parallel_shader_compile` (ANGLE's Vulkan backend: the desktop app) a build blocks,
so every program is built — and probed, which makes its pipeline — behind the loading bar and none during play (a
cold driver cache makes that a load of about 50 s once, then about 7 s); with it the rest is pre-warmed in the
background after the first frame. With the main menu first (a page opened without game options) such a backend builds only the required
programs behind the loading bar (`RendererOptions.staged`), the optional ones a few a second while the menu is up
(each probed), and Start waits under the curtain for what is left (`Renderer.requireAll`, the session's; the curtain
prints the count): still none during play. `__scrim.boot` (the boot report)
lists `failures`, `glErrors` (reading it reads the context's pending errors) and `fatal`; `tools/shot.ts`,
`tools/fxc-bench.ts --load` and `desktop/boot-check.ts` exit non-zero on any (`bootProblems`).

**Shader features and the FXC budget** (`tests/shader-budget.test.ts`, `tools/shader-budgets.ts`). Chrome on Windows
compiles every program with FXC, in a time that grows with the square of the program's size; each program has a budget
in estimated seconds, and a budget is never raised to let a feature in. Before writing a shader feature:

1. **See what it will cost.** `bun tools/shader-cost.ts` lists every program against its budget (`room`: the weighted
   tokens left); `bun tools/shader-cost.ts <label>` breaks one down by feature and by function, `--plus=N` says what
   N more weighted tokens would make it (count a function of the size you plan; a token inside a loop counts twice,
   and every call site of a helper is a copy of it), `--without=fn,…` what it would be without some.
2. **What only some matches, maps or looks show is a variant** (`render/shader-features.ts`): wrap its code in
   `#ifndef NO_<ID> … #endif`. A kit's headgear, torso and pack and a floor or wall material have their ids already
   (`HEAD_<NAME>`, `TORSO_<NAME>`, `PACK_<NAME>`, `FLOOR_<NAME>`, `WALL_<NAME>`: a new row of those tables is a new
   feature); anything else gets a line in `OTHER_FEATURES`, and a line in `client/shader-needs.ts` that says which
   content shows it — from what the match *can* produce (its teams' looks, its map's tiles, its definitions and their
   looks), never from what is on screen. Where FXC compiles, a page opened on a match then builds the program without
   it unless that match can show it; the whole program (every other backend, a page that went through the menu or
   played a second kind of match, the budget test) still has it, so it must fit there too.
   `tests/shader-features.test.ts` checks that every switch is a known one and wraps the code of its own name.
3. **What does not fit gets a program of its own**, as the scene and the bodies have: a material family a scene part
   (`glsl/scene-parts.ts`: the trace sends each pixel to its part's program), a body's stretch a pass
   (`glsl/entity-soldier.ts`, the body scratch), what lies over the lit scene the air pass (`glsl/scene.ts`
   `sceneAirFs`: the fog of war, the mist, the smoke's glow, built once for every part), a look its own entity shader.
4. **Spend less on the same picture**: one call site for a heavy function (two cases through one call, a loop the
   compiler keeps rolled with `LOOP_ZERO` for a few copies); a tile's height through `heightAt`, its open floor
   through `openFloorAt`, never the whole `tileAt` for one field; work that does not change per light or per sample
   outside the loop.

A page opened on a match builds its variants behind its loading state; nothing is built for a feature in the middle of
play unless the content failed to declare it (`Renderer.needFeature`: built then, and said in the console).

**Shader comments ship nowhere** (`tools/glsl-strip.ts`). A production build takes the comments and the blank lines
out of every template marked `/* glsl */` as it bundles it; the dev server and the tests keep them, so a shader error
there points at a readable line. Write them freely, then — and mark every GLSL template, keep an interpolation out of a
comment (one with a `${…}` in it is left in: what the interpolation makes may end it), and put a note that is not GLSL
in a TypeScript comment, not in a string (a string ships: the frame block's notes were strings once).
`tests/glsl-strip.test.ts` holds every program of both backends to the same tokens with its comments gone.

**Page URL options** (`client/url-options.ts`; the harness passes `?manual` or `?live`, plus `SHOT_QUERY`):

| Option | Effect |
| --- | --- |
| `?manual` | Never starts the real-time loop: time moves only through `debugStep`. **Bots stand still** (their AI is off) so a scenario gets a still, controllable world; a scenario that wants them fighting passes `?ai=1` or sets `settings.botsAi = true` and calls `applySettings()` |
| `?live` (or none) | The real-time loop; bots think |
| `?ai=0` / `?ai=1` | Bots' AI off / on, whatever the mode |
| `?bots=FvE` | F bot teammates and E enemy bots (≤ 8 a side); default `0v1`: the player and Viper (the first enemy, always right after the player in the roster). One count per team in play: `?bots=2v3v3` with three teams (the other teams' bots join first each round) |
| `?teams=a,b,c` | The teams in play, by index (`TEAMS` ids; the player is on the first): default `raiders,taskforce`; `test-militia` is the N-team proofs' third team (foundation P6a), registered only with `?testdefs` |
| `?testdefs` | The shot harness: the test-only definitions join the registries before the game is built (`registerTestDefs`: the `test-militia` team) |
| `?ffa` | Everyone hostile, each team to itself too: a free-for-all (`?teams=raiders&ffa&bots=3`) |
| `?difficulty=<id>` | The bots' difficulty: `easy`, `normal` (default), `hard`, `expert` (an unknown one is ignored) |
| `?solid=0` | Soldiers pass through each other (`rules.solidSoldiers` off); `?solid=1` keeps them solid (the default) |
| `?mode=tdm` / `?mode=dm` | A game mode (foundation P6b; default the sandbox): Team Deathmatch (the teams score their kills; the player's team and two bots v three: `?bots` overrides) or Deathmatch (everyone on their own, five bots); the panel's Mode group reopens the page in another |
| `?limit=N` / `?minutes=M` | The mode's score that wins and its time limit (0: none; TDM 25 kills / 10 min, DM 15 / 10 by default) |
| `?map=<id>` | A map from the registry: `dust-valley` (default), `dust-yard` or `test-yard` |
| `?gldebug=1` | Debug: `getError` is read after every pass of every frame, and the pass that raised an error is named in the console and the boot report's `glErrors` (off by default: every read waits for the GPU process) |
| `?glprobe=0` | No first draw of each program as it is built: a link that reports success is trusted. The shot harness's default (on its backend, Mesa over D3D12, each first draw takes seconds; `SHOT_QUERY=glprobe=1 SHOT_LOAD_TIMEOUT=600` probes them all) |

A scenario that needs other options than the harness gave calls `reopen(page, "map=test-yard")` (common.ts): the
page reloads with them, the shaders build again and the GPU is warmed up before it returns, the harness's own path
for the first page (`openGame`: the navigation waits for its commit, not for `load`, which comes only after the
~10 s build, and a page whose first frame is still in the driver holds the next one back ~20 s; the commit and the
build each get `LOAD_TIMEOUT`, 3 min). The sim track's `gunplay`, `grenades` and `skirmish` and the
audio track's `audio` do this (they were written for the test yard); the lead's `fight` shows gunplay, grenades and a
3 v 3 on Dust Yard. The harness opens every scenario on its own map (`pageMapFor` in `tools/scenarios/index.ts`): Dust Yard for every
scenario written before Dust Valley became the default (their spots are Dust Yard's), Dust Valley for the `valley*`
ones; a `map=` in `SHOT_QUERY` wins.

## File ownership (parallel tracks)

Tracks work in separate git worktrees. **Own** = edit freely. **Shared** files change only by the rule given; anything
marked *lead* is changed by the integrator (ask, or send a small PR).

Git conflicts when two branches insert at the same spot, even when both only "append". So every registry that more
than one track extends is split into **one file per track** (systems, entity shaders, shot scenarios, debug helpers),
and the files that merge them never change. Keep a track's notes in its own `docs/tracks/<track>.md` rather than
editing shared paragraphs here; the lead folds them in.

| Path | Owner | Rule for others |
| --- | --- | --- |
| `src/sim/**` (except the shared files below), `tests/sim*.test.ts`, `tests/smoke.test.ts`, weapon/grenade/bot tests, `tools/scenarios/sim.ts` | **sim** | read only |
| `src/sim/types.ts`, `command.ts`, `state.ts`, `smoke.ts` (signature) | sim | shared: append fields / ids only |
| `src/sim/events.ts` | sim | **append-only registry** (new events, new optional fields) |
| `src/sim/map-types.ts` | world+light | **append-only registry** (materials, flags, props, markers) |
| `src/sim/map-parser.ts`, `src/maps/**` | world+light | `maps/index.ts` is an append-only registry |
| `src/client/looks/**` | presentation (foundation P7a–d; the models P7b's) | append-only registries: a new item's look, icon and model in its family's file, one line in `index.ts` / `models.ts` |
| `src/client/renderers/**`, `client/systems/entities.ts` | presentation (foundation P7c) | per-track lists: a new kind's renderer is its own file plus one line in the track's `renderers-<track>.ts`; `renderers/index.ts` only concatenates them |
| `src/sim/items/**`, `src/sim/content/items-*.ts`, `categories.ts`, `ammo.ts` | items (foundation P3a–c) | read only; `content/index.ts` is an append-only registry list |
| `src/render/glsl/lighting*.ts`, `materials*.ts`, `scene.ts`, `occlusion.ts`, `palm.ts` | **world+light** | read only |
| `src/render/level-textures.ts`, `occlusion.ts`, `occlusion-layout.ts`, `client/sky.ts`, `client/sight.ts`, `client/visibility.ts` (its `canSee` rule is the sim's), `client/world-props.ts`, `client/systems/sky.ts`, `fog.ts`, `map-lights.ts`, `props.ts`, `ambience.ts`, `world-debug.ts`, `client/systems/registry-world.ts`, `render/glsl/entities-world.ts`, `render/glsl/entity-props*.ts`, `tools/scenarios/world.ts`, `tests/world-*.test.ts` | world+light | read only |
| `src/render/renderer.ts`, `frame.ts`, `frame-uniforms.ts`, `glsl/common.ts`, `gl.ts` | lead | `frame.ts` / `frame-uniforms.ts` append-only (end of layout) |
| `src/render/model-atlas.ts`, `render/glsl/model*.ts`, `entity-model.ts`, `entity-weapon.ts`, `render/glsl/entities-looks.ts`, `client/systems/looks.ts`, `registry-looks.ts`, `tools/scenarios/looks*.ts`, `tests/looks-atlas.test.ts`, `looks-models.test.ts` | **looks** (the model atlas, P7b) | read only; a new model is one `ModelDef` in a family file (`client/looks/model-*.ts`) and one line in `models.ts` |
| `src/render/glsl/entities.ts` | lead | frozen: merges the per-track lists |
| `src/render/glsl/entity-common.ts` | soldier | shared: additive helpers only |
| `src/render/glsl/entity-disc.ts`, `entity-soldier*.ts`, `entity-weapon*.ts` (new), `render/glsl/entities-soldier.ts`, `client/systems/placeholder-soldier.ts` → `soldiers.ts`, `client/systems/registry-soldier.ts`, `client/rig/**` (new), `tools/scenarios/soldier.ts` | **soldier** | read only |
| `src/render/decals.ts`, `render/glsl/particles.ts`, `render/glsl/post.ts`, `client/particles.ts`, `client/post.ts`, `client/systems/effects*.ts` (new), `client/systems/registry-effects.ts`, `render/glsl/entities-effects.ts`, `entity-grenade*.ts` (new), `tools/scenarios/effects.ts` | **effects** | `post.ts` defaults shared: append-only |
| `src/audio/**`, `client/systems/audio*.ts` (new), `client/systems/registry-audio.ts`, `tools/scenarios/audio.ts` | **audio** | read only |
| `src/ui/**`, `src/index.html` (`#ui`), `src/styles.css`, `client/settings.ts`, `client/systems/hud*.ts` (new), `client/systems/registry-ui.ts`, `tools/scenarios/ui.ts`, `src/core/input.ts` bindings | **ui** | `settings.ts` append-only fields |
| `src/client/game.ts`, `loop.ts`, `interpolate.ts`, `controls.ts`, `url-options.ts`, `frame-builder.ts`, `system.ts`, `camera.ts`, `perf.ts`, `debug.ts`, `debug-ext.ts`, `src/main.ts`, `tests/integration-*.test.ts` | lead | request changes; camera API (`shake`, `kick`, `scopePush`) is public |
| `src/client/systems/index.ts` | lead | frozen: concatenates the per-track lists |
| `src/sim/weather.ts`, `client/weather*.ts`, `client/lightning.ts`, `client/systems/weather*.ts`, `render/weather.ts`, `render/glsl/weather-*.ts`, `audio/weather-*.ts`, `ui/weather-format.ts`, `tools/scenarios/weather.ts`, `tests/*weather*.test.ts` | **weather** | read only |
| `src/core/events.ts`, `rng.ts`, `math.ts`, `noise.ts` | lead | frozen (copied from Sonic Sense) |
| `tools/shot.ts`, `tools/scenarios/common.ts`, `core.ts`, `index.ts` | lead | frozen; tracks use their own scenario file |
| `tools/build.ts`, `index.ts`, `package.json`, `tsconfig.json` | lead | ask |
| `docs/ARCHITECTURE.md` | lead | each track updates its own rows / hook entries |

**Append-only registries** (add at the end, never renumber, rename or remove; each has one owner): `sim/events.ts`,
`BUTTON` / `IMPULSE_BUTTONS` in `sim/command.ts`, `sim/map-types.ts` (`FLOOR`, `WALL`, `TILE_FLAG`, `PropKind`,
`Marker`), `maps/index.ts`, the `LAYOUT` table in `render/frame-uniforms.ts`, `DECAL_KIND` in `render/decals.ts`,
particle kinds in `client/particles.ts`, `client/settings.ts`. **Per-track lists** (each track edits only its own):
`client/systems/registry-<track>.ts`, `render/glsl/entities-<track>.ts`, `client/renderers/renderers-<track>.ts`,
`tools/scenarios/<track>.ts`, `__scrim.ext.<track>`.

## Conventions

Bun for everything; strict TypeScript (`noUncheckedIndexedAccess`); modules of 200–400 lines (800 max); no
`console.log` in game code (tools may log); `bun test`, `bunx tsc --noEmit` and `bun run build` green at the end of
every milestone, with shot-harness screenshots (`bun tools/shot.ts <scenario> <outDir>`; one browser at a time).

## Integration status (lead)

After M1 (world+light) and the M2–M5 sim merged, the lead wired them together. What changed against the track notes
([world-light.md](tracks/world-light.md), [sim.md](tracks/sim.md)), which stay as each track's record:

- **G drops** (`BUTTON.Drop`): bound in `core/input.ts` (and d-pad down on a gamepad) and `client/controls.ts`.
- **One line of sight.** `Visibility.canSee()` asks the sim's `lineOfSight` (it no longer walks `client/sight.ts`),
  from the interpolated eye the fog system gives the GPU. The eye row's smoke rule is now the sim's: 0.75 m into a
  dense cloud (was 0.4 m) and a grazing chord hides nothing (it used to cut at any cloud the ray met).
- **Prop heights** moved to `PROP_INFO.top` (world-owned registry, appended): `PROP_TOP` in `grenade-posts.ts` (now `sim/projectiles/posts.ts`) is
  derived from it, the yard-prop shader and the barrel / well casters read it. The rack's top dropped from the sim's
  guess of 1.6 m to the 0.84 m trestle the shader draws; barrel 1.0 → 0.92 m, well 0.9 → 0.85 m; signs got one.
- **Enemies out of sight are not drawn** (placeholder soldiers; the soldier track keeps the check).
- **Bots in `?manual`** stand still unless `?ai=1`; the sim and audio scenarios reopen on the test yard (one line at
  the top of each); the core scenarios moved
  to Dust Yard (`live` drives every binding with real events; `fight` is a 3 v 3 with grenades that also compares
  the GPU fog row with the sim's line of sight, smoke included).
- **Dust Yard soak**: bots never stick there (5 min 3 v 3, 3 min of eight patrolling, every area visited); random
  grenade throws all rest, never inside a wall or a prop.

**M6 (lead integration; notes in [tracks/m6.md](tracks/m6.md)).** Every track has merged (world+light, sim,
soldier, effects, audio, ui, perf). What the lead changed on top:

- **One smoke rule everywhere**: `MAX_SMOKES` = the sim's 16 (was 8), held equal by a test.
- **Impact sounds wait for the tracer** (`client/tracer.ts`, shared by the effects and the audio director). Since the
  fix round the hit's meaning waits too: the flinch and fall, the hit marker (and its tick), the damage number, the
  kill-feed row and the fall's thud (PLAN pillar 1's "instant" hit marker now lands with the round it confirms).
- **Night**: bots carry their flashlights at night (`rules.botFlashlights`); a muzzle flash reaches 1.8× further in
  the dark (`NIGHT_REACH`), so one shot lights a room; props throw shadows from every light (casters in the light
  rows); soldiers keep a rim and their team colour's glow under roofs by day.
- **Sound pings**: the ui's `UiEvents` list is the only one; the world draws each ping as faint Sonic Sense fronts
  (glow kind `Front`), heard as far as the audio plays the cue through a wall (`hearingRange`, `PING_HEARD`); the
  player's own grenades never ping.
- **Sniper scope** pushes the view 7 / 12 tiles along the aim.
- **Bots** close in on long sightlines (`BOT.fireRange`, the sidearm while the primary is out of reach).
- **Scenarios**: the §8 signature moments (`signature.ts`, stills + real-time clips), `m6-pings`,
  `m6-prop-shadows`; every core scenario warms the GPU up first; `Game.puppets` drives bots exactly.
- PLAN coverage, item by item: [plan-status.md](plan-status.md).

**Heights round, client half** (notes in [tracks/heights.md](tracks/heights.md)): what the player sees follows
the line rule. Soldiers are seen eye to eye (`canSeeSoldier` = `soldiersSee`, the bots' test), everything else at its
own height (`canSee(x, y, z)`); occlusion row 0 is a light's row from eye height, so behind a low wall only the floor
in its dead zone is fogged; the radar lights the same area; light rows count the light's own tile (a flashlight over a
crate no longer pops its shadow) and join a low run inside the first one's shadow; a gun's light pushed into a wall
is pulled back to its face (`keepLightOut`: flashlights, muzzle flashes); a soldier's sun shadow takes only the sun's
share of the light. Scenarios `heights-wall` and `heights-crate` reproduce the user's reports.

Open: the ui's debug
view of the occlusion rows walks the tiles only (props are not drawn in its light rows); casters are culled by the
sun's shadow reach into the view, so a prop just off screen may not shade a light's pool that is on screen.
