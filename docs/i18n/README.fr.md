<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**Un jeu de tir tactique moderne en 2.5D vue de dessus et une plateforme de jeux scriptable côté serveur, conçu de zéro en TypeScript + Bun avec des moteurs WebGL2 et WebAudio écrits à la main — sans aucun moteur de jeu tiers.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · **Français** · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Menu principal de Scrim](../../docs/media/main-menu.png)

---

## Pourquoi Scrim

Scrim marie la lisibilité tactique des jeux de tir classiques en vue de dessus à un pipeline de rendu 2.5D maison, une synthèse audio spatiale, une simulation déterministe au bit près et un SDK de scripting isolé côté serveur. Chaque partie — solo, LAN ou serveur dédié — passe par la même architecture serveur autoritaire.

| Pilier | Ce qu'apporte Scrim |
| --- | --- |
| **Moteur 2.5D WebGL2 écrit à la main** | Caméra perspective plongeante avec murs rendus par *ray-casting* sur un champ de hauteur par tuiles, règles unifiées de ligne de vue, couverture et accroupissement en 2.5D (debout vous tirez par-dessus un muret de 0,95 m ; accroupi vous êtes entièrement à couvert dessous), soleil temps réel et éclairages dynamiques avec ombres, météo dynamique (vent, brume, pluie, orage, neige, blizzard) et cycles jour/nuit au clair de lune, personnages et matériaux procéduraux SDF, *bloom* à six niveaux, *tone mapping* ACES, distorsion d'onde de choc, grain pellicule et récupération automatique en cas de perte de contexte WebGL. |
| **Moteur spatial WebAudio écrit à la main** | Armes, impacts et ambiances synthétisés à la volée avec spatialisation HRTF 3D mutualisée (bruits de pas directionnels et repères spatiaux), occlusion acoustique et échos sur les murs, délai de propagation et absorption atmosphérique, nappes météo/ambiance dynamiques, et garde audio autoréparateur (`src/audio/guard.ts`) détectant les valeurs non finies ou les filtres qui s'emballent pour reconstruire automatiquement la chaîne master. |
| **Simulation déterministe 64 Hz au bit près** | Simulation pure à graine déterministe, sans `Math.random`, `Date` ni `performance.now`, adossée à `smath` (`src/core/smath.ts`, portage IEEE-754 de `fdlibm`) pour une physique et des combats strictement identiques au bit près entre Bun/JavaScriptCore et V8. Alimente des replays compacts `.scrim-replay` compressés en gzip avec navigation sur la frise et une suite de régression *golden master* exacte à l'octet près. |
| **Multijoueur autoritaire et exploitation** | Protocole binaire sur voie WebSocket fiable couplé à une voie UDP non fiable sur l'application bureau avec jetons de session 48 bits et défis de validation de chemin (repli transparent sur WebSocket), prédiction et réconciliation côté client, compensation de latence, filtrage strict du brouillard de guerre par client côté serveur, console serveur façon CS, `server.cfg` et `rcon`. |
| **SDK TypeScript côté serveur** | Bac à sable WebAssembly QuickJS-NG isolé par script avec budget CPU déterministe compté en interruptions et plafond mémoire strict. Créez armes personnalisées, règles, 64 hooks `before*`/`after*`, widgets HUD, actions personnalisées, logique de bots, requêtes HTTP asynchrones sur autorisation et persistance SQLite dédiée par script. Les clients ne reçoivent que des données validées — jamais de code non fiable. |

---

## Modes de jeu et jeux personnalisés

Scrim inclut des modes tactiques natifs ainsi que des jeux personnalisés complets développés avec le SDK public.

### Modes intégrés

