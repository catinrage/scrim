<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**Ein modernes 2.5D-Top-Down-Taktikspiel und eine serverseitig skriptbare Custom-Game-Plattform — von Grund auf in TypeScript + Bun mit handgeschriebenem WebGL2 und WebAudio entwickelt, ganz ohne Drittanbieter-Game-Engine.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Download on itch.io](https://img.shields.io/badge/itch.io-Download-fa5c5c?logo=itchdotio&logoColor=white)](https://catinrage.itch.io/scrim)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · **Deutsch** · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Scrim Hauptmenü](../../docs/media/main-menu.png)

<p align="center">
  <strong>⬇ <a href="https://catinrage.itch.io/scrim">Auf itch.io herunterladen</a></strong>
  &nbsp;·&nbsp;
  <strong>📦 <a href="https://github.com/catinrage/scrim/releases">GitHub Releases</a></strong>
  &nbsp;·&nbsp;
  <strong>▶ <a href="https://www.youtube.com/watch?v=_R-aph8DnRc">Gameplay-Teaser ansehen</a></strong>
</p>

---

## Was Scrim ist

Scrim verbindet die gestochen scharfe taktische Klarheit klassischer Top-Down-Shooter mit einer eigenen 2.5D-Render- und Raumklang-Engine, bitgenauer deterministischer Simulation und einer vollständigen Custom-Game-Plattform im Geiste von CS2D und SourceMod. Spiele solo das interaktive In-Game-**Tutorial** sowie integrierte Taktikmodi — von kompetitivem Bombenentschärfen über Nacht-Stealth bis hin zu Battle Royale mit 64 Kämpfern —, hoste Matches direkt für Freunde ohne VPS oder Konten oder entwickle und veröffentliche komplett neue Custom Games mit **Scrim Tools**.

Jedes Match — ob Solo, im LAN, direkt aus der Desktop-App gehostet oder auf einem Dedicated Server — läuft über exakt dieselbe server-autoritative Architektur.

---

## Handgeschriebene Custom-Engine

Kein Unity, Unreal, Godot oder Three.js. Jedes Subsystem wurde von Grund auf in TypeScript geschrieben:

| Subsystem | Highlights |
| --- | --- |
| **WebGL2-2.5D-Renderer** | Perspektivische Draufsicht-Kamera mit Ray-Casting von Wänden über ein Kachel-Höhenfeld, einheitliche 2.5D-Regeln für Sichtlinie und Duck-Deckung (stehend über 0,95 m Deckung feuern; geduckt vollständig darunter verbergen), Echtzeit-Sonnenlicht und dynamische Schattenlichter, dynamisches Wetter (Wind, Nebel, Regen, Sturm, Schnee, Schneesturm) sowie Tag/Nacht-Mondlichtzyklen, prozedurale SDF-Charaktere und -Materialien, sechsstufiger Bloom, ACES-Tonemapping, Schockwellen-Verzerrung, Filmkorn und automatische Wiederherstellung bei WebGL-Kontextverlust. |
| **WebAudio-Raumklang-Engine** | Zur Laufzeit synthetisierte Waffen-, Treffer- und Umgebungsgeräusche mit gepooltem HRTF-3D-Panning (richtungsgenaue Schritte und akustische Hinweise), akustischer Wandverdeckung und Wand-Echo-Taps, Laufzeitverzögerung und Luftdämpfung, dynamischen Wetter-/Ambience-Spuren sowie einem selbstheilenden Audio-Wächter (`src/audio/guard.ts`), der nicht-finite Werte oder eskalierende Filter erkennt und die Master-Kette automatisch neu aufbaut. |
| **Bitgenaue 64-Hz-Simulation** | Reine, seed-gesteuerte Simulation ohne `Math.random`, `Date` oder `performance.now`, gestützt auf `smath` (`src/core/smath.ts`, eine IEEE-754-`fdlibm`-Portierung), sodass Kampf und Physik zwischen Bun/JavaScriptCore und V8 Bit für Bit übereinstimmen. Skaliert bis auf Welten von 768 × 768 m mit 32 × 32-HPA*-Wegfindung und ermöglicht kompakte, gzip-komprimierte `.scrim-replay`-Aufzeichnungen mit Zeitleisten-Sprung sowie eine bytegenaue Golden-Master-Test-Suite. |
| **Multiplayer ohne VPS** | Binäres Wire-Protokoll über eine zuverlässige WebSocket-Spur kombiniert mit einer unzuverlässigen Desktop-UDP-Datagramm-Spur (mit nahtlosem WebSocket-Fallback), Client-seitiger Prediction und Reconciliation, Lag-Kompensation, automatischer **UPnP-Portweiterleitung** auf dem Desktop, konfigurationsfreier **UDP-LAN-Erkennung**, **Reconnect & Seat Hold** (`mp.seat_hold_s`), **Karten-/Modus-Abstimmung am Matchende** (`sv.map_vote`), CS-ähnlicher Konsole, `server.cfg` und `rcon`. |

---

## Custom-Game-Plattform & Creator Studio

Scrims **SDK v1.15.0** verwandelt jeden Server in eine programmierbare Spieleplattform. Paketiere Karten, Regeln, Gegenstände, Shader, VFX, 3D-Modelle, UI und serverseitige TypeScript-Logik in eigenständige Ordner (`addons/<id>/scrim.json`), die Server automatisch als SHA-256-verifizierte `.scrimpack`-Downloads für beitretende Spieler bündeln.

- **Serverseitige TypeScript-Laufzeit**: Läuft pro Skript in einer isolierten **QuickJS-NG-WebAssembly**-Sandbox im 64-Hz-Tick mit 64 `before*`/`after*`-Gameplay-Hooks, Bot-KI-API (`bot.*`), skriptspezifischer SQLite-Persistenz, optionalem asynchronem HTTP und exakter Replay-Einbettung.
- **Scrim Surface & SyncTables**: Entwickle vollständige benutzerdefinierte HTML/CSS/TypeScript-HUDs (`ui/`) in einem transparenten, isolierten Iframe mit Zeiger-Durchreichung, `Shift+F8`-Umschaltung, bidirektionalen typisierten Events (`ui.send` / `ui.on`), 3D-Projektion (`worldToScreen`) und interessengefilterten **SyncTables** (`tables.set` / `setFor` / `setTeam`).
- **4-stufige 3D-Modding-Pipeline**:
  1. **Atmosphäre, Kamera & Color Grading (`graphics.*`)**: Match- und spielerspezifisches Post-Processing, Nebel-/Sonnen-/Umgebungslicht-Überschreibungen sowie Kamera-Zoom/-Roll/-Shake/-Flash.
  2. **Eigene GLSL-Post-Shader (`shaders/*.frag`)**: Vollbild-Fragment-Shader mit statischer Sicherheitsprüfung und `video.custom_shaders`-Schalter.
  3. **Eigene VFX, 3D-Lichter, Strahlen & Decals (`data/vfx.json`, `vfx.*`)**: Mehrschichtige Partikel-/Schockwellen-Rezepte sowie persistente 3D-Punkt-/Spotlichter, Strahlen und Decals.
  4. **Eigene 3D-SDF-Modelle & Gegenstände (`data/models.json`, `data/items.json`, `models.*`)**: Prozedurale 3D-SDF-Waffen, Requisiten, Akteure und Gebäude, die dynamisch in den WebGL2-Modellatlas gepackt werden.
- **Scrim Tools & Scrim Hammer (`--tools`)**: Eigenständiges Creator Studio, das jeder Desktop-Version beiliegt — mit dem Live-WebGL2-Karteneditor **Scrim Hammer** (Symmetrie/Spiegeln, Mehrfachauswahl-Kopieren/-Einfügen, Beleuchtung, Fahrzeuge), Editoren für **3D Models** & **Custom Items**, Ein-Klick-`.scrimpack`-Builder und direktem **Test Play** Seite an Seite.

```ts
import { command, hook, on, say } from "scrim";

hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

- **Referenz-Showcase:** [examples/packages/prism-showcase](../../examples/packages/prism-showcase/README.md) — demonstriert Scrim Surface, SyncTables, alle 4 Stufen der 3D-Modding-Pipeline, 3 eigene GLSL-Shader, 3 eigene 3D-SDF-Waffen und Bot-Truppbefehle.
- **SDK-Definitionen:** [types/scrim.d.ts](../../types/scrim.d.ts) · [types/scrim-ui.d.ts](../../types/scrim-ui.d.ts)
- **Handbücher:** [64 Hooks](../../docs/scripting-hooks.md) · [Aktionen-, Widget- & Content-API](../../docs/scripting-power-api.md) · [SQLite-Persistenz](../../docs/scripting-sqlite.md) · [Asynchrones HTTP](../../docs/scripting-http.md) · [Ziele](../../docs/scripting-objectives.md) · [Beispiele](../../examples/)

---

## Sicherheit & Fair Play by Design

Sicherheit und kompetitive Integrität sind fest in der Engine-Architektur verankert statt nachträglich aufgesetzt:

- **Anti-Wallhack & faires 16:9-Bildfeld durch Konstruktion**: Jedes Match läuft auf einem autoritativen `MatchServer` mit strikter Fog-of-War-Interessenfilterung pro Client (`src/sim/field-groups.ts`, `src/sim/interest/`). Verdeckte Gegner, rein serverseitige Zustände und Bot-Gehirne werden vor der Serialisierung entfernt und verlassen den Server nie; Client-Code liest ausschließlich ein streng typisiertes, schreibgeschütztes Replikat. Über alle Monitor-Seitenverhältnisse hinweg (`4:3`, `16:10`, `16:9`, `21:9`, `32:9`) erzwingt **Settings › Video › Display › Viewport** exakt dieselben 16:9-Kampfsichtlinien und Match-Zoom-Grenzen — entweder durch weiches Ausblenden von abgedunkeltem statischem Terrain an den Zusatzrändern (**Fog-masked fill**, Standard) oder mit matten Balken (**Fit 16:9**), während sämtliche dynamischen Entitäten, Decals, Lichter, Schockwellen, Grasspuren und Wärmesignaturen strikt innerhalb von 16:9 bleiben.
- **Reine Daten-Clients & Sandbox-Modding**: Beim Beitritt zu einem gemoddeten Server werden niemals nicht vertrauenswürdige native oder serverseitige Skripte heruntergeladen oder ausgeführt. Serverskripte laufen in interrupt-gezählten, speicherbegrenzten QuickJS-NG-WebAssembly-Sandboxes. Benutzerdefinierte **Scrim Surface**-UIs laufen in einem strengen CSP-`<iframe>` (`sandbox="allow-scripts"`, `connect-src 'none'`) ohne Netzwerk- oder Host-Zugriff, und eigene GLSL-Post-Shader durchlaufen eine statische Sicherheitsprüfung (keine `while`-Schleifen, begrenzte Iterationen und Texturzugriffe) sowie einen Laufzeit-GPU-Watchdog.
- **Client-Integrität, verifizierte Auto-Updates & `sv.pure`**: Paketierte Electron-Desktop-Builds aktivieren native **FuseV1-Härtung** (`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, deaktiviertes `RunAsNode`, `NODE_OPTIONS` und `--inspect`), prüfen beim Start SHA-256-Prüfsummen in `resources/integrity.json` und unterstützen Ein-Klick-**Auto-Updates über GitHub Releases** (strikte HTTPS-Host-Allowlist, Prüfung von `SHA256SUMS.txt`, gestufte Integritätskontrolle und Rollback-sicherer Austausch; eigenständige Server bieten dasselbe über `scrim-server --check-update` / `--update`). Serverbetreiber können unveränderte Clients beim Beitritt über `sv.pure` / `sv.pure_hash` (`--pure`, `--pure-hash`) erzwingen.
- **Gehärtetes Networking & Null Telemetrie**: Die UDP-Datagramm-Spur nutzt 48-Bit-Sitzungstokens und Peer-Pfadvalidierungs-Challenges; binäre Wire-Unpacker und der Lag-Kompensations-`rewindCap` sind strikt begrenzt; `RconGuard` drosselt Authentifizierungsversuche; und Scrim sammelt **null Telemetrie** — optionale Diagnosen werden ausschließlich lokal über **Settings › Game › Export bug report** mit automatischer Schwärzung von Zugangsdaten und Tokens exportiert.

