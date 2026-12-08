<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**Un jeu tactique moderne en 2.5D vue de dessus et une plateforme de jeux personnalisés scriptables côté serveur — conçu de zéro en TypeScript + Bun avec WebGL2 et WebAudio écrits à la main, sans aucun moteur de jeu tiers.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Download on itch.io](https://img.shields.io/badge/itch.io-Download-fa5c5c?logo=itchdotio&logoColor=white)](https://catinrage.itch.io/scrim)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · **Français** · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Menu principal de Scrim](../../docs/media/main-menu.png)

<p align="center">
  <strong>⬇ <a href="https://catinrage.itch.io/scrim">Télécharger sur itch.io</a></strong>
  &nbsp;·&nbsp;
  <strong>📦 <a href="https://github.com/catinrage/scrim/releases">GitHub Releases</a></strong>
  &nbsp;·&nbsp;
  <strong>▶ <a href="https://www.youtube.com/watch?v=_R-aph8DnRc">Voir le teaser de gameplay</a></strong>
</p>

---

## Qu'est-ce que Scrim

Scrim associe la lisibilité tactique tranchante des jeux de tir classiques en vue de dessus à un moteur maison de rendu 2.5D et d'audio spatial, une simulation déterministe au bit près et une plateforme complète de jeux personnalisés dans l'esprit de CS2D et SourceMod. Jouez en solo à travers le **Tutorial** interactif intégré et les modes tactiques natifs — du désamorçage de bombe compétitif à l'infiltration nocturne jusqu'au Battle Royale à 64 combattants —, hébergez directement des parties pour vos amis sans VPS ni compte, ou créez et distribuez de tout nouveaux jeux personnalisés avec **Scrim Tools**.

Chaque partie — solo, LAN, hébergée depuis le bureau ou sur serveur dédié — repose exactement sur la même architecture serveur autoritaire.

---

## Moteur maison écrit à la main

Pas de Unity, Unreal, Godot ni Three.js. Chaque sous-système est écrit de zéro en TypeScript :

| Sous-système | Points forts |
| --- | --- |
| **Moteur de rendu 2.5D WebGL2** | Caméra perspective plongeante avec murs rendus par *ray-casting* sur un champ de hauteur par tuiles, règles unifiées de ligne de vue et de couverture accroupie en 2.5D (debout vous tirez par-dessus un abri de 0,95 m ; accroupi vous êtes entièrement dissimulé dessous), soleil en temps réel et lumières dynamiques avec ombres, météo dynamique (vent, brume, pluie, orage, neige, blizzard) et cycles jour/nuit au clair de lune, personnages et matériaux procéduraux SDF, *bloom* à six niveaux, *tone mapping* ACES, distorsion d'onde de choc, grain pellicule et récupération automatique en cas de perte de contexte WebGL. |
| **Moteur spatial WebAudio** | Armes, impacts et environnements synthétisés à la volée avec spatialisation 3D HRTF mutualisée (bruits de pas directionnels et indices acoustiques), occlusion murale et échos de parois, délai de distance et absorption atmosphérique, nappes météo/ambiance dynamiques, et garde audio autoréparateur (`src/audio/guard.ts`) qui détecte les valeurs non finies ou les filtres qui s'emballent et reconstruit automatiquement la chaîne master. |
| **Simulation 64 Hz exacte au bit près** | Simulation pure à graine déterministe, sans `Math.random`, `Date` ni `performance.now`, propulsée par `smath` (`src/core/smath.ts`, portage IEEE-754 de `fdlibm`) afin que combat et physique concordent au bit près entre Bun/JavaScriptCore et V8. Passe à l'échelle jusqu'à des mondes de 768 × 768 m grâce au routage HPA* 32 × 32 et alimente des enregistrements `.scrim-replay` compacts, compressés en gzip et navigables ainsi qu'une suite de tests *golden master* exacte à l'octet près. |
| **Multijoueur sans VPS** | Codec binaire sur voie WebSocket fiable associé à une voie UDP de datagrammes non fiables sur bureau (avec repli transparent sur WebSocket), prédiction et réconciliation côté client, compensation de latence, **redirection de port UPnP** automatique sur bureau, **découverte LAN UDP** sans configuration, **Reconnect & Seat Hold** (`mp.seat_hold_s`), **vote de carte/mode en fin de partie** (`sv.map_vote`), console façon CS, `server.cfg` et `rcon`. |

---

## Plateforme de jeux personnalisés et studio de création

Le **SDK v1.15.0** de Scrim transforme chaque serveur en plateforme de jeu programmable. Empaquetez cartes, règles, objets, shaders, VFX, modèles 3D, interfaces et logique TypeScript côté serveur dans des dossiers autonomes (`addons/<id>/scrim.json`) que les serveurs regroupent automatiquement en téléchargements `.scrimpack` vérifiés par SHA-256 pour les joueurs qui rejoignent.

- **Runtime TypeScript côté serveur** : S'exécute dans un bac à sable **QuickJS-NG WebAssembly** isolé par script sur le tick 64 Hz, avec 64 hooks de gameplay `before*`/`after*`, une API d'IA de bots (`bot.*`), une persistance SQLite par script, du HTTP asynchrone sur autorisation et une intégration exacte dans les replays.
- **Scrim Surface & SyncTables** : Concevez des HUD HTML/CSS/TypeScript entièrement personnalisés (`ui/`) dans un iframe transparent isolé avec transmission transparente du pointeur, bascule `Shift+F8`, événements typés bidirectionnels (`ui.send` / `ui.on`), projection 3D (`worldToScreen`) et **SyncTables** filtrées par visibilité (`tables.set` / `setFor` / `setTeam`).
- **Pipeline de modding 3D en 4 niveaux** :
  1. **Atmosphère, caméra et étalonnage (`graphics.*`)** : Post-traitement par partie ou par joueur, surcharges de brouillard/soleil/lumière ambiante et zoom/roulis/secousse/flash caméra.
  2. **Post-shaders GLSL personnalisés (`shaders/*.frag`)** : Fragment shaders plein écran personnalisés avec validation statique de sûreté et bascule `video.custom_shaders`.
  3. **VFX, lumières 3D, faisceaux et décalques personnalisés (`data/vfx.json`, `vfx.*`)** : Recettes multicouches de particules/ondes de choc ainsi que lumières ponctuelles/projecteurs 3D, faisceaux et décalques persistants.
  4. **Modèles 3D SDF et objets personnalisés (`data/models.json`, `data/items.json`, `models.*`)** : Armes, accessoires, acteurs et bâtiments 3D SDF procéduraux empaquetés dynamiquement dans l'atlas de modèles WebGL2.
- **Scrim Tools & Scrim Hammer (`--tools`)** : Studio de création autonome livré avec chaque version bureau, incluant l'éditeur de cartes WebGL2 temps réel **Scrim Hammer** (symétrie/miroir, copier/coller multi-sélection, éclairage, véhicules), les éditeurs **3D Models** et **Custom Items**, un générateur `.scrimpack` en un clic et le mode **Test Play** côte à côte.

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

- **Vitrine de référence :** [examples/packages/prism-showcase](../../examples/packages/prism-showcase/README.md) — met en œuvre Scrim Surface, SyncTables, les 4 niveaux de modding 3D, 3 shaders GLSL personnalisés, 3 armes 3D SDF personnalisées et le commandement d'escouade de bots.
- **Définitions du SDK :** [types/scrim.d.ts](../../types/scrim.d.ts) · [types/scrim-ui.d.ts](../../types/scrim-ui.d.ts)
- **Guides :** [64 hooks](../../docs/scripting-hooks.md) · [API actions, widgets et contenu](../../docs/scripting-power-api.md) · [Persistance SQLite](../../docs/scripting-sqlite.md) · [HTTP asynchrone](../../docs/scripting-http.md) · [Objectifs](../../docs/scripting-objectives.md) · [Exemples](../../examples/)

---

## Sécurité et fair-play par conception

La sécurité et l'intégrité compétitive sont intégrées à l'architecture même du moteur plutôt qu'ajoutées après coup :

- **Anti-wallhack et cadrage 16:9 équitable par construction** : Chaque partie tourne sur un `MatchServer` autoritaire avec un filtrage strict du brouillard de guerre par client (`src/sim/field-groups.ts`, `src/sim/interest/`). Les ennemis cachés, l'état réservé au serveur et le cerveau des bots sont retirés avant la sérialisation et ne quittent jamais le serveur ; le code client lit une réplique strictement typée en lecture seule. Quel que soit le ratio d'écran (`4:3`, `16:10`, `16:9`, `21:9`, `32:9`), **Settings › Video › Display › Viewport** impose exactement les mêmes lignes de vue 16:9 et limites de zoom — en fondant doucement le terrain statique assombri sur les bords supplémentaires (**Fog-masked fill**, par défaut) ou en cadrant avec des bandes mates (**Fit 16:9**), tout en confinant toutes les entités dynamiques, décalques, lumières, ondes de choc, traces d'herbe et signatures thermiques dans le cadre 16:9.
- **Clients purement orientés données et modding en bac à sable** : Rejoindre un serveur moddé ne télécharge ni n'exécute jamais de scripts natifs ou serveur non fiables. Les scripts serveur tournent dans des bacs à sable QuickJS-NG WebAssembly à compteur d'interruptions et mémoire plafonnée. Les interfaces personnalisées **Scrim Surface** s'exécutent dans un `<iframe>` à CSP stricte (`sandbox="allow-scripts"`, `connect-src 'none'`) sans aucun accès réseau ni hôte, et les post-shaders GLSL personnalisés passent un validateur statique de sûreté (pas de boucles `while`, itérations et échantillons de texture bornés) ainsi qu'un chien de garde GPU à l'exécution.
- **Intégrité de l'installation client, mises à jour auto vérifiées et `sv.pure`** : Les builds bureau Electron empaquetés activent le durcissement natif **FuseV1** (`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, désactivation de `RunAsNode`, `NODE_OPTIONS` et `--inspect`), vérifient les empreintes SHA-256 dans `resources/integrity.json` au démarrage et prennent en charge les **mises à jour automatiques GitHub Releases** en un clic (liste blanche stricte d'hôtes HTTPS, vérification de `SHA256SUMS.txt`, contrôle d'intégrité en zone tampon et bascule avec retour arrière sûr ; les serveurs autonomes offrent le même mécanisme via `scrim-server --check-update` / `--update`). Les administrateurs peuvent exiger des clients non modifiés à la connexion avec `sv.pure` / `sv.pure_hash` (`--pure`, `--pure-hash`).
- **Réseau durci et zéro télémétrie** : La voie datagrammes UDP emploie des jetons de session 48 bits et des défis de validation de chemin ; les décodeurs binaires et la fenêtre `rewindCap` de compensation de latence sont strictement bornés ; `RconGuard` limite le débit des tentatives d'authentification ; et Scrim collecte **zéro télémétrie** — les diagnostics optionnels sont exportés strictement en local via **Settings › Game › Export bug report** avec masquage automatique des identifiants et jetons.

---

## Démarrage rapide

### Télécharger et jouer (Application de bureau — Client principal)

Téléchargez les paquets précompilés **Windows x64** et **Linux x64** (incluant **Scrim**, **Scrim Tools** et le binaire autonome **scrim-server**) depuis [itch.io](https://catinrage.itch.io/scrim) ou [GitHub Releases](https://github.com/catinrage/scrim/releases).

L'application de bureau Electron tourne sur **ANGLE Vulkan** sous Windows (compilation des shaders en quelques secondes avec repli automatique sur D3D11 en cas d'échec du pilote), **ANGLE OpenGL** sous Linux et **ANGLE Metal** sous macOS.

- **Héberger pour des amis :** Ouvrez **Main Menu › Host a game**, choisissez n'importe quel mode ou paquet personnalisé, puis cliquez sur **Host**. L'hébergement bureau tente une **redirection de port automatique UPnP** et affiche des adresses LAN/publiques partageables dans le menu pause (`Esc`). Vos amis rejoignent via **Join a server** ou la liste en direct **Local network**.
- **Lancer Scrim Tools :** Exécutez `Scrim-Tools.cmd` (Windows), `./Scrim-Tools` (Linux), ou passez l'argument `--tools`.

### Compiler et développer depuis les sources

Nécessite exactement **[Bun](https://bun.sh/) `1.4.2`** (verrouillé dans `.bun-version` et contrôlé par `tests/toolchain.test.ts`).

```bash
bun install
bun run dev                  # Serveur de développement navigateur local (http://localhost:3000)
bun run desktop:build        # Compiler jeu + serveur + paquet Windows x64 (release/Scrim-win32-x64/)
bun run desktop:install      # Installer dans %USERPROFILE%\Scrim\ avec raccourcis Scrim & Scrim Tools
bun run desktop:build:linux  # Compiler le paquet Linux x64 (release/Scrim-linux-x64/Scrim)
```

### Serveur dédié *headless*

```bash
bun run server --port=4477 --mode=tdm --map=harbor --bots=5v5
bun run server --addon=examples/packages/prism-showcase --port=4477
bun run server:build         # Compiler le binaire autonome : release/server/scrim-server(.exe)
```

Redirigez **TCP** (WebSocket) et **UDP** (datagrammes bureau) sur le même port pour jouer sur Internet. Les binaires autonomes prennent en charge `scrim-server --version`, `--check-update` et `--update` vérifié par SHA-256. Consultez [server/README.md](../../server/README.md) pour `server.cfg`, `rcon`, `sv.pure` et les commandes de console.

---

## Architecture et carte du dépôt

```text
scrim/
├── index.ts                  # Point d'entrée HTTP statique Bun (développement et production)
├── src/
│   ├── sim/                  # Simulation pure et déterministe 64 Hz (physique, LOS 2.5D, modes, bots, intérêt)
│   ├── core/                 # smath (fdlibm), flux RNG à graine, événements, manifeste d'intégrité, portes de build
│   ├── render/               # Moteur WebGL2 écrit à la main, shaders GLSL, éclairage, bloom/ACES, VFX/modèles personnalisés
│   ├── audio/                # Moteur WebAudio procédural, spatialiseur HRTF, échos muraux, garde autoréparateur
│   ├── client/               # Pilote réplique en lecture seule, rig IK, looks, prédiction & lissage, pont bureau
│   ├── net/                  # Codec binaire, compression delta, voies WebSocket et datagrammes UDP
│   ├── server/               # MatchServer autoritaire, projection d'intérêt, placement, chat, console admin
│   ├── script/               # Bac à sable QuickJS-NG WASM, pont hôte, SDK invité, ponts SQLite & HTTP
│   ├── packages/             # Empaqueteur .scrimpack, vérificateur SHA-256, validation Surface UI & ressources personnalisées
│   ├── maps/                 # Registre de cartes piloté par les données et générateurs procéduraux
│   ├── replay/               # Encodeur gzip .scrim-replay, validation d'en-tête et navigation temporelle
│   ├── editor/ & tools-app/  # Éditeur de cartes WebGL2 en direct Scrim Hammer & studio Scrim Tools
│   └── ui/                   # Menu principal, paramètres, console, HUD, radar, tableau des scores, hôte iframe Surface
├── server/                   # CLI du serveur dédié headless, chargeur de configuration, RCON et hôte UDP
├── desktop/                  # Processus principal Electron, FuseV1, contrôle d'intégrité, auto-updater, UPnP, export de bug, packager
├── examples/                 # Paquets d'extension de référence (prism-showcase, arena-duel), jeux personnalisés & scripts
├── types/                    # Déclarations publiques TypeScript du SDK (scrim.d.ts, scrim-ui.d.ts)
├── tools/                    # Bundler de production, CLI de release, CLI replay, banc de captures GPU Playwright
├── tests/                    # Suite de tests automatisés + enregistrements golden master exacts à l'octet
└── docs/                     # Contrats d'architecture, plan plateforme, checklist de release, guides de scripting
```

- **Contrats et spécifications :** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) · **Plan de la plateforme :** [docs/plan/README.md](../../docs/plan/README.md) · **Carte du code :** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## Tests et vérification

| Commande | Objectif |
| --- | --- |
| `bun run check` | Validation complète : vérification des types + suite complète de tests + bundle de production (`dist/`). |
| `bun run typecheck` | Vérification TypeScript 7 sur le jeu, `desktop/` et les exemples de jeux personnalisés inclus. |
| `bun run test` | Exécute la suite complète de tests sur 8 workers en parallèle (~5 s). |
| `bun run test:wire` | Exécute les tests d'intégration du protocole binaire sérialisé et du réseau. |
| `bun run desktop:build:check && bun run desktop:check` | Compile et teste au démarrage l'application bureau (vérifie la composition GPU, les shaders et les FPS natifs). |
| `bun run desktop:sound` | Exécute une minute scriptée en sourdine dans l'application bureau pour mesurer les bus audio et vérifier le garde audio. |
| `bun run desktop:net` / `bun run desktop:host` | Vérification de bout en bout du jeu en réseau multi-applications et de l'hébergement/connexion intégrés. |
| `bun tools/replay.ts record/check <file>` | Enregistre ou vérifie à l'octet près un replay de partie déterministe. |
| `bun tools/shot.ts <scenario> <outDir>` | Capture des captures d'écran de vérification rendues sur GPU via Playwright. |

---

## Contributions, versions, sécurité et licence

- **Contribuer :** Consultez [CONTRIBUTING.md](../../CONTRIBUTING.md) pour le flux de travail, les invariants d'ingénierie et l'accord de licence contributeur.
- **Versions et gestion des sorties :** Consultez [docs/VERSIONING.md](../../docs/VERSIONING.md) pour les règles de versionnement à 4 segments (`MAJOR.MINOR.PATCH.HOTFIX`) et [docs/RELEASE-CHECKLIST.md](../../docs/RELEASE-CHECKLIST.md) pour la liste de vérification pré-tag et de publication.
- **Journal des changements :** L'historique des versions est suivi dans [CHANGELOG.md](../../CHANGELOG.md).
- **Sécurité :** Signalez toute vulnérabilité en privé selon [SECURITY.md](../../SECURITY.md).
- **Code de conduite et mentions :** [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md) · [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)

### Licence

**Code source disponible — Tous droits réservés (Source-Available — All Rights Reserved).** Vous pouvez cloner, compiler et exécuter Scrim localement pour un usage personnel et non commercial, ainsi que forker le dépôt pour soumettre des Pull Requests. Toute redistribution, utilisation commerciale, hébergement de dérivés commerciaux ou changement de marque nécessite l'autorisation écrite préalable de `catinrage`. Voir [LICENSE](../../LICENSE) pour les conditions complètes.
