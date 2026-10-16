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

## Generating and preparing

One clip per id, two takes each (ElevenLabs Sound Effects; the prompt and length as given), named `<id>.t1.mp3` and
`<id>.t2.mp3` beside a `manifest.tsv` (clip, take, file, duration), kept out of the repo. Then

    bun tools/reload-sfx/prepare.ts <raw dir>

- measures each take (`analyse.ts`): where its sound starts, its transient (the first block at 30 % of its peak), how
  fast that rises, how many separate events it holds, how long it rings, its noise floor — and chooses the better of
  the two against its clip's room before the next event (`rooms.ts`). The choice and its reason go into `picks.tsv`;
  write `human` in a row's third column to keep it as written (another take, or a reason of your own). It prints the
  clips whose takes both look wrong (regenerate those);
- cuts each clip to start on its transient (`shape.ts`: at most 10 ms of what comes before kept, faded in), ends one
  sound where a second would start or soon after its room, trims the tail and fades it, and brings all to one level
  (-20 dBFS RMS over the sound, peaks under -1 dBFS);
- lays them end to end in one mono mp3 (`pack.ts`: `assets/sounds/reloads.mp3`, LAME V4, a gap between) and writes
  where each lies and the sheet's events to `src/audio/reload-sounds.json`, which the game reads
  (`src/audio/reload-sounds.ts`). A change to the sheet is prepared again (a test holds the two together).

The game decodes the sprite once, the first time its world's sound runs, and finds its own decoder's shift by the
sprite's first sound; until then, or if it cannot, a reload sounds as the synthesised foley did. The clips are the
owner's (generated on the owner's ElevenLabs account; THIRD-PARTY-NOTICES.md says where they come from).