---

## Schnellstart

### Herunterladen & Spielen (Desktop-App — Primärclient)

Lade vorgefertigte Pakete für **Windows x64** und **Linux x64** (inklusive **Scrim**, **Scrim Tools** und dem eigenständigen **scrim-server**) von [itch.io](https://catinrage.itch.io/scrim) oder [GitHub Releases](https://github.com/catinrage/scrim/releases) herunter.

Die Electron-Desktop-App läuft unter Windows auf **ANGLE Vulkan** (Shader-Kompilierung in Sekunden mit automatischem Fallback auf D3D11 bei Treiberfehlern), unter Linux auf **ANGLE OpenGL** und unter macOS auf **ANGLE Metal**.

- **Für Freunde hosten:** Öffne **Main Menu › Host a game**, wähle einen beliebigen Modus oder ein Custom-Paket und klicke auf **Host**. Beim Desktop-Hosting wird automatisch **UPnP-Portweiterleitung** versucht und teilbare LAN-/öffentliche Adressen erscheinen im Pausenmenü (`Esc`). Freunde treten über **Join a server** oder die Live-Liste **Local network** bei.
- **Scrim Tools starten:** Führe `Scrim-Tools.cmd` (Windows) bzw. `./Scrim-Tools` (Linux) aus oder übergib `--tools`.

### Aus dem Quellcode bauen & entwickeln

Erfordert exakt **[Bun](https://bun.sh/) `1.4.2`** (festgeschrieben in `.bun-version` und geprüft durch `tests/toolchain.test.ts`).

```bash
bun install
bun run dev                  # Lokaler Browser-Dev-Server (http://localhost:3000)
bun run desktop:build        # Spiel + Server + Windows-x64-Paket bauen (release/Scrim-win32-x64/)
bun run desktop:install      # Nach %USERPROFILE%\Scrim\ mit Verknüpfungen für Scrim & Scrim Tools installieren
bun run desktop:build:linux  # Linux-x64-Paket bauen (release/Scrim-linux-x64/Scrim)
```

### Headless Dedicated Server

```bash
bun run server --port=4477 --mode=tdm --map=harbor --bots=5v5
bun run server --addon=examples/packages/prism-showcase --port=4477
bun run server:build         # Eigenständige Binary kompilieren: release/server/scrim-server(.exe)
```

Leite für Internetspiele **TCP** (WebSocket) und **UDP** (Desktop-Datagramme) auf demselben Port weiter. Eigenständige Binaries unterstützen `scrim-server --version`, `--check-update` und SHA-256-verifiziertes `--update`. Siehe [server/README.md](../../server/README.md) für `server.cfg`, `rcon`, `sv.pure` und Konsolenbefehle.

---

## Architektur & Repository-Übersicht

```text
scrim/
├── index.ts                  # Bun-Entwicklungs- und Produktions-HTTP-Einstiegspunkt
├── src/
│   ├── sim/                  # Reine, deterministische 64-Hz-Simulation (Physik, 2.5D-LOS, Modi, Bots, Interesse)
│   ├── core/                 # smath (fdlibm), geseedete RNG-Streams, Events, Integritätsmanifest, Build-Gates
│   ├── render/               # Handgeschriebener WebGL2-Renderer, GLSL-Shader, Licht, Bloom/ACES, eigene VFX/Modelle
│   ├── audio/                # Prozedurale WebAudio-Engine, HRTF-Spatializer, Wandechos, selbstheilender Guard
│   ├── client/               # Schreibgeschützter Replikat-Treiber, IK-Rig, Looks, Prediction & Glättung, Desktop-Brücke
│   ├── net/                  # Binärer Wire-Codec, Delta-Kompression, WebSocket- & UDP-Datagramm-Spuren
│   ├── server/               # Autoritativer MatchServer, Interessenprojektion, Sitzvergabe, Chat, Admin-Konsole
│   ├── script/               # QuickJS-NG-WASM-Sandbox, Host-Brücke, Guest-SDK, SQLite- & HTTP-Brücken
│   ├── packages/             # .scrimpack-Bundler, SHA-256-Prüfung, Surface-UI- & Custom-Asset-Validierung
│   ├── maps/                 # Datengetriebene Karten-Registry & prozedurale Map-Builder
│   ├── replay/               # .scrim-replay-Gzip-Encoder, Header-Prüfung & Timeline-Sprung
│   ├── editor/ & tools-app/  # Live-WebGL2-Karteneditor Scrim Hammer & Scrim-Tools-Studio-UI
│   └── ui/                   # Hauptmenü-Shell, Einstellungen, Konsole, HUD, Radar, Punktestand, Surface-Iframe-Host
├── server/                   # Headless-Dedicated-Server-CLI, Konfigurationslader, RCON & UDP-Host
├── desktop/                  # Electron-Hauptprozess, FuseV1, Integritätsprüfung, Auto-Updater, UPnP, Bug-Report-Export, Packager
├── examples/                 # Referenz-Addon-Pakete (prism-showcase, arena-duel), Custom Games & Skripte
├── types/                    # Öffentliche TypeScript-SDK-Deklarationen (scrim.d.ts, scrim-ui.d.ts)
├── tools/                    # Produktions-Bundler, Release-CLI, Replay-CLI, Playwright-GPU-Screenshot-Harness
├── tests/                    # Automatisierte Test-Suite + bytegenaue Golden-Master-Referenzaufnahmen
└── docs/                     # Architekturverträge, Plattformplan, Release-Checkliste, Scripting-Handbücher
```

- **Verträge & Spezifikationen:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) · **Plattformplan:** [docs/plan/README.md](../../docs/plan/README.md) · **Codebase-Übersicht:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## Tests & Verifikation

| Befehl | Zweck |
| --- | --- |
| `bun run check` | Vollständiges Green-Gate: Typprüfung + gesamte Test-Suite + Produktions-Bundle (`dist/`). |
| `bun run typecheck` | TypeScript-7-Prüfungen für das Spiel, `desktop/` und mitgelieferte Custom-Game-Beispiele. |
| `bun run test` | Komplette Test-Suite auf 8 parallelen Workern ausführen (~5 s). |
| `bun run test:wire` | Integrationstests für serialisiertes Wire-Protokoll und Netzwerk ausführen. |
| `bun run desktop:build:check && bun run desktop:check` | Desktop-App bauen und Boot-Test ausführen (prüft GPU-Compositing, Shader und native FPS). |
| `bun run desktop:sound` | Eine stummgeschaltete, geskriptete Minute in der Desktop-App zur Messung der Audiobusse und Prüfung des Audio-Guards. |
| `bun run desktop:net` / `bun run desktop:host` | End-to-End-Verifikation von Multi-App-Netzwerkspielen und In-App-Host/Join. |
| `bun tools/replay.ts record/check <file>` | Deterministisches Match-Replay aufzeichnen oder bytegenau verifizieren. |
| `bun tools/shot.ts <scenario> <outDir>` | GPU-gerenderte Verifikations-Screenshots über Playwright aufnehmen. |

---

## Mitwirken, Releases, Sicherheit & Lizenz

- **Mitwirken:** Siehe [CONTRIBUTING.md](../../CONTRIBUTING.md) für Arbeitsabläufe, Engineering-Invarianten und die Contributor-Lizenzvereinbarung.
- **Releases & Versionierung:** Siehe [docs/VERSIONING.md](../../docs/VERSIONING.md) für das 4-teilige Versionierungsregelwerk (`MAJOR.MINOR.PATCH.HOTFIX`) und [docs/RELEASE-CHECKLIST.md](../../docs/RELEASE-CHECKLIST.md) für die Verifikations- und Veröffentlichungs-Checkliste vor dem Tagging.
- **Änderungsprotokoll:** Die Release-Historie wird in [CHANGELOG.md](../../CHANGELOG.md) gepflegt.
- **Sicherheit:** Melde Schwachstellen vertraulich gemäß [SECURITY.md](../../SECURITY.md).
- **Verhaltenskodex & Hinweise:** [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md) · [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)

### Lizenz

**Source-Available — Alle Rechte vorbehalten (Source-Available — All Rights Reserved).** Du darfst Scrim für den persönlichen, nicht-kommerziellen Gebrauch lokal klonen, kompilieren und ausführen sowie das Repository forken, um Pull Requests einzureichen. Weiterverbreitung, kommerzielle Nutzung, das Hosten kommerzieller Derivate oder Rebranding erfordern die vorherige schriftliche Genehmigung von `catinrage`. Die vollständigen Bedingungen findest du in [LICENSE](../../LICENSE).
