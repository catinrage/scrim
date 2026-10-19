# Scrim

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Players of Scrim's top-down tactical games. The Windows Electron client is the primary client; browser play is best effort (AGENTS.md).

## Product Purpose

A tactical game and a platform for additional custom games, with authoritative servers, custom maps and sandboxed TypeScript scripts.

## Operating Context

Solo games still run through a match server. The owner also runs the Doghouse custom server. This extension adds a separate solo zombie survival game with endless waves, loot, a shop and its own currency, as requested by the owner.

## Capabilities and Constraints

Bun and TypeScript, hand-written WebGL2 and WebAudio; no game engine or frontend framework. Simulation decisions must remain deterministic and replayable. Windows desktop builds and servers must have matching protocol and content. See AGENTS.md and docs/plan/README.md.

## Brand Commitments

Keep Scrim's existing visual system and procedural rendering. The owner has explicitly emphasized graphics, screenshot verification, distinct equipment visuals and ElevenLabs audio. The survival arena's industrial quarantine setting is an implementation assumption, open to change.

## Evidence on Hand

Existing UI tokens and typography: src/ui/kit/tokens.css. Existing renderer, content and maps: src/render/, src/client/looks/, src/maps/. Existing announcer voice and mastering provenance: assets/sounds/announcer/.

## Product Principles

- Make custom games playable through the existing client.
- Keep progression and purchases authoritative on the server.
- Build new content through registries and reusable scripting interfaces.
- Preserve visual quality and inspect visible changes in the running game.