| Mode | ID | Carte par défaut | Résumé |
| --- | --- | --- | --- |
| **Tutorial** | `tutorial` | `dust-yard` | Parcours solo guidé en 14 leçons couvrant déplacement, recul, grenades, couverture 2.5D, vision/son et équipement spécial. |
| **Sandbox** | `sandbox` | `dust-valley` | Bac à sable interarmes sans limite incluant tout l'arsenal, véhicules, postes de tir, drones quadricoptères, construction, objets Arcana et panneau `F1` de règles/équipement. |
| **Team Deathmatch** | `tdm` | `dust-yard` | Deux équipes s'affrontant jusqu'à la limite d'éliminations ou de temps (25 éliminations / 10 min par défaut) avec arsenal interarmes complet. |
| **Deathmatch** | `dm` | `dust-yard` | Chacun pour soi avec réapparition dynamique sur toute la carte hors ligne de mire ennemie (15 éliminations par défaut). |
| **Elimination** | `elimination` | `dust-yard` | Combat par équipes en manches à une seule vie par manche (Standard en 8 / Court en 4) — le socle des modes par manches. |
| **Strike** | `strike` | `dust-strike` | Désamorçage compétitif 5v5 avec économie par manche, zones et menu d'achat, inversion des camps à la mi-temps et sans outils bac à sable (`strike-practice` active outils et argent illimité). |
| **Heist** | `heist` | `depot` | Infiltration nocturne en solo : un cambrioleur équipé d'un crochet, d'une fumigène et de leurres sonores pénètre dans un dépôt patrouillé par neuf gardes, avec coffres repositionnés à chaque partie, détection par la lumière/le bruit et extraction. |
| **Capture the Flag** | `ctf` | `dust-yard` | Capture de drapeau 4v4 (Standard en 3 / Rapide / Long) avec suivi du porteur, retour au contact et bots spécialisés par rôle. |
| **Nightfall** | `nightfall` | `depot` | Survivez du crépuscule à l'aube (7 min) alors que des Hollow infectés émergent parmi les survivants : la lumière les ralentit, les fusées éclairantes les brûlent et l'obscurité les soigne. |
| **Beacon** | `beacon` | `dust-yard` | Roi de la colline au crépuscule autour d'un puissant halo lumineux qui se déplace toutes les 60 s : tenez la lumière pour marquer tout en vous exposant de loin. |
| **Base War** | `basewar` | `old-town` | Mode commandant en vue de dessus : bâtissez des générateurs d'unités et des tourelles défensives, déployez jusqu'à 200 unités par camp sur trois voies, contrôlez les plateformes avancées, brisez le bouclier du QG ennemi ou incarnez directement n'importe quelle unité alliée. |

### Jeux personnalisés scriptés inclus

| Jeu personnalisé | ID | Carte | Présentation |
| --- | --- | --- | --- |
| **Deadwatch** | `deadwatch` | `quarantine` | Survie infinie contre des vagues d'infectés (1–4 joueurs) avec armurerie de 103 articles, arbre de 76 talents, graphe de 24 modules d'amélioration, cinq classes de drones d'escorte et Opérateurs recrutables ([détails](../../examples/deadwatch/README.md)). |
| **Wildcard** | `wildcard` | `wildcard` | Circuit d'élimination 8v8 tirant au sort 22 mini-jeux distincts sur des arènes dédiées dans *The Circuit* — Frag Factory, Golden Shot, Rocket Rumble, Arms Race, Kingpin, Hot Potato et plus encore ([détails](../../examples/wildcard/README.md)). |
| **Shardfall** | `shardfall` | `meridian` | Hero shooter 5v5 par manches avec 10 héros (Duelliste, Initiateur, Contrôleur, Sentinelle), boutique d'objets à 3 colonnes et capture d'éclat, accompagné du mode entraînement `shardfall-demo` ([détails](../../examples/shardfall/README.md)). |
| **Doghouse** | `doghouse` | `doghouse` | Arène d'élimination 8v8 pour serveur dédié avec 96 cellules de tirage d'équipement aléatoire, conservation de l'équipement des survivants et objectif bombe C4 pour les Raiders ([détails](../../examples/doghouse/README.md)). |

### Cartes incluses

