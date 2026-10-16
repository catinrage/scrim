# Reload sounds (ElevenLabs clips)

Every item with a reload sounds as a sequence of short recorded clips, one per physical event of the reload (the
magazine released, the fresh one seated, the charging handle back, home…), each played at the moment the animation
does that event. The timing matches by construction: a clip starts on its transient and is scheduled at the event's
keyframe, whatever the clip's length.

- `clips.ts` — the clips to generate: id, ElevenLabs prompt, length (0.5–1.5 s).
- `timelines.ts` — when each event happens, read off the rig's keyframes (`src/client/rig/reloads.ts`,
  `reload-*.ts`) and the emplacements' renderer (`src/client/renderers/emplacement.ts`).
- `sheet.ts` — the items in groups (sound-alike guns share clips), each event turned into an offset from a sim stage
  event; `bun tools/reload-sfx/sheet.ts` writes `sheet.json`, and fails if an item with a reload has no group, a
  group names a clip that does not exist, or a clip is never played.
- `sheet.json` — `{ clips: [{ id, prompt, seconds }], items: [{ item, kind, time, group, events: [{ stage, offset,
  clip, gain? }] }] }`.

## Timing

The client hears the sim's `reload` event per stage (`start`, `magOut`, `magIn`, `bolt`; a tube's `shell` per shell
pushed home). An event's `offset` is seconds after its stage's event. A magazine-style reload's keys are fractions of
the whole reload time (`client/rig/actions.ts` `reloadLayer`), so an offset is `(u − stage start) × time` within the
stage that holds `u` — items with their own stage shares get their own offsets. A shell reload's keys are seconds into
its stage (`shell` at 0: the shell pushed home is the event itself). An item's `time` is its magazine reload time, or
for a tube start + one shell + the closing pump.

The M2 and M252 are reloaded on their mounts: no hands animate them, so their events sit on the stage events and on
the renderer's handle swing (the M2's charging handle worked twice through the `bolt` stage).

## Generating

One clip per id (ElevenLabs Sound Effects, the prompt and length as given; prompt influence high). Name the files
`<id>.mp3`. `prepare.ts` (phase 2) trims each to its transient, fades its tail, normalises them together and encodes
them for the game. The clips are generated on the owner's ElevenLabs account and are the owner's to ship.
