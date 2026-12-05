<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**Un shooter táctico moderno en 2.5D con vista cenital y plataforma de juegos programable en el servidor, construido desde cero en TypeScript + Bun con WebGL2 y WebAudio escritos a mano — sin motor de juegos de terceros.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · **Español** · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Menú principal de Scrim](../../docs/media/main-menu.png)

---

## Por qué Scrim

Scrim combina la claridad táctica de los shooters clásicos con vista superior con un pipeline de renderizado 2.5D propio, síntesis de audio espacial, simulación determinista bit a bit y un SDK de scripting aislado en el servidor. Cada partida —en solitario, en LAN o en servidor dedicado— se ejecuta bajo la misma arquitectura de servidor autoritativo.

| Pilar | Qué ofrece Scrim |
| --- | --- |
| **Motor 2.5D WebGL2 escrito a mano** | Cámara en perspectiva cenital con muros proyectados por *ray-casting* sobre un mapa de alturas por casillas, reglas unificadas de línea de visión, cobertura y agachado en 2.5D (de pie disparas por encima de coberturas bajas de 0,95 m; agachado quedas cubierto bajo ellas), luz solar en tiempo real y luces dinámicas con sombras, clima dinámico (viento, neblina, lluvia, tormenta, nieve, ventisca) y ciclos de día/noche con luz de luna, personajes y materiales procedurales por SDF, *bloom* de seis niveles, mapeo tonal ACES, distorsión por onda expansiva, grano cinematográfico y recuperación automática ante pérdida de contexto WebGL. |
| **Motor espacial WebAudio escrito a mano** | Armas, impactos y ambientes sintetizados en tiempo real con paneo 3D HRTF agrupado en *pool* (pasos direccionales e indicios espaciales), oclusión acústica y ecos en paredes, retardo por distancia y absorción atmosférica, capas dinámicas de clima/ambiente y un guardián de audio autorreparable (`src/audio/guard.ts`) que detecta valores no finitos o filtros desbocados y reconstruye la cadena maestra automáticamente. |
| **Simulación exacta bit a bit a 64 Hz** | Simulación pura con semilla, libre de `Math.random`, `Date` o `performance.now`, respaldada por `smath` (`src/core/smath.ts`, un port IEEE-754 de `fdlibm`) que garantiza física y combate idénticos bit a bit entre Bun/JavaScriptCore y V8. Permite grabaciones compactas `.scrim-replay` comprimidas con gzip, búsqueda en la línea de tiempo y una batería de regresión *golden master* exacta byte por byte. |
| **Multijugador autoritativo y operaciones** | Protocolo binario sobre un canal WebSocket fiable acompañado de un canal de datagramas UDP no fiable en escritorio, con tokens de sesión de 48 bits y desafíos de validación de ruta (con respaldo automático a WebSocket), predicción y reconciliación en cliente, compensación de latencia, filtrado estricto de niebla de guerra por cliente en servidor, consola estilo CS, `server.cfg` y `rcon`. |
| **SDK de scripting TypeScript en servidor** | Sandbox WebAssembly QuickJS-NG aislado por script con presupuestos deterministas de CPU contados por interrupciones y límites estrictos de memoria. Crea armas personalizadas, reglas, 64 hooks `before*`/`after*`, widgets de HUD, acciones personalizadas, comportamiento de bots, HTTP asíncrono opcional y persistencia SQLite por script. Los clientes reciben únicamente datos validados, nunca código no confiable. |

---

## Modos de juego y juegos personalizados

Scrim incluye modos tácticos integrados junto con juegos personalizados completos programados sobre el SDK público.

### Modos integrados

