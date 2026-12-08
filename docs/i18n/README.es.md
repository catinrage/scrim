<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**Un juego táctico moderno en 2.5D con vista cenital y plataforma de juegos personalizados programables en el servidor — construido desde cero en TypeScript + Bun con WebGL2 y WebAudio escritos a mano, y cero motores de juegos de terceros.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Download on itch.io](https://img.shields.io/badge/itch.io-Download-fa5c5c?logo=itchdotio&logoColor=white)](https://catinrage.itch.io/scrim)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · **Español** · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Menú principal de Scrim](../../docs/media/main-menu.png)

<p align="center">
  <strong>⬇ <a href="https://catinrage.itch.io/scrim">Descargar en itch.io</a></strong>
  &nbsp;·&nbsp;
  <strong>📦 <a href="https://github.com/catinrage/scrim/releases">GitHub Releases</a></strong>
  &nbsp;·&nbsp;
  <strong>▶ <a href="https://www.youtube.com/watch?v=_R-aph8DnRc">Ver el adelanto de jugabilidad</a></strong>
</p>

---

## Qué es Scrim

Scrim combina la claridad táctica afilada de los shooters clásicos con vista cenital con un motor propio de renderizado 2.5D y audio espacial, simulación determinista exacta bit a bit y una plataforma completa de juegos personalizados en el espíritu de CS2D y SourceMod. Juega en solitario a través del **Tutorial** interactivo integrado y los modos tácticos incluidos —desde desactivación competitiva de bomba y sigilo nocturno hasta Battle Royale de 64 combatientes—, aloja partidas directamente para amigos sin necesidad de VPS ni cuentas, o crea y publica juegos personalizados completamente nuevos con **Scrim Tools**.

Cada partida —en solitario, en LAN, alojada desde escritorio o en servidor dedicado— se ejecuta exactamente bajo la misma arquitectura de servidor autoritativo.

---

## Motor personalizado escrito a mano

Sin Unity, Unreal, Godot ni Three.js. Cada subsistema está escrito desde cero en TypeScript:

| Subsistema | Aspectos destacados |
| --- | --- |
| **Renderizador 2.5D WebGL2** | Cámara en perspectiva cenital con muros proyectados por *ray-casting* sobre un mapa de alturas por casillas, reglas unificadas de línea de visión 2.5D y cobertura agachado (de pie disparas por encima de coberturas de 0,95 m; agachado te ocultas por completo debajo de ellas), sol en tiempo real y luces dinámicas con sombras, clima dinámico (viento, neblina, lluvia, tormenta, nieve, ventisca) y ciclos día/noche con luz lunar, personajes y materiales procedurales por SDF, *bloom* de seis niveles, mapeo tonal ACES, distorsión por onda expansiva, grano cinematográfico y recuperación automática ante pérdida de contexto WebGL. |
| **Motor espacial WebAudio** | Armas, impactos y entornos sintetizados en tiempo real con paneo 3D HRTF agrupado en *pool* (pasos direccionales e indicios acústicos), oclusión y ecos en paredes, retardo por distancia y absorción atmosférica, capas dinámicas de clima/ambiente y un guardián de audio autorreparable (`src/audio/guard.ts`) que detecta valores no finitos o filtros desbocados y reconstruye la cadena maestra automáticamente. |
| **Simulación exacta bit a bit a 64 Hz** | Simulación pura con semilla, sin `Math.random`, `Date` ni `performance.now`, impulsada por `smath` (`src/core/smath.ts`, un port IEEE-754 de `fdlibm`) para que combate y física coincidan bit a bit entre Bun/JavaScriptCore y V8. Escala a mundos de 768 × 768 m con enrutamiento HPA* de 32 × 32 y sustenta grabaciones `.scrim-replay` compactas, comprimidas con gzip y con búsqueda temporal, además de una suite de pruebas *golden master* exacta byte a byte. |
| **Multijugador sin VPS** | Códec binario de red sobre un canal WebSocket fiable acompañado de un canal de datagramas UDP no fiable en escritorio (con respaldo transparente a WebSocket), predicción y reconciliación en cliente, compensación de latencia, **redirección automática de puertos UPnP** en escritorio, **descubrimiento LAN por UDP** sin configuración, **Reconexión y reserva de plaza** (`mp.seat_hold_s`), **Votación de mapa/modo al final de la partida** (`sv.map_vote`), consola estilo CS, `server.cfg` y `rcon`. |

---

## Plataforma de juegos personalizados y estudio de creación

El **SDK v1.15.0** de Scrim convierte cada servidor en una plataforma de juegos programable. Empaqueta mapas, reglas, objetos, shaders, VFX, modelos 3D, UI y lógica TypeScript de servidor en carpetas autocontenidas (`addons/<id>/scrim.json`) que los servidores agrupan automáticamente en descargas `.scrimpack` verificadas con SHA-256 para los jugadores que se unen.

- **Entorno de ejecución TypeScript en servidor**: Se ejecuta dentro de un sandbox aislado **QuickJS-NG WebAssembly** por script en el tick de 64 Hz, con 64 hooks de jugabilidad `before*`/`after*`, API de IA de bots (`bot.*`), persistencia SQLite por script, HTTP asíncrono opcional e incrustación exacta en repeticiones.
- **Scrim Surface y SyncTables**: Crea HUDs completos en HTML/CSS/TypeScript (`ui/`) dentro de un iframe transparente aislado con paso de puntero, alternancia con `Shift+F8`, eventos tipados bidireccionales (`ui.send` / `ui.on`), proyección 3D (`worldToScreen`) y **SyncTables** con alcance por interés (`tables.set` / `setFor` / `setTeam`).
- **Pipeline de modding 3D en 4 niveles**:
  1. **Atmósfera, cámara y corrección de color (`graphics.*`)**: Posprocesado por partida y por jugador, ajustes de niebla/sol/ambiente y zoom/inclinación/sacudida/destello de cámara.
  2. **Shaders GLSL de posprocesado personalizados (`shaders/*.frag`)**: Shaders de fragmento personalizados a pantalla completa con validación estática de seguridad e interruptor `video.custom_shaders`.
  3. **VFX, luces 3D, haces y calcomanías personalizados (`data/vfx.json`, `vfx.*`)**: Recetas multicapa de partículas/ondas expansivas además de luces puntuales/foco 3D persistentes, haces y calcomanías.
  4. **Modelos 3D SDF y objetos personalizados (`data/models.json`, `data/items.json`, `models.*`)**: Armas, accesorios, actores y edificios 3D SDF procedurales empaquetados dinámicamente en el atlas de modelos WebGL2.
- **Scrim Tools y Scrim Hammer (`--tools`)**: Estudio de creación independiente incluido con cada versión de escritorio, que incorpora el editor de mapas WebGL2 en vivo **Scrim Hammer** (simetría/espejo, copiar/pegar con selección múltiple, iluminación, vehículos), editores de **3D Models** y **Custom Items**, empaquetador `.scrimpack` de un clic y **Test Play** en paralelo.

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

- **Demostración de referencia:** [examples/packages/prism-showcase](../../examples/packages/prism-showcase/README.md) — ejercita Scrim Surface, SyncTables, los 4 niveles de modding 3D, 3 shaders GLSL personalizados, 3 armas 3D SDF personalizadas y mando de escuadrón de bots.
- **Definiciones del SDK:** [types/scrim.d.ts](../../types/scrim.d.ts) · [types/scrim-ui.d.ts](../../types/scrim-ui.d.ts)
- **Guías:** [64 hooks](../../docs/scripting-hooks.md) · [API de acciones, widgets y contenido](../../docs/scripting-power-api.md) · [Persistencia SQLite](../../docs/scripting-sqlite.md) · [HTTP asíncrono](../../docs/scripting-http.md) · [Objetivos](../../docs/scripting-objectives.md) · [Ejemplos](../../examples/)

---

## Seguridad y juego limpio por diseño

La seguridad y la integridad competitiva están integradas en la arquitectura del motor en lugar de añadirse como parche posterior:

- **Anti-wallhack y encuadre justo 16:9 por construcción**: Cada partida se ejecuta en un `MatchServer` autoritativo con filtrado estricto de interés de niebla de guerra por cliente (`src/sim/field-groups.ts`, `src/sim/interest/`). Los enemigos ocultos, el estado exclusivo del servidor y la lógica interna de los bots se eliminan antes de la serialización y nunca salen del servidor; el código del cliente lee una réplica estrictamente tipada de solo lectura. En todas las relaciones de aspecto de monitor (`4:3`, `16:10`, `16:9`, `21:9`, `32:9`), **Settings › Video › Display › Viewport** garantiza exactamente las mismas líneas de visión de combate 16:9 y topes de zoom de partida —difuminando suavemente terreno estático oscurecido en los bordes sobrantes (**Fog-masked fill**, predeterminado) o encuadrando con bandas mate (**Fit 16:9**) mientras mantiene selladas dentro de 16:9 todas las entidades dinámicas, calcomanías, luces, ondas expansivas, rastros en la hierba y firmas térmicas.
- **Clientes solo de datos y modding en sandbox**: Unirse a un servidor con mods nunca descarga ni ejecuta código nativo ni scripts de servidor no confiables. Los scripts del servidor se ejecutan dentro de sandboxes WebAssembly QuickJS-NG con contador de interrupciones y límite de memoria. Las UIs personalizadas de **Scrim Surface** se ejecutan dentro de un `<iframe>` con CSP estricto (`sandbox="allow-scripts"`, `connect-src 'none'`) sin acceso a la red ni al host, y los shaders GLSL personalizados pasan un validador estático de seguridad (sin bucles `while`, iteraciones y lecturas de textura acotadas) además de un supervisor GPU en tiempo de ejecución.
- **Integridad de instalación del cliente, actualizaciones automáticas verificadas y `sv.pure`**: Las compilaciones empaquetadas de escritorio Electron activan el **endurecimiento nativo FuseV1** (`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, con `RunAsNode`, `NODE_OPTIONS` y `--inspect` deshabilitados), verifican los resúmenes SHA-256 en `resources/integrity.json` al iniciar y admiten **actualizaciones automáticas desde GitHub Releases** con un clic (lista blanca estricta de hosts HTTPS, verificación de `SHA256SUMS.txt`, comprobación de integridad previa y reemplazo seguro con reversión; los servidores independientes admiten lo mismo mediante `scrim-server --check-update` / `--update`). Los operadores de servidores pueden exigir clientes sin modificar en la conexión con `sv.pure` / `sv.pure_hash` (`--pure`, `--pure-hash`).
- **Red endurecida y cero telemetría**: El canal de datagramas UDP utiliza tokens de sesión de 48 bits y desafíos de validación de ruta entre pares; los desempaquetadores binarios y el límite `rewindCap` de compensación de latencia están estrictamente acotados; `RconGuard` limita la tasa de intentos de autenticación; y Scrim recopila **cero telemetría** —los diagnósticos opcionales se exportan estrictamente de forma local mediante **Settings › Game › Export bug report** con censura automática de credenciales y tokens.

---

## Inicio rápido

### Descargar y jugar (App de escritorio — Cliente principal)

Descarga paquetes precompilados para **Windows x64** y **Linux x64** (que incluyen **Scrim**, **Scrim Tools** y el binario independiente **scrim-server**) desde [itch.io](https://catinrage.itch.io/scrim) o [GitHub Releases](https://github.com/catinrage/scrim/releases).

La app de escritorio Electron se ejecuta sobre **ANGLE Vulkan** en Windows (compilando shaders en segundos con respaldo automático a D3D11 si un controlador falla), **ANGLE OpenGL** en Linux y **ANGLE Metal** en macOS.

- **Alojar para amigos:** Abre **Main Menu › Host a game**, elige cualquier modo o paquete personalizado y haz clic en **Host**. El alojamiento desde escritorio intenta la **redirección automática de puertos UPnP** y muestra direcciones LAN/públicas compartibles en el menú de pausa (`Esc`). Tus amigos se unen desde **Join a server** o la lista en vivo **Local network**.
- **Iniciar Scrim Tools:** Ejecuta `Scrim-Tools.cmd` (Windows), `./Scrim-Tools` (Linux) o pasa `--tools`.

### Compilar y desarrollar desde el código fuente

Requiere **[Bun](https://bun.sh/) `1.4.2`** exactamente (fijado en `.bun-version` y verificado por `tests/toolchain.test.ts`).

```bash
bun install
bun run dev                  # Servidor local de desarrollo en navegador (http://localhost:3000)
bun run desktop:build        # Compilar juego + servidor + paquete Windows x64 (release/Scrim-win32-x64/)
bun run desktop:install      # Instalar en %USERPROFILE%\Scrim\ con accesos directos de Scrim y Scrim Tools
bun run desktop:build:linux  # Compilar paquete Linux x64 (release/Scrim-linux-x64/Scrim)
```

### Servidor dedicado sin interfaz (*headless*)

```bash
bun run server --port=4477 --mode=tdm --map=harbor --bots=5v5
bun run server --addon=examples/packages/prism-showcase --port=4477
bun run server:build         # Compilar binario independiente: release/server/scrim-server(.exe)
```

Redirige **TCP** (WebSocket) y **UDP** (datagramas de escritorio) en el mismo puerto para jugar por internet. Los binarios independientes admiten `scrim-server --version`, `--check-update` y `--update` verificado con SHA-256. Consulta [server/README.md](../../server/README.md) para `server.cfg`, `rcon`, `sv.pure` y comandos de consola.

---

## Arquitectura y mapa del repositorio

```text
scrim/
├── index.ts                  # Punto de entrada HTTP estático de desarrollo y producción en Bun
├── src/
│   ├── sim/                  # Simulación pura y determinista a 64 Hz (física, LOS 2.5D, modos, bots, interés)
│   ├── core/                 # smath (fdlibm), flujos RNG con semilla, eventos, manifiesto de integridad, compuertas de build
│   ├── render/               # Renderizador WebGL2 escrito a mano, shaders GLSL, iluminación, bloom/ACES, VFX/modelos personalizados
│   ├── audio/                # Motor WebAudio procedural, espacializador HRTF, ecos en paredes, guardián autorreparable
│   ├── client/               # Driver de réplica de solo lectura, rig IK, aspectos, predicción y suavizado, puente de escritorio
│   ├── net/                  # Códec binario de red, compresión delta, canales WebSocket y datagramas UDP
│   ├── server/               # MatchServer autoritativo, proyección de interés, plazas, chat, consola de administración
│   ├── script/               # Sandbox QuickJS-NG WASM, puente host, SDK invitado, puentes SQLite y HTTP
│   ├── packages/             # Empaquetador .scrimpack, verificador SHA-256, validación de Surface UI y recursos personalizados
│   ├── maps/                 # Registro de mapas basado en datos y generadores procedurales de mapas
│   ├── replay/               # Codificador de cinta gzip .scrim-replay, validación de cabeceras y búsqueda temporal
│   ├── editor/ & tools-app/  # Editor de mapas WebGL2 en vivo Scrim Hammer e interfaz del estudio Scrim Tools
│   └── ui/                   # Menú principal, ajustes, consola, HUD, radar, marcador, host de iframe Surface
├── server/                   # CLI del servidor dedicado headless, cargador de configuración, RCON y host UDP
├── desktop/                  # Proceso principal Electron, FuseV1, chequeo de integridad, auto-updater, UPnP, reporte de errores, empaquetador
├── examples/                 # Paquetes de complementos de referencia (prism-showcase, arena-duel), juegos personalizados y scripts
├── types/                    # Declaraciones públicas del SDK de TypeScript (scrim.d.ts, scrim-ui.d.ts)
├── tools/                    # Empaquetador de producción, CLI de versiones, CLI de replays, capturador GPU con Playwright
├── tests/                    # Suite de pruebas automatizadas + grabaciones golden master exactas byte a byte
└── docs/                     # Contratos de arquitectura, plan de plataforma, lista de verificación de lanzamientos, guías de scripting
```

- **Contratos y especificaciones:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) · **Plan de la plataforma:** [docs/plan/README.md](../../docs/plan/README.md) · **Mapa del código:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## Pruebas y verificación

| Comando | Propósito |
| --- | --- |
| `bun run check` | Compuerta completa: comprobación de tipos + suite completa de pruebas + compilación de producción (`dist/`). |
| `bun run typecheck` | Verificación de TypeScript 7 para el juego, `desktop/` y los ejemplos de juegos personalizados incluidos. |
| `bun run test` | Ejecuta la suite completa de pruebas en 8 workers paralelos (~5 s). |
| `bun run test:wire` | Ejecuta las pruebas de integración de protocolo binario serializado y red. |
| `bun run desktop:build:check && bun run desktop:check` | Compila y prueba el arranque de la app de escritorio (verifica composición GPU, shaders y FPS nativos). |
| `bun run desktop:sound` | Ejecuta un minuto guionizado en silencio en la app de escritorio para medir buses de audio y verificar el guardián de audio. |
| `bun run desktop:net` / `bun run desktop:host` | Verificación de extremo a extremo de partidas en red entre varias apps y alojamiento/conexión integrada. |
| `bun tools/replay.ts record/check <file>` | Graba o verifica byte a byte una repetición determinista de partida. |
| `bun tools/shot.ts <scenario> <outDir>` | Captura capturas de verificación renderizadas en GPU mediante Playwright. |

---

## Contribuciones, lanzamientos, seguridad y licencia

- **Contribuciones:** Consulta [CONTRIBUTING.md](../../CONTRIBUTING.md) para las pautas de flujo de trabajo, invariantes de ingeniería y la concesión de licencia de colaborador.
- **Lanzamientos y versionado:** Consulta [docs/VERSIONING.md](../../docs/VERSIONING.md) para el reglamento de versionado de 4 segmentos (`MAJOR.MINOR.PATCH.HOTFIX`) y [docs/RELEASE-CHECKLIST.md](../../docs/RELEASE-CHECKLIST.md) para la lista de verificación previa al etiquetado y publicación.
- **Historial de cambios:** El historial de lanzamientos se registra en [CHANGELOG.md](../../CHANGELOG.md).
- **Seguridad:** Reporta vulnerabilidades en privado siguiendo [SECURITY.md](../../SECURITY.md).
- **Código de conducta y avisos:** [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md) · [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)

### Licencia

**Código fuente disponible — Todos los derechos reservados (Source-Available — All Rights Reserved).** Puedes clonar, compilar y ejecutar Scrim localmente para uso personal y no comercial, así como hacer *fork* del repositorio para enviar *pull requests*. La redistribución, el uso comercial, el alojamiento de derivados comerciales o el cambio de marca requieren permiso previo por escrito de `catinrage`. Consulta [LICENSE](../../LICENSE) para los términos completos.
