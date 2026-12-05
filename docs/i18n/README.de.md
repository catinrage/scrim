<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**Ein moderner 2.5D-Top-Down-Taktik-Shooter und eine serverseitig skriptbare Spieleplattform, von Grund auf in TypeScript + Bun mit handgeschriebenem WebGL2 und WebAudio entwickelt — ganz ohne Drittanbieter-Game-Engine.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · **Deutsch** · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Scrim Hauptmenü](../../docs/media/main-menu.png)

---

## Warum Scrim

Scrim verbindet die taktische Klarheit klassischer Top-Down-Shooter mit einer eigenen 2.5D-Render-Pipeline, prozeduraler Raumklang-Synthese, bitgenauer deterministischer Simulation und einem serverseitigen Sandbox-Scripting-SDK. Jedes Match — ob Solo, im LAN oder auf einem Dedicated Server — läuft über dieselbe server-autoritative Architektur.

| Säule | Was Scrim bietet |
| --- | --- |
| **Handgeschriebene WebGL2-2.5D-Engine** | Perspektivische Draufsicht-Kamera mit Ray-Casting von Wänden über ein Kachel-Höhenfeld, einheitliche 2.5D-Regeln für Sichtlinie, Deckung und Ducken (stehend über 0,95 m niedrige Deckung feuern, geduckt vollständig dahinter geschützt), Echtzeit-Sonnenlicht und dynamische Schattenlichter, dynamisches Wetter (Wind, Nebel, Regen, Sturm, Schnee, Schneesturm) sowie Tag/Nacht- und Mondlichtzyklen, prozedurale SDF-Charaktere und -Materialien, sechsstufiger Bloom, ACES-Tonemapping, Schockwellen-Verzerrung, Filmkorn und automatische Wiederherstellung bei WebGL-Kontextverlust. |
| **Handgeschriebene WebAudio-Raumklang-Engine** | Zur Laufzeit synthetisierte Waffen-, Treffer- und Umgebungsgeräusche mit gepooltem HRTF-3D-Panning (richtungsgenaue Schritte und Raumhinweise), akustischer Wandverdeckung und Wand-Echo-Taps, Laufzeitverzögerung und Luftdämpfung, dynamischen Wetter-/Ambience-Spuren sowie einem selbstheilenden Audio-Wächter (`src/audio/guard.ts`), der nicht-finite Werte oder eskalierende Filter erkennt und die Master-Kette automatisch neu aufbaut. |
| **Bitgenaue 64-Hz-Simulation** | Reine, seed-gesteuerte Simulation ohne `Math.random`, `Date` oder `performance.now`, gestützt auf `smath` (`src/core/smath.ts`, eine IEEE-754-`fdlibm`-Portierung) für bit-identische Physik und Kämpfe zwischen Bun/JavaScriptCore und V8. Ermöglicht kompakte, gzip-komprimierte `.scrim-replay`-Aufzeichnungen mit Zeitleisten-Sprung und eine bytegenaue Golden-Master-Regressionstest-Suite. |
| **Autoritativer Multiplayer & Betrieb** | Binäres Netzwerkprotokoll über eine zuverlässige WebSocket-Spur kombiniert mit einer unzuverlässigen Desktop-UDP-Datagramm-Spur samt 48-Bit-Sitzungstokens und Pfadvalidierungs-Challenges (mit nahtlosem WebSocket-Fallback), Client-seitiger Prediction und Reconciliation, Lag-Kompensation, strikter serverseitiger Fog-of-War-Interessenfilterung pro Client sowie CS-ähnlicher Server-Konsole, `server.cfg` und `rcon`. |
| **Serverseitiges TypeScript-SDK** | Isolierte QuickJS-NG-WebAssembly-Sandbox pro Skript mit deterministischen, per Interrupt gezählten CPU-Budgets und strikten Speicherlimits. Entwickle eigene Waffen, Regeln, 64 `before*`/`after*`-Hooks, HUD-Widgets, eigene Aktionen, Bot-Logik, optionales asynchrones HTTP und skriptspezifische SQLite-Persistenz. Clients erhalten ausschließlich validierte Daten — niemals nicht vertrauenswürdigen Code. |

---

## Spielmodi & Custom Games

Scrim enthält sowohl integrierte Taktikmodi als auch vollständige, über das öffentliche SDK geskriptete Custom Games.

### Integrierte Modi