| Modo | ID | Mapa predeterminado | Resumen |
| --- | --- | --- | --- |
| **Tutorial** | `tutorial` | `dust-yard` | Curso guiado en solitario de 14 lecciones sobre movimiento, retroceso, granadas, cobertura 2.5D, visión/sonido y equipamiento especial. |
| **Sandbox** | `sandbox` | `dust-valley` | Campo de pruebas abierto de armas combinadas con todo el arsenal, vehículos, emplazamientos fijos, drones cuadricópteros, construcción, objetos Arcana y el panel `F1` de reglas y equipamiento. |
| **Team Deathmatch** | `tdm` | `dust-yard` | Dos equipos compitiendo hasta el límite de bajas o de tiempo (25 bajas / 10 min por defecto) con equipamiento completo de armas combinadas. |
| **Deathmatch** | `dm` | `dust-yard` | Todos contra todos con reaparición dinámica por todo el mapa fuera de la línea de visión enemiga (15 bajas por defecto). |
| **Elimination** | `elimination` | `dust-yard` | Combate por equipos en rondas con una sola vida por ronda (Estándar al mejor de 8 / Corto a 4) — la base de los modos por rondas. |
| **Strike** | `strike` | `dust-strike` | Desactivación competitiva de bomba 5v5 con economía por rondas, zonas y menú de compra, cambio de bando al descanso y sin herramientas de sandbox (`strike-practice` habilita herramientas y dinero ilimitado). |
| **Heist** | `heist` | `depot` | Sigilo nocturno en solitario: un ladrón armado con ganzúa, humo y señuelos sonoros se infiltra en un depósito vigilado por nueve guardias con cajas fuertes rotatorias, detección por luz/ruido y extracción. |
| **Capture the Flag** | `ctf` | `dust-yard` | Asaltos de bandera 4v4 (Estándar a 3 / Rápido / Largo) con rastreo del portador, devolución al contacto y bots especializados por rol. |
| **Nightfall** | `nightfall` | `depot` | Sobrevive del anochecer al amanecer (7 min) mientras los Hollow infectados surgen del grupo; la luz los frena, las bengalas los queman y la oscuridad los cura. |
| **Beacon** | `beacon` | `dust-yard` | Rey de la colina al anochecer sobre un foco luminoso que rota cada 60 s: sostén la luz para puntuar mientras quedas expuesto a larga distancia. |
| **Base War** | `basewar` | `old-town` | Modo comandante cenital: construye generadores y torretas defensivas, despliega hasta 200 unidades por bando en tres carriles, controla plataformas avanzadas, derrumba el escudo del cuartel enemigo o toma el control directo de cualquier unidad aliada. |

### Juegos personalizados programados incluidos

| Juego personalizado | ID | Mapa | Descripción |
| --- | --- | --- | --- |
| **Deadwatch** | `deadwatch` | `quarantine` | Supervivencia infinita para 1–4 jugadores contra oleadas de infectados con armería de 103 ofertas, árbol de 76 talentos, grafo de 24 mejoras, cinco drones escolta y Operativos contratables ([detalles](../../examples/deadwatch/README.md)). |
| **Wildcard** | `wildcard` | `wildcard` | Circuito festivo de eliminación 8v8 que reparte 22 minijuegos distintos en escenarios propios dentro de *The Circuit* — como Frag Factory, Golden Shot, Rocket Rumble, Arms Race, Kingpin y Hot Potato ([detalles](../../examples/wildcard/README.md)). |
| **Shardfall** | `shardfall` | `meridian` | Hero shooter 5v5 por rondas con 10 héroes (Duelista, Iniciador, Controlador, Centinela), tienda de objetos de 3 columnas y objetivo de captura del fragmento, además del campo de pruebas `shardfall-demo` ([detalles](../../examples/shardfall/README.md)). |
| **Doghouse** | `doghouse` | `doghouse` | Arena de eliminación 8v8 para servidor dedicado con 96 celdas de sorteo aleatorio de equipo, conservación de armamento al sobrevivir y objetivo de bomba C4 para Raiders ([detalles](../../examples/doghouse/README.md)). |

### Mapas incluidos

`dust-valley` (192 × 128 m, predeterminado) · `dust-yard` (64 × 48 m) · `dust-strike` (90 × 80 m) · `depot` (128 × 48 m) · `old-town` (208 × 120 m) · `quarantine` (82 × 70 m) · `wildcard` (150 × 201 m) · `meridian` (72 × 48 m) · `doghouse` (63 × 57 m)

