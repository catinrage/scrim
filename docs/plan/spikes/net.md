# Network spike

> Part of the [Scrim plan](../README.md). Status: **in progress** on the branch `spike/net` (never merged
> automatically). This file holds the brief now and the findings when the spike reports.

## Why

Multiplayer is the riskiest part of the plan and reshapes everything before it. Milestones M7–M9 were designed on
paper; this spike runs a real server and two clients on today's code, to learn what the split needs before we commit.

## What it builds (throwaway quality)

- A headless Bun server that steps today's `Sim` at 64 Hz and serves WebSocket clients.
- A client mode (`?net=ws://host:port`) where the game's `Sim` is a replica fed by the server, and every existing client
  system keeps working.
- A scripted two-client check, and a latency/loss conditioner.

## Questions it must answer, with measurements

1. **State:** how big is a full snapshot, how long do saving and loading take, and what would a delta be?
2. **Replica:** which client systems and UI assume the sim is stepped locally, or read state a server would not send?
3. **Prediction:** how separable is the local soldier's step from the rest of the world? What does reconciliation cost?
4. **Hidden information:** what would it take to send each client only what its player can perceive?
5. **Determinism:** how fast does a client-side sim (V8) drift from the server (Bun), with and without `smath`?
6. **Feel:** at 100 ms and 2% loss, what is playable with no prediction, and what needs it?
7. **Recommendation:** the shape and size of M7–M9, and what M3 must deliver first.

## Findings

_Not yet._
