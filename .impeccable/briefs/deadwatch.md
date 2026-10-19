# Deadwatch direction contract

Task: a polished solo endless zombie survival custom game inside Scrim, with escalating waves, varied loot and equipment, wave countdowns, animations and audio, a custom shop and a separate salvage currency. The user explicitly prioritizes visuals and screenshot verification in this repository.

Extend Scrim's existing game interface. Keep its Tektur/Jost typography, ink/bone/gold palette, hairlines, established item glyphs, WebGL materials and tactical radio announcements. No new visual identity or replacement of the rest of the game. This is an operating game UI, built directly in code.

The industrial quarantine setting is the stated default from an optional unanswered preference question. The user has since explicitly asked us to continue. It is an implementation choice, not an approved durable brand constraint.

Hierarchy: live arena first, compact centered wave status, salvage at upper right, brief declarations; a quartermaster panel opened with B during preparation. Compare supplies by name and cost; inspect selected equipment, show unlock/affordability reasons, confirm purchases through the server. Countdown continues while shopping. A restrained run-over summary offers retry.

Required viewports: 1280x720 Windows desktop; 800x450 minimum desktop window. Browser/mobile is not a shipping target for this desktop game. Reduced motion inherits the game's setting. Preserve other games, including Doghouse.

Evidence: first round showed excessive depot light and a shop header overlapping the HUD. Lights and header placement were corrected. Latest arena screenshot reflects those fixes and actual infected AI. The 800px shop screenshot proves a real medkit purchase (balance 300 → 190), but reveals the Start next wave button overlapping the footer and the wallet partially hidden behind the panel. These are material known remaining corrections. Five screenshots have been captured and each inspected once; at most ONE more capture remains under AGENTS.md.