| Modus | ID | Standardkarte | Zusammenfassung |
| --- | --- | --- | --- |
| **Tutorial** | `tutorial` | `dust-yard` | Geführter 14-Lektionen-Solokurs zu Bewegung, Rückstoß, Granaten, 2.5D-Deckung, Sicht/Akustik und Spezialausrüstung. |
| **Sandbox** | `sandbox` | `dust-valley` | Offenes Combined-Arms-Übungsgelände mit dem gesamten Arsenal, Fahrzeugen, Geschützstellungen, Quadrokopter-Drohnen, Gebäudebau, Arcana-Gegenständen und dem `F1`-Regel-/Ausrüstungs-Panel. |
| **Team Deathmatch** | `tdm` | `dust-yard` | Zwei Teams im Wettlauf um das Abschuss- oder Zeitlimit (Standard: 25 Kills / 10 Min.) mit voller Combined-Arms-Ausrüstung. |
| **Deathmatch** | `dm` | `dust-yard` | Jeder gegen jeden mit dynamischem Respawn über die gesamte Karte außerhalb gegnerischer Sichtlinien (Standard: 15 Kills). |
| **Elimination** | `elimination` | `dust-yard` | Rundenbasierter Teamkampf mit einem Leben pro Runde (Standard bis 8 / Kurz bis 4) — die Grundlage aller Rundenmodi. |
| **Strike** | `strike` | `dust-strike` | Kompetitives 5v5-Bombenentschärfen mit Rundenwirtschaft, Kaufzonen, Kaufmenü, Seitenwechsel zur Halbzeit und ohne Sandbox-Werkzeuge (`strike-practice` aktiviert Werkzeuge und unbegrenztes Geld). |
| **Heist** | `heist` | `depot` | Solo-Nacht-Stealth: Ein Dieb mit Dietrich, Rauchgranate und Lockgeräuschen infiltriert ein von neun Wachen patrouilliertes Depot mit wechselnden Safes, Licht-/Geräuscherkennung und Extraktion. |
| **Capture the Flag** | `ctf` | `dust-yard` | 4v4-Flaggenjagd (Standard bis 3 / Schnell / Lang) mit Trägerverfolgung, Berührungsrückgabe und rollenbewussten Flaggen-Bots. |
| **Nightfall** | `nightfall` | `depot` | Überlebe von der Abenddämmerung bis zum Morgengrauen (7 Min.), während infizierte Hollow aus den eigenen Reihen erwachen: Licht verlangsamt sie, Leuchtfackeln verbrennen sie, Dunkelheit heilt sie. |
| **Beacon** | `beacon` | `dust-yard` | Dämmerungs-King-of-the-Hill um ein starkes Leuchtfeuer, das alle 60 s den Standort wechselt — im Licht gibt es Punkte, doch man ist weithin sichtbar. |
| **Base War** | `basewar` | `old-town` | Top-Down-Kommandantenmodus: Errichte Spawner und Verteidigungstürme, schicke bis zu 200 Einheiten pro Seite über drei Lanes, erobere Vorposten-Pads, brich den Schild des feindlichen HQs oder übernimm jede verbündete Einheit direkt. |

### Mitgelieferte geskriptete Custom Games

| Custom Game | ID | Karte | Überblick |
| --- | --- | --- | --- |
| **Deadwatch** | `deadwatch` | `quarantine` | Endloses Infizierten-Überleben für 1–4 Spieler mit 103-Angebote-Waffenkammer, 76-Knoten-Talentbaum, 24-Module-Upgrade-Graph, fünf Eskortdrohnen-Klassen und anheuerbaren Operatives ([Details](../../examples/deadwatch/README.md)). |
| **Wildcard** | `wildcard` | `wildcard` | 8v8-Party-Eliminationsrunde, die 22 verschiedene Minispiele auf eigenen Bühnen in *The Circuit* ausgibt — darunter Frag Factory, Golden Shot, Rocket Rumble, Arms Race, Kingpin und Hot Potato ([Details](../../examples/wildcard/README.md)). |
| **Shardfall** | `shardfall` | `meridian` | Rundenbasierter 5v5-Hero-Shooter mit 10 Helden (Duelist, Initiator, Controller, Sentinel), dreispaltigem Item-Shop und Shard-Eroberung sowie Trainingsmodus `shardfall-demo` ([Details](../../examples/shardfall/README.md)). |
| **Doghouse** | `doghouse` | `doghouse` | 8v8-Eliminationsarena für Dedicated Server mit 96 zufälligen Ausrüstungszellen, Übernahme der Überlebenden-Ausrüstung in die nächste Runde und Raiders-C4-Bombenziel ([Details](../../examples/doghouse/README.md)). |