`dust-valley` (192 × 128 m, par défaut) · `dust-yard` (64 × 48 m) · `dust-strike` (90 × 80 m) · `depot` (128 × 48 m) · `old-town` (208 × 120 m) · `quarantine` (82 × 70 m) · `wildcard` (150 × 201 m) · `meridian` (72 × 48 m) · `doghouse` (63 × 57 m)

---

## Démarrage rapide

### Prérequis

- **[Bun](https://bun.sh/) `1.4.2`** — version strictement verrouillée dans `.bun-version` (`tests/toolchain.test.ts` vérifie la version exacte).

### Développement dans le navigateur

```bash
bun install
bun run dev
```

Ouvrez `http://localhost:3000` (ou le port défini par `PORT` dans `.env`) dans n'importe quel navigateur de bureau compatible WebGL2. La page s'ouvre par défaut sur le **Menu principal**. Passez des paramètres d'URL pour lancer directement une partie configurée :

```text
http://localhost:3000/?mode=strike&map=dust-strike&bots=4v5
http://localhost:3000/?mode=tdm&map=dust-yard&bots=3v3&difficulty=hard&weather=rain&time=22
http://localhost:3000/?menu=0                                  # Passer le menu vers le bac à sable par défaut
http://localhost:3000/?menu=1                                  # Forcer le menu principal quels que soient les options
http://localhost:3000/?join=ws://192.168.1.20:4477&name=Ada    # Rejoindre directement un serveur
```

### Application de bureau (client principal)

L'**application Electron de bureau** (`desktop/`) est le client principal. Elle tourne sur **ANGLE Vulkan** sous Windows (compilation des shaders en 4–7 s au lieu de plusieurs minutes sous Chrome D3D11/FXC, avec repli automatique sur D3D11 si un pilote ne peut attacher de *swapchain* Vulkan), **ANGLE OpenGL** sous Linux et **ANGLE Metal** sous macOS, à la fréquence de rafraîchissement native de votre écran.

```bash
bun run desktop:build             # Compiler jeu + serveur et packager Windows x64 (release/Scrim-win32-x64/)
bun run desktop:install           # Installer dans %USERPROFILE%\Scrim\ avec raccourcis bureau (Windows / WSL)
bun run desktop:build:linux       # Packager la version Linux x64 (release/Scrim-linux-x64/Scrim)
bun run desktop:build:demo        # Packager la démo Windows (sans binaire serveur autonome)
bun run desktop:build:demo:linux  # Packager la démo Linux
```

> **Astuce :** Lancez l'application bureau avec `--dev` pour la connecter sur Vulkan à votre serveur `bun run dev` actif, ou ajoutez `--query=mode=strike&map=dust-strike` pour lancer directement une partie.

### Serveur dédié et hébergement

Aucun compte ni serveur de matchmaking externe n'est nécessaire : les joueurs se connectent directement par adresse.

- **Héberger depuis l'application bureau :** Ouvrez **Main Menu › Host a game**, choisissez le mode, la carte, la taille des équipes et le port (`4477` par défaut), puis cliquez sur **Host**. Le menu pause (`Esc`) affiche votre adresse partageable avec un bouton Copier en un clic. Vos amis rejoignent via **Main Menu › Join a server**.
- **Lancer un serveur dédié *headless* :**

```bash
bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
bun run server --config=examples/doghouse/server.json
bun run server:build              # Compiler le binaire autonome : release/server/scrim-server(.exe)
```

Redirigez **TCP** (voie WebSocket fiable) et **UDP** (voie datagrammes bureau) sur le même port pour jouer sur Internet ; si UDP est fermé, les clients bureau et navigateur basculent proprement sur WebSocket. Les serveurs exposent un statut JSON en temps réel sur `http://<host>:<port>/status` et prennent en charge `server.cfg`, `SCRIM_ADMIN_TOKEN`, `rcon` ainsi que l'enregistrement automatique de replays gzip. Consultez la référence complète d'administration dans [server/README.md](../../server/README.md).

---

## Commandes essentielles

Toutes les touches sont personnalisables dans **Settings › Controls** (clavier, souris et manette pris en charge).

| Entrée | Action |
| --- | --- |
| `W A S D` / Souris | Se déplacer / Viser (la caméra anticipe vers le curseur) |
| Clic gauche / Clic droit | Tirer ou lancer une grenade / Action secondaire (lunette, sélecteur de tir, silencieux, coup lourd, posture du bouclier antiémeute) |
| `1`–`4`, `6`, `7`, `Q`, Molette | Arme principale, pistolet, mêlée, grenades, déployables (mines, charge, caisse de munitions, drone), consommables (bandage, trousse de soins), changer d'arme |
| `R` / `E` / `G` | Recharger / Interagir (armes, portes, nids MG, mortiers, véhicules, drone, désamorçage) / Jeter l'objet |
| `C` / `Shift` | S'accroupir derrière un abri bas (silencieux, plus précis) / Marcher sans bruit |
| `F` / `N` / `X` | Lampe torche / Vision nocturne ou lunettes thermiques / Masque à gaz |
| `Z` ou Clic molette | Ping tactique et roue de pings (visible par l'équipe et suivi par les bots alliés) |
| `B` / `M` / `Tab` / `P` | Menu d'achat (Strike, Deadwatch, Shardfall) / Menu équipe & spectateur / Tableau des scores / Zoom radar |
| `F1` / `` ` `` / `Esc` | Panneau bac à sable / Console / Pause & Paramètres |

---

## Scripting et jeux personnalisés

Le **SDK v1.15.0** de Scrim exécute du TypeScript ou JavaScript côté serveur dans un environnement isolé **QuickJS-NG WebAssembly**. Les scripts tournent de manière déterministe au sein du tick de simulation 64 Hz, sont embarqués dans les replays pour une relecture exacte et n'envoient jamais de code exécutable aux clients.

```ts
import { command, hook, on, say } from "scrim";

// Intercepter et modifier les dégâts avant leur application
hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

// Réagir aux événements de simulation confirmés
on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

// Enregistrer une commande de chat ou de console opérateur
command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

Exécuter un script sur un serveur dédié :

```bash
bun run server --mode=dm --map=dust-yard --script=examples/scripts/gun-game.ts
```

- **Déclarations TypeScript complètes :** [types/scrim.d.ts](../../types/scrim.d.ts)
- **Guides du SDK :** [64 hooks de cycle de vie et gameplay](../../docs/scripting-hooks.md) · [API actions, widgets & variantes de contenu](../../docs/scripting-power-api.md) · [Persistance SQLite par script](../../docs/scripting-sqlite.md) · [HTTP asynchrone serveur](../../docs/scripting-http.md) · [Objectifs bombe & environnement](../../docs/scripting-objectives.md)
- **Exemples :** [examples/](../../examples/) — inclut des modes complets ([deadwatch](../../examples/deadwatch/), [wildcard](../../examples/wildcard/), [shardfall](../../examples/shardfall/), [doghouse](../../examples/doghouse/)) et des scripts d'exemple autonomes ([examples/scripts/](../../examples/scripts/)).

---

## Architecture et carte du dépôt

```text
scrim/
├── index.ts                  # Point d'entrée HTTP Bun (développement et production)
├── src/
│   ├── sim/                  # Simulation pure et déterministe 64 Hz (état, physique, LOS 2.5D, modes, bots, intérêt)
│   ├── core/                 # smath (fdlibm), flux RNG à graine, bus d'événements, entrées, portes de build
│   ├── render/               # Moteur WebGL2 maison, shaders GLSL, occlusion, éclairage, bloom/ACES
│   ├── audio/                # Moteur WebAudio procédural, spatialiseur HRTF, échos muraux, garde autoréparateur
│   ├── client/               # Pilote réplique en lecture seule, systèmes client, rig IK, looks, prédiction
│   ├── net/                  # Codec binaire, compression delta, voies WebSocket et datagrammes UDP
│   ├── server/               # MatchServer autoritaire, projection de visibilité, placement, chat, console admin
│   ├── script/               # Bac à sable QuickJS-NG WASM, pont hôte, bibliothèque SDK invité, ponts SQLite & HTTP
│   ├── maps/                 # Registre de cartes piloté par les données et générateurs procéduraux
│   ├── custom-games/         # Scripts SDK embarqués pour les jeux personnalisés inclus
│   ├── replay/               # Encodeur gzip .scrim-replay, validation d'en-tête et navigation temporelle
│   └── ui/                   # Menu principal, paramètres, console, HUD, radar, tableau des scores, boutiques
├── server/                   # CLI du serveur dédié headless, chargeur de configuration, RCON et hôte UDP
├── desktop/                  # Processus principal Electron, sélection/repli ANGLE GPU, pont hôte, packager
├── examples/                 # Sources des jeux personnalisés inclus et scripts de démarrage
├── types/                    # Déclarations publiques générées du SDK de scripting (scrim.d.ts)
├── tools/                    # Bundler de production, CLI replay, banc de captures GPU Playwright, merge gate
├── tests/                    # Suite complète de tests + enregistrements golden master exacts à l'octet
└── docs/                     # Contrats d'architecture, plan plateforme, docs SDK et READMEs i18n
```

- **Contrats et spécifications du moteur :** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- **Plan de la plateforme et décisions de conception :** [docs/plan/README.md](../../docs/plan/README.md)
- **Carte de référence du code :** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## Tests et vérification

| Commande | Objectif |
| --- | --- |
| `bun run check` | Validation complète : vérification des types + suite complète de tests + bundle de production (`dist/`). |
| `bun run typecheck` | Vérification TypeScript 7 sur le jeu, `desktop/` et les exemples de jeux personnalisés. |
| `bun run test` | Exécute toute la suite de tests sur 8 workers en parallèle (~5 s). |
| `bun run test:wire` | Exécute les tests complets d'intégration réseau et protocole binaire sérialisé. |
| `bun run desktop:build:check && bun run desktop:check` | Compile et teste au démarrage l'app bureau (composition GPU, shaders et FPS). |
| `bun run desktop:sound` | Exécute une minute scriptée en sourdine dans l'app bureau pour mesurer les bus audio et vérifier le garde audio. |
| `bun run desktop:net` / `bun run desktop:host` | Vérification bout en bout multi-applications en réseau et hébergement/connexion depuis le menu. |
| `bun tools/replay.ts record <file> [mode] [map] [bots] [sec]` | Enregistre un replay de partie déterministe en mode *headless*. |
| `bun tools/replay.ts check <file>` | Relit un fichier `.json` ou `.scrim-replay` et vérifie chaque empreinte d'état enregistrée. |
| `bun tools/shot.ts <scenario> <outDir>` | Capture des écrans de vérification rendus sur GPU via Playwright. |

---

## Contributions, sécurité, historique et licence

- **Contribuer :** Consultez [CONTRIBUTING.md](../../CONTRIBUTING.md) pour le flux de travail, les conventions de code et l'accord de licence contributeur requis pour les Pull Requests.
- **Code de conduite :** La participation est régie par [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md).
- **Sécurité :** Signalez toute vulnérabilité de façon responsable selon [SECURITY.md](../../SECURITY.md).
- **Journal des changements :** L'historique des versions et les évolutions notables figurent dans [CHANGELOG.md](../../CHANGELOG.md).
- **Mentions tierces :** Les attributions des dépendances et polices incluses sont listées dans [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).

### Licence

**Code source disponible — Tous droits réservés (Source-Available — All Rights Reserved).** Vous pouvez cloner, compiler et exécuter Scrim localement pour un usage personnel et non commercial, ainsi que forker le dépôt pour proposer des Pull Requests. Toute redistribution, utilisation commerciale, hébergement de dérivés commerciaux ou changement de marque requiert l'autorisation écrite préalable de `catinrage`. Voir [LICENSE](../../LICENSE) pour les conditions complètes.