---

## Inicio rápido

### Requisitos previos

- **[Bun](https://bun.sh/) `1.4.2`** — fijado estrictamente en `.bun-version` (`tests/toolchain.test.ts` verifica la versión exacta).

### Desarrollo en navegador

```bash
bun install
bun run dev
```

Abre `http://localhost:3000` (o el puerto definido en `PORT` dentro de `.env`) en cualquier navegador de escritorio con WebGL2. La página abre por defecto en el **Menú principal**. Puedes usar parámetros de consulta en la URL para entrar directamente a una partida configurada:

```text
http://localhost:3000/?mode=strike&map=dust-strike&bots=4v5
http://localhost:3000/?mode=tdm&map=dust-yard&bots=3v3&difficulty=hard&weather=rain&time=22
http://localhost:3000/?menu=0                                  # Omitir menú y entrar al sandbox predeterminado
http://localhost:3000/?menu=1                                  # Forzar el menú principal sin importar otras opciones
http://localhost:3000/?join=ws://192.168.1.20:4477&name=Ada    # Unirse directamente a un servidor
```

### Aplicación de escritorio (cliente principal)

La **aplicación de escritorio Electron** (`desktop/`) es el cliente principal. Ejecuta **ANGLE Vulkan** en Windows (compilando shaders en 4–7 s en lugar de varios minutos con Chrome D3D11/FXC, con respaldo automático a D3D11 si un controlador no admite *swapchain* de Vulkan), **ANGLE OpenGL** en Linux y **ANGLE Metal** en macOS, presentando a la tasa de refresco nativa de tu monitor.

```bash
bun run desktop:build             # Compilar juego + servidor + paquete Windows x64 (release/Scrim-win32-x64/)
bun run desktop:install           # Instalar en %USERPROFILE%\Scrim\ con accesos directos (Windows / WSL)
bun run desktop:build:linux       # Empaquetar versión Linux x64 (release/Scrim-linux-x64/Scrim)
bun run desktop:build:demo        # Empaquetar demo Windows (omite el binario de servidor independiente)
bun run desktop:build:demo:linux  # Empaquetar demo Linux
```

> **Consejo:** Inicia la aplicación de escritorio con `--dev` para conectarla a tu servidor local `bun run dev` sobre Vulkan, o pasa `--query=mode=strike&map=dust-strike` para saltar directamente a una partida.

### Servidor dedicado y partidas alojadas

No requiere cuentas ni servidores externos de emparejamiento; los jugadores se conectan directamente mediante la dirección.

- **Alojar desde la app de escritorio:** Abre **Main Menu › Host a game**, elige modo, mapa, tamaño de equipo y puerto (`4477` por defecto), y pulsa **Host**. El menú de pausa (`Esc`) muestra tu dirección compartible con un botón para copiarla al instante. Tus amigos se conectan desde **Main Menu › Join a server**.
- **Ejecutar un servidor dedicado *headless*:**

```bash
bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
bun run server --config=examples/doghouse/server.json
bun run server:build              # Compilar binario independiente: release/server/scrim-server(.exe)
```

Redirige **TCP** (canal fiable WebSocket) y **UDP** (canal de datagramas de escritorio) en el mismo puerto para jugar por internet; si UDP está bloqueado, tanto los clientes de escritorio como los de navegador continúan sin problemas por WebSocket. Los servidores publican estado JSON en vivo en `http://<host>:<port>/status`, admiten `server.cfg`, `SCRIM_ADMIN_TOKEN`, `rcon` y grabación automática de repeticiones comprimidas con gzip. Consulta la guía completa de administración en [server/README.md](../../server/README.md).

---

## Controles esenciales

Todas las teclas pueden reasignarse en **Settings › Controls** (compatible con teclado, ratón y mando).

| Entrada | Acción |
| --- | --- |
| `W A S D` / Ratón | Moverse / Apuntar (la cámara se adelanta hacia el cursor) |
| Clic izquierdo / Clic derecho | Disparar o lanzar granada / Acción secundaria (mira, selector de tiro, silenciador, ataque pesado cuerpo a cuerpo, postura del escudo antidisturbios) |
| `1`–`4`, `6`, `7`, `Q`, Rueda | Primaria, secundaria, cuerpo a cuerpo, granadas, desplegables (minas, carga explosiva, caja de munición, dron), consumibles (venda, botiquín), cambiar arma |
| `R` / `E` / `G` | Recargar / Interactuar (armas, puertas, nidos MG, morteros, vehículos, dron, desactivar bomba) / Soltar objeto |
| `C` / `Shift` | Agacharse tras cobertura baja (silencioso, mayor precisión) / Caminar en silencio |
| `F` / `N` / `X` | Linterna / Gafas de visión nocturna o térmicas / Máscara antigás |
| `Z` o Clic central | Ping táctico y rueda de pings (visible para el equipo y respondido por bots aliados) |
| `B` / `M` / `Tab` / `P` | Menú de compra (Strike, Deadwatch, Shardfall) / Menú de equipo y espectador / Marcador / Zoom del radar |
| `F1` / `` ` `` / `Esc` | Panel sandbox / Consola / Pausa y configuración |

---

## Scripting y juegos personalizados

El **SDK v1.15.0** de Scrim ejecuta TypeScript o JavaScript en el servidor dentro de un entorno aislado **QuickJS-NG WebAssembly**. Los scripts corren de forma determinista dentro del tick de simulación de 64 Hz, se incrustan en los archivos de repetición para una reproducción fiel y jamás envían código ejecutable a los clientes.

```ts
import { command, hook, on, say } from "scrim";

// Intercepta y modifica la jugabilidad antes de aplicarse
hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

// Reacciona a eventos completados de la simulación
on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

// Registra comandos de chat o de consola del operador
command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

Ejecuta cualquier script en un servidor dedicado:

```bash
bun run server --mode=dm --map=dust-yard --script=examples/scripts/gun-game.ts
```

- **Declaraciones TypeScript completas:** [types/scrim.d.ts](../../types/scrim.d.ts)
- **Guías del SDK:** [64 hooks de ciclo de vida y jugabilidad](../../docs/scripting-hooks.md) · [API de acciones, widgets y variantes de contenido](../../docs/scripting-power-api.md) · [Persistencia SQLite por script](../../docs/scripting-sqlite.md) · [HTTP asíncrono desde servidor](../../docs/scripting-http.md) · [Objetivos de bomba y entorno](../../docs/scripting-objectives.md)
- **Ejemplos:** [examples/](../../examples/) — incluye modos completos ([deadwatch](../../examples/deadwatch/), [wildcard](../../examples/wildcard/), [shardfall](../../examples/shardfall/), [doghouse](../../examples/doghouse/)) y scripts iniciales independientes ([examples/scripts/](../../examples/scripts/)).

---

## Arquitectura y mapa del repositorio

```text
scrim/
├── index.ts                  # Punto de entrada HTTP de desarrollo y producción en Bun
├── src/
│   ├── sim/                  # Simulación pura y determinista a 64 Hz (estado, física, LOS 2.5D, modos, bots, interés)
│   ├── core/                 # smath (fdlibm), flujos RNG con semilla, emisor de eventos, entrada y compuertas de build
│   ├── render/               # Renderizador WebGL2 escrito a mano, shaders GLSL, oclusión, iluminación y bloom/ACES
│   ├── audio/                # Motor WebAudio procedural, espacializador HRTF, ecos en paredes y guardián autorreparable
│   ├── client/               # Driver de réplica de solo lectura, sistemas cliente, rig IK, aspectos, predicción y suavizado
│   ├── net/                  # Códec binario de red, compresión delta, canales WebSocket y datagramas UDP
│   ├── server/               # MatchServer autoritativo, proyección de interés, plazas, chat y consola de administración
│   ├── script/               # Sandbox QuickJS-NG WASM, puente host, librería SDK invitada, puentes SQLite y HTTP
│   ├── maps/                 # Registro de mapas basado en datos y generadores procedurales de mapas
│   ├── custom-games/         # Scripts SDK empaquetados para los juegos personalizados incluidos
│   ├── replay/               # Codificador gzip .scrim-replay, validación de cabeceras y búsqueda temporal
│   └── ui/                   # Menú principal, ajustes, consola, HUD, radar, marcador y tiendas
├── server/                   # CLI del servidor dedicado headless, cargador de configuración, RCON y host UDP
├── desktop/                  # Proceso principal Electron, selector/respaldo ANGLE GPU, puente host y empaquetador
├── examples/                 # Código fuente de los juegos personalizados incluidos y scripts de ejemplo
├── types/                    # Declaraciones públicas generadas del SDK de scripting (scrim.d.ts)
├── tools/                    # Empaquetador de producción, CLI de replays, capturador GPU con Playwright y merge gate
├── tests/                    # Suite completa de pruebas + grabaciones golden master exactas byte por byte
└── docs/                     # Contratos de arquitectura, plan de plataforma, docs de scripting y READMEs i18n
```

- **Contratos y especificaciones del motor:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- **Plan de la plataforma y decisiones de diseño:** [docs/plan/README.md](../../docs/plan/README.md)
- **Mapa de referencia del código:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## Pruebas y verificación

| Comando | Propósito |
| --- | --- |
| `bun run check` | Verificación completa: comprobación de tipos + suite completa de pruebas + compilación de producción (`dist/`). |
| `bun run typecheck` | Verificación de TypeScript 7 para el juego, `desktop/` y los ejemplos de juegos personalizados. |
| `bun run test` | Ejecuta toda la suite de pruebas en 8 workers paralelos (~5 s). |
| `bun run test:wire` | Ejecuta la batería completa de integración de protocolo binario y red serializada. |
| `bun run desktop:build:check && bun run desktop:check` | Compila y ejecuta el chequeo de arranque de escritorio (composición GPU, shaders y FPS). |
| `bun run desktop:sound` | Ejecuta un minuto guionizado en silencio en la app de escritorio para medir buses de audio y validar el guardián. |
| `bun run desktop:net` / `bun run desktop:host` | Pruebas de extremo a extremo con múltiples instancias de escritorio en red y alojamiento desde el menú. |
| `bun tools/replay.ts record <file> [mode] [map] [bots] [sec]` | Graba una repetición determinista de partida en modo *headless*. |
| `bun tools/replay.ts check <file>` | Reproduce un archivo `.json` o `.scrim-replay` y verifica cada hash de estado grabado. |
| `bun tools/shot.ts <scenario> <outDir>` | Captura pantallas de verificación renderizadas en GPU con Playwright. |

---

## Contribuciones, seguridad, historial de cambios y licencia

- **Contribuciones:** Consulta [CONTRIBUTING.md](../../CONTRIBUTING.md) para ver el flujo de trabajo, las normas de código y la concesión de licencia de colaborador requerida para enviar *pull requests*.
- **Código de conducta:** La participación se rige por [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md).
- **Seguridad:** Reporta vulnerabilidades de manera responsable siguiendo [SECURITY.md](../../SECURITY.md).
- **Historial de cambios:** Las versiones y novedades destacadas se registran en [CHANGELOG.md](../../CHANGELOG.md).
- **Avisos de terceros:** Las atribuciones de dependencias y fuentes incluidas se detallan en [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).

### Licencia

**Código fuente disponible — Todos los derechos reservados (Source-Available — All Rights Reserved).** Puedes clonar, compilar y ejecutar Scrim localmente para uso personal y no comercial, así como hacer *fork* del repositorio para enviar *pull requests*. La redistribución, el uso comercial, el alojamiento de derivados comerciales o el cambio de marca requieren permiso previo por escrito de `catinrage`. Consulta los términos completos en [LICENSE](../../LICENSE).