### Mitgelieferte Karten

`dust-valley` (192 × 128 m, Standard) · `dust-yard` (64 × 48 m) · `dust-strike` (90 × 80 m) · `depot` (128 × 48 m) · `old-town` (208 × 120 m) · `quarantine` (82 × 70 m) · `wildcard` (150 × 201 m) · `meridian` (72 × 48 m) · `doghouse` (63 × 57 m)

---

## Schnellstart

### Voraussetzungen

- **[Bun](https://bun.sh/) `1.4.2`** — exakt festgeschrieben in `.bun-version` (`tests/toolchain.test.ts` erzwingt diese Version).

### Entwicklung im Browser

```bash
bun install
bun run dev
```

Öffne `http://localhost:3000` (bzw. den über `PORT` in `.env` gesetzten Port) in einem Desktop-Browser mit WebGL2. Standardmäßig öffnet sich das **Hauptmenü**. Über URL-Parameter startest du direkt in ein vorkonfiguriertes Match:

```text
http://localhost:3000/?mode=strike&map=dust-strike&bots=4v5
http://localhost:3000/?mode=tdm&map=dust-yard&bots=3v3&difficulty=hard&weather=rain&time=22
http://localhost:3000/?menu=0                                  # Menü überspringen und direkt in die Sandbox
http://localhost:3000/?menu=1                                  # Hauptmenü unabhängig von anderen Parametern erzwingen
http://localhost:3000/?join=ws://192.168.1.20:4477&name=Ada    # Direkt einem Server beitreten
```

### Desktop-App (Primärclient)

Die **Electron-Desktop-App** (`desktop/`) ist der primäre Client. Sie nutzt **ANGLE Vulkan** unter Windows (Shader-Kompilierung in 4–7 s statt mehrerer Minuten unter Chrome D3D11/FXC, mit automatischem Fallback auf D3D11 falls ein Treiber keine Vulkan-Swapchain anbinden kann), **ANGLE OpenGL** unter Linux und **ANGLE Metal** unter macOS — dargestellt in der nativen Bildwiederholrate deines Displays.

```bash
bun run desktop:build             # Spiel + Server bauen & Windows-x64-Paket erstellen (release/Scrim-win32-x64/)
bun run desktop:install           # Nach %USERPROFILE%\Scrim\ installieren inkl. Desktop-Verknüpfungen (Windows / WSL)
bun run desktop:build:linux       # Linux-x64-Release paketieren (release/Scrim-linux-x64/Scrim)
bun run desktop:build:demo        # Windows-Demo-Build paketieren (ohne eigenständige Server-Binary)
bun run desktop:build:demo:linux  # Linux-Demo-Build paketieren
```

> **Tipp:** Starte die Desktop-App mit `--dev`, um sie über Vulkan mit deinem laufenden `bun run dev`-Server zu verbinden, oder nutze `--query=mode=strike&map=dust-strike` für den direkten Einstieg in ein Match.

### Dedicated Server & Hosting

Keine Konten und keine externen Matchmaking-Server erforderlich — Spieler verbinden sich direkt per Adresse.

- **Direkt aus der Desktop-App hosten:** Öffne **Main Menu › Host a game**, wähle Modus, Karte, Teamgröße und Port (Standard `4477`) und klicke auf **Host**. Das Pausenmenü (`Esc`) zeigt deine teilbare Netzwerkadresse mit Ein-Klick-Kopierbutton. Freunde treten über **Main Menu › Join a server** bei.
- **Headless Dedicated Server starten:**

```bash
bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
bun run server --config=examples/doghouse/server.json
bun run server:build              # Eigenständige Binary erstellen: release/server/scrim-server(.exe)
```

Leite für Internetspiele **TCP** (zuverlässige WebSocket-Spur) und **UDP** (Desktop-Datagramm-Spur) auf demselben Port weiter; ist UDP blockiert, fallen Desktop- und Browser-Clients sauber auf WebSocket zurück. Server liefern Live-Status-JSON unter `http://<host>:<port>/status`, unterstützen `server.cfg`, `SCRIM_ADMIN_TOKEN`, `rcon` und automatische gzip-Replay-Aufzeichnung. Die vollständige Server-Referenz findest du in [server/README.md](../../server/README.md).

---

## Wichtige Steuerung

Alle Tastenbelegungen lassen sich unter **Settings › Controls** anpassen (Tastatur, Maus und Gamepad werden unterstützt).

| Eingabe | Aktion |
| --- | --- |
| `W A S D` / Maus | Bewegen / Zielen (Kamera schwenkt in Richtung Mauszeiger) |
| Linksklick / Rechtsklick | Feuern oder Granate werfen / Sekundäraktion (Zielfernrohr, Feuermodus, Schalldämpfer, schwerer Nahkampf, Schildhaltung) |
| `1`–`4`, `6`, `7`, `Q`, Mausrad | Primärwaffe, Pistole, Nahkampf, Granaten, platzierbare Ausrüstung (Minen, Sprengladung, Munitionskiste, Drohne), Verbrauchsgüter (Verband, Medkit), Waffenwechsel |
| `R` / `E` / `G` | Nachladen / Interagieren (Waffen, Türen, MG-Stellungen, Mörser, Fahrzeuge, Drohne, Bombe entschärfen) / Gegenstand ablegen |
| `C` / `Shift` | Hinter niedriger Deckung ducken (leise, ruhigeres Zielen) / Lautlos gehen |
| `F` / `N` / `X` | Taschenlampe / Nachtsicht- oder Wärmebildbrille / Gasmaske |
| `Z` oder Mittelklick | Taktischer Ping & Ping-Rad (für das Team sichtbar, Bot-Teamkollegen reagieren darauf) |
| `B` / `M` / `Tab` / `P` | Kaufmenü (Strike, Deadwatch, Shardfall) / Team- & Zuschauermenü / Punktestand / Radar-Zoom |
| `F1` / `` ` `` / `Esc` | Sandbox-Panel / Konsole / Pause & Einstellungen |

---

## Scripting & Custom Games

Scrims **SDK v1.15.0** führt serverseitiges TypeScript oder JavaScript in einer isolierten **QuickJS-NG-WebAssembly**-Laufzeitumgebung aus. Skripte laufen deterministisch im 64-Hz-Simulations-Tick, werden für exakte Wiedergabe direkt in Replays eingebettet und liefern niemals ausführbaren Code an Clients aus.

```ts
import { command, hook, on, say } from "scrim";

// Gameplay vor der Anwendung abfangen und modifizieren
hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

// Auf abgeschlossene Simulationsereignisse reagieren
on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

// Chat- oder Operator-Konsolenbefehle registrieren
command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

Skript auf einem Dedicated Server starten:

```bash
bun run server --mode=dm --map=dust-yard --script=examples/scripts/gun-game.ts
```

- **Vollständige TypeScript-Typdefinitionen:** [types/scrim.d.ts](../../types/scrim.d.ts)
- **SDK-Handbücher:** [64 Lebenszyklus- & Gameplay-Hooks](../../docs/scripting-hooks.md) · [Aktionen-, Widget- & Content-API](../../docs/scripting-power-api.md) · [Skriptspezifische SQLite-Persistenz](../../docs/scripting-sqlite.md) · [Asynchrones Server-HTTP](../../docs/scripting-http.md) · [Bomben- & Umgebungsziele](../../docs/scripting-objectives.md)
- **Beispiele:** [examples/](../../examples/) — inklusive vollständiger Modi ([deadwatch](../../examples/deadwatch/), [wildcard](../../examples/wildcard/), [shardfall](../../examples/shardfall/), [doghouse](../../examples/doghouse/)) sowie einzelner Einstiegsskripte ([examples/scripts/](../../examples/scripts/)).

---

## Architektur & Repository-Übersicht

```text
scrim/
├── index.ts                  # Bun-Entwicklungs- und Produktions-HTTP-Einstiegspunkt
├── src/
│   ├── sim/                  # Reine, deterministische 64-Hz-Simulation (Zustand, Physik, 2.5D-LOS, Modi, Bots, Interesse)
│   ├── core/                 # smath (fdlibm), geseedete RNG-Streams, Event-Emitter, Eingabe, Build-Gates
│   ├── render/               # Handgeschriebener WebGL2-Renderer, GLSL-Shader, Verdeckung, Licht, Bloom/ACES
│   ├── audio/                # Prozedurale WebAudio-Engine, HRTF-Spatializer, Wandechos, selbstheilender Guard
│   ├── client/               # Schreibgeschützter Replikat-Treiber, Client-Systeme, IK-Rig, Looks, Prediction
│   ├── net/                  # Binärer Wire-Codec, Delta-Kompression, WebSocket- & UDP-Datagramm-Spuren
│   ├── server/               # Autoritativer MatchServer, Interessenprojektion, Sitzvergabe, Chat, Admin-Konsole
│   ├── script/               # QuickJS-NG-WASM-Sandbox, Host-Brücke, Guest-SDK, SQLite- & HTTP-Brücken
│   ├── maps/                 # Datengetriebene Karten-Registry & prozedurale Map-Builder
│   ├── custom-games/         # Gebündelte SDK-Skripte der mitgelieferten Custom Games
│   ├── replay/               # .scrim-replay-Gzip-Encoder, Header-Prüfung & Timeline-Sprung
│   └── ui/                   # Hauptmenü-Shell, Einstellungen, Konsole, HUD, Radar, Scoreboard, Kaufmenüs
├── server/                   # Headless-Dedicated-Server-CLI, Konfigurationslader, RCON & UDP-Host
├── desktop/                  # Electron-Hauptprozess, ANGLE-GPU-Auswahl/-Fallback, Host-Brücke, Packager
├── examples/                 # Quellen der mitgelieferten Custom Games & Beispielskripte
├── types/                    # Generierte öffentliche Scripting-SDK-Deklarationen (scrim.d.ts)
├── tools/                    # Produktions-Bundler, Replay-CLI, Playwright-GPU-Screenshot-Harness, Merge-Gate
├── tests/                    # Komplette Test-Suite + bytegenaue Golden-Master-Referenzaufnahmen
└── docs/                     # Architekturverträge, Plattformplan, Scripting-Doku & i18n-READMEs
```

- **Verträge & Engine-Spezifikation:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- **Plattformplan & Architekturentscheidungen:** [docs/plan/README.md](../../docs/plan/README.md)
- **Codebase-Referenzkarte:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## Tests & Verifikation

| Befehl | Zweck |
| --- | --- |
| `bun run check` | Vollständiges Green-Gate: Typprüfung + gesamte Test-Suite + Produktions-Bundle (`dist/`). |
| `bun run typecheck` | TypeScript-7-Prüfungen für Spiel, `desktop/` und alle Custom-Game-Beispiele. |
| `bun run test` | Komplette Test-Suite auf 8 parallelen Workern ausführen (~5 s). |
| `bun run test:wire` | Vollständige Integrationstests für serialisiertes Wire-Protokoll und Netzwerk. |
| `bun run desktop:build:check && bun run desktop:check` | Desktop-App bauen und Boot-Prüfung starten (GPU-Compositing, Shader und FPS). |
| `bun run desktop:sound` | Eine stummgeschaltete, geskriptete Minute in der Desktop-App zur Messung aller Audiobusse und des Audio-Guards. |
| `bun run desktop:net` / `bun run desktop:host` | End-to-End-Tests mit mehreren Desktop-Instanzen im Netzwerk sowie In-App-Host/Join. |
| `bun tools/replay.ts record <file> [mode] [map] [bots] [sec]` | Deterministisches Match-Replay im Headless-Modus aufzeichnen. |
| `bun tools/replay.ts check <file>` | Eine `.json`- oder `.scrim-replay`-Datei abspielen und jeden gespeicherten Zustandshash prüfen. |
| `bun tools/shot.ts <scenario> <outDir>` | GPU-gerenderte Verifikations-Screenshots mit dem Playwright-Harness aufnehmen. |

---

## Mitwirken, Sicherheit, Änderungsprotokoll & Lizenz

- **Mitwirken:** Siehe [CONTRIBUTING.md](../../CONTRIBUTING.md) für Arbeitsabläufe, Code-Richtlinien und die für Pull Requests erforderliche Contributor-Lizenzvereinbarung.
- **Verhaltenskodex:** Die Zusammenarbeit richtet sich nach [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md).
- **Sicherheit:** Bitte melde Schwachstellen verantwortungsvoll gemäß [SECURITY.md](../../SECURITY.md).
- **Änderungsprotokoll:** Release-Historie und wichtige Änderungen werden in [CHANGELOG.md](../../CHANGELOG.md) gepflegt.
- **Hinweise zu Drittanbietern:** Lizenznachweise für enthaltene Abhängigkeiten und Schriftarten stehen in [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).

### Lizenz

**Source-Available — Alle Rechte vorbehalten (Source-Available — All Rights Reserved).** Du darfst Scrim für den persönlichen, nicht-kommerziellen Gebrauch lokal klonen, kompilieren und ausführen sowie das Repository forken, um Pull Requests einzureichen. Weiterverbreitung, kommerzielle Nutzung, das Hosten kommerzieller Derivate oder Rebranding erfordern die vorherige schriftliche Genehmigung von `catinrage`. Die vollständigen Bedingungen findest du in [LICENSE](../../LICENSE).
