<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**서드파티 게임 엔진 없이 TypeScript + Bun과 직접 작성한 WebGL2 및 WebAudio로 처음부터 구축한 현대적 2.5D 탑다운 전술 슈터 겸 서버 스크립팅 게임 플랫폼.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · **한국어** · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Scrim 메인 메뉴](../../docs/media/main-menu.png)

---

## 왜 Scrim인가

Scrim은 클래식 탑다운 슈터의 명료한 전술 감각에 자체 2.5D 렌더링 파이프라인, 공간 오디오 합성, 비트 단위 결정론적 시뮬레이션, 그리고 샌드박스화된 서버 사이드 스크립팅 SDK를 결합합니다. 솔로 플레이, LAN, 전용 서버를 막론하고 모든 매치가 동일한 서버 권위 아키텍처 위에서 실행됩니다.

| 핵심 축 | Scrim이 제공하는 기술 |
| --- | --- |
| **직접 작성한 WebGL2 2.5D 엔진** | 타일 높이장 레이캐스팅으로 벽을 그리는 오버헤드 원근 카메라, 통합 2.5D 시야·엄폐·앉기 규칙(서 있을 때는 0.95 m 낮은 엄폐물 너머로 사격하고 앉으면 그 아래로 완전히 엄폐), 실시간 태양광 및 그림자 동적 조명, 동적 날씨(바람·안개·비·폭풍·눈·눈보라)와 주야·달빛 순환, 절차적 SDF 캐릭터와 재질, 6단계 블룸, ACES 톤 매핑, 충격파 왜곡, 필름 그레인, 자동 WebGL 컨텍스트 손실 복구. |
| **직접 작성한 WebAudio 공간 음향 엔진** | 런타임 합성 총성·타격음·환경음, 풀링된 HRTF 3D 패닝(방향감 있는 발소리와 공간 신호), 벽면 음향 차폐 및 반사 에코 탭, 거리 지연과 공기 감쇠, 동적 날씨/앰비언스 베드, 그리고 비유한 값(`NaN`)이나 폭주 필터를 감지해 마스터 체인을 자동 재구축하는 자가 복구 오디오 가드(`src/audio/guard.ts`). |
| **비트 단위 정밀 64 Hz 시뮬레이션** | `Math.random`, `Date`, `performance.now`를 일절 배제한 순수 시드 기반 시뮬레이션. IEEE-754 `fdlibm` 포팅인 `smath`(`src/core/smath.ts`)로 Bun/JavaScriptCore와 V8 간 물리·전투 결과를 비트 단위로 일치시킵니다. 타임라인 탐색이 가능한 경량 gzip `.scrim-replay` 리플레이와 바이트 단위 골든 마스터 회귀 테스트를 지원합니다. |
| **서버 권위 멀티플레이어 및 운영** | 신뢰성 있는 WebSocket 레인의 바이너리 프로토콜에 더해, 데스크톱용 비신뢰 UDP 데이터그램 레인(48비트 세션 토큰 및 경로 검증 챌린지, UDP 차단 시 WebSocket 자동 폴백)을 병행합니다. 클라이언트 측 예측 및 보정, 랙 보상, 서버 측 클라이언트별 전장의 안개 관심 필터링, CS 스타일 서버 콘솔, `server.cfg`, `rcon`을 제공합니다. |
| **서버 사이드 TypeScript SDK** | 스크립트마다 격리된 QuickJS-NG WebAssembly 샌드박스를 구동하며 결정론적 인터럽트 카운트 CPU 예산과 엄격한 메모리 한도를 적용합니다. 커스텀 무기, 규칙, 64종의 `before*`/`after*` 훅, HUD 위젯, 커스텀 액션, 봇 로직, 옵트인 비동기 HTTP, 스크립트별 SQLite 영속 저장을 구현할 수 있습니다. 클라이언트에는 검증된 데이터만 전달되며 신뢰할 수 없는 코드는 전송되지 않습니다. |

---

## 게임 모드 및 커스텀 게임

Scrim은 기본 내장 전술 모드와 공개 SDK로 제작된 완성형 스크립트 커스텀 게임을 함께 제공합니다.

### 기본 내장 모드

| 모드 | ID | 기본 맵 | 요약 |
| --- | --- | --- | --- |
| **Tutorial** | `tutorial` | `dust-yard` | 이동, 반동, 수류탄, 2.5D 엄폐, 시야/사운드 및 특수 장비를 단계별로 익히는 14개 레슨 솔로 과정. |
| **Sandbox** | `sandbox` | `dust-valley` | 모든 무기, 차량, 거치 화기, 쿼드콥터 드론, 건설, Arcana 아이템과 `F1` 규칙/지급 패널이 열린 제병협동 놀이터. |
| **Team Deathmatch** | `tdm` | `dust-yard` | 처치 수 또는 제한 시간(기본 25킬 / 10분)을 두고 겨루는 팀 대항전. |
| **Deathmatch** | `dm` | `dust-yard` | 적 시야를 피해 맵 전역에서 동적으로 부활하는 개인 난투전(기본 15킬 선취). |
| **Elimination** | `elimination` | `dust-yard` | 라운드당 1회 목숨으로 진행되는 라운드제 팀전(표준 8승 / 단축 4승) — 모든 라운드 모드의 기반. |
| **Strike** | `strike` | `dust-strike` | 라운드 경제, 구매 구역, 구매 메뉴, 전반/후반 진영 교체, 샌드박스 도구 비활성화가 적용된 5v5 경쟁 폭파 모드(`strike-practice`에서는 도구와 무제한 자금 지원). |
| **Heist** | `heist` | `depot` | 솔로 야간 잠입: 락픽, 연막탄, 소음기만 지닌 도둑이 9명의 경비가 순찰하는 창고에 잠입해 매번 바뀌는 금고를 열고 빛과 소리를 피해 탈출. |
| **Capture the Flag** | `ctf` | `dust-yard` | 4v4 깃발 뺏기(표준 3점 / 빠른 게임 / 장기전). 운반자 추적, 접촉 회수, 역할 인식 봇 AI 지원. |
| **Nightfall** | `nightfall` | `depot` | 황혼에서 새벽까지(7분) 생존하는 감염 모드. 생존자 중 Hollow가 깨어나며 빛은 그들을 둔화시키고, 조명탄은 화상을 입히고, 어둠은 회복시킵니다. |
| **Beacon** | `beacon` | `dust-yard` | 황혼 속 60초마다 이동하는 강렬한 비컨 빛 영역을 점령하는 거점전. 빛 안에 있으면 점수를 얻지만 먼 거리에서도 위치가 노출됩니다. |
| **Base War** | `basewar` | `old-town` | 탑다운 지휘관 모드: 스포너와 방어 포탑을 건설하고 진영당 최대 200유닛을 3개 라인으로 진격시키며, 전방 패드를 점령해 적 HQ 보호막을 파괴하거나 아군 유닛에 직접 빙의해 전투합니다. |

### 기본 탑재 스크립트 커스텀 게임

| 커스텀 게임 | ID | 맵 | 개요 |
| --- | --- | --- | --- |
| **Deadwatch** | `deadwatch` | `quarantine` | 1~4인 무한 감염체 웨이브 생존 모드. 103종 무기고 품목, 76노드 특성 트리, 24모듈 업그레이드 그래프, 5종 호위 드론, 고용 가능한 오퍼레이티브 지원([자세히](../../examples/deadwatch/README.md)). |
| **Wildcard** | `wildcard` | `wildcard` | *The Circuit* 전용 스테이지에서 매 라운드 22종의 미니게임(Frag Factory, Golden Shot, Rocket Rumble, Arms Race, Kingpin, Hot Potato 등)이 배정되는 8v8 파티 섬멸 서킷([자세히](../../examples/wildcard/README.md)). |
| **Shardfall** | `shardfall` | `meridian` | 10명의 영웅(Duelist, Initiator, Controller, Sentinel), 3열 아이템 상점, 샤드 점령 목표를 갖춘 5v5 라운드제 히어로 슈터 및 연습장 `shardfall-demo`([자세히](../../examples/shardfall/README.md)). |
| **Doghouse** | `doghouse` | `doghouse` | 96개 랜덤 장비 추첨 셀, 생존자 로드아웃 이월, Raiders C4 폭파 목표를 갖춘 8v8 전용 서버 섬멸 아레나([자세히](../../examples/doghouse/README.md)). |

### 기본 탑재 맵

`dust-valley` (192 × 128 m, 기본) · `dust-yard` (64 × 48 m) · `dust-strike` (90 × 80 m) · `depot` (128 × 48 m) · `old-town` (208 × 120 m) · `quarantine` (82 × 70 m) · `wildcard` (150 × 201 m) · `meridian` (72 × 48 m) · `doghouse` (63 × 57 m)

---

## 빠른 시작

### 사전 요구 사항

- **[Bun](https://bun.sh/) `1.4.2`** — `.bun-version`에 정확히 고정되어 있습니다(`tests/toolchain.test.ts`가 정확한 버전을 검증합니다).

### 브라우저 개발 실행

```bash
bun install
bun run dev
```

WebGL2를 지원하는 데스크톱 브라우저에서 `http://localhost:3000`(또는 `.env`의 `PORT`)을 여세요. 기본으로 **메인 메뉴**가 열리며, URL 쿼리 파라미터를 전달해 설정된 매치로 바로 진입할 수 있습니다:

```text
http://localhost:3000/?mode=strike&map=dust-strike&bots=4v5
http://localhost:3000/?mode=tdm&map=dust-yard&bots=3v3&difficulty=hard&weather=rain&time=22
http://localhost:3000/?menu=0                                  # 메뉴를 건너뛰고 기본 샌드박스 매치 시작
http://localhost:3000/?menu=1                                  # 다른 옵션과 무관하게 메인 메뉴 강제 표시
http://localhost:3000/?join=ws://192.168.1.20:4477&name=Ada    # 서버에 직접 접속
```

### 데스크톱 앱 (기본 클라이언트)

**Electron 데스크톱 앱**(`desktop/`)이 주 클라이언트입니다. Windows에서는 **ANGLE Vulkan**(Chrome D3D11/FXC에서 몇 분씩 걸리는 셰이더 컴파일을 4~7초로 단축하며, 드라이버가 Vulkan 스왑체인을 지원하지 않으면 자동으로 D3D11로 폴백), Linux에서는 **ANGLE OpenGL**, macOS에서는 **ANGLE Metal**로 구동되며 모니터의 네이티브 주사율로 출력합니다.

```bash
bun run desktop:build             # 게임 + 서버 빌드 및 Windows x64 패키징 (release/Scrim-win32-x64/)
bun run desktop:install           # %USERPROFILE%\Scrim\ 설치 및 바탕화면 바로가기 생성 (Windows / WSL)
bun run desktop:build:linux       # Linux x64 릴리스 패키징 (release/Scrim-linux-x64/Scrim)
bun run desktop:build:demo        # Windows 데모 빌드 패키징 (독립 서버 바이너리 제외)
bun run desktop:build:demo:linux  # Linux 데모 빌드 패키징
```

> **팁:** 데스크톱 앱을 `--dev` 옵션으로 실행하면 Vulkan 환경에서 로컬 `bun run dev` 서버에 실시간 연결할 수 있으며, `--query=mode=strike&map=dust-strike`로 원하는 매치에 곧장 진입할 수 있습니다.

### 전용 서버 및 호스팅

계정이나 외부 매치메이킹 서버가 필요 없으며, 주소만으로 직접 접속합니다.

- **데스크톱 앱에서 호스팅:** **Main Menu › Host a game**에서 모드, 맵, 팀 인원, 포트(기본 `4477`)를 선택하고 **Host**를 누르세요. 일시정지 메뉴(`Esc`)에 원클릭 복사 버튼과 함께 공유 주소가 표시되며, 친구는 **Main Menu › Join a server**로 참여합니다.
- **헤드리스 전용 서버 실행:**

```bash
bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
bun run server --config=examples/doghouse/server.json
bun run server:build              # 독립 실행 바이너리 빌드: release/server/scrim-server(.exe)
```

인터넷 플레이 시 동일 포트의 **TCP**(WebSocket 신뢰 레인)와 **UDP**(데스크톱 데이터그램 레인)를 포트포워딩하세요. UDP가 막혀 있더라도 데스크톱과 브라우저 클라이언트 모두 WebSocket으로 매끄럽게 폴백합니다. 서버는 `http://<host>:<port>/status`에서 실시간 JSON 상태를 제공하며 `server.cfg`, `SCRIM_ADMIN_TOKEN`, `rcon`, 자동 gzip 리플레이 녹화를 지원합니다. 자세한 운영 문서는 [server/README.md](../../server/README.md)를 참고하세요.

---

## 핵심 조작법

모든 키 바인딩은 **Settings › Controls**에서 자유롭게 변경할 수 있습니다(키보드, 마우스, 게임패드 지원).

| 입력 | 동작 |
| --- | --- |
| `W A S D` / 마우스 | 이동 / 조준 (카메라가 커서 방향으로 앞을 비춤) |
| 좌클릭 / 우클릭 | 사격 또는 수류탄 투척 / 보조 기능 (조준경, 사격 모드, 소음기, 근접 강공격, 진압 방패 자세 전환) |
| `1`–`4`, `6`, `7`, `Q`, 휠 | 주무기, 보조무기, 근접무기, 투척물, 설치 장비(지뢰·폭약·탄약 상자·드론), 소모품(붕대·구급상자), 무기 전환 |
| `R` / `E` / `G` | 재장전 / 상호작용 (무기·문·기관총 진지·박격포·차량·드론·폭탄 해체) / 아이템 버리기 |
| `C` / `Shift` | 낮은 엄폐물 뒤에 앉기 (무소음, 높은 명중률) / 조용히 걷기 |
| `F` / `N` / `X` | 손전등 / 야간 투시경 또는 열화상 고글 / 방독면 |
| `Z` 또는 휠 클릭 | 전술 핑 및 핑 휠 (아군 공유 및 아군 봇 응답) |
| `B` / `M` / `Tab` / `P` | 구매 메뉴 (Strike, Deadwatch, Shardfall) / 팀 및 관전 메뉴 / 점수판 / 레이더 확대·축소 |
| `F1` / `` ` `` / `Esc` | 샌드박스 패널 / 콘솔 / 일시정지 및 설정 |

---

## 스크립팅 및 커스텀 게임

Scrim **SDK v1.15.0**은 격리된 **QuickJS-NG WebAssembly** 런타임 안에서 서버 사이드 TypeScript 또는 JavaScript를 실행합니다. 스크립트는 64 Hz 시뮬레이션 틱 내부에서 결정론적으로 동작하며 정확한 재생을 위해 리플레이 파일에 직접 내장되고, 클라이언트에는 실행 코드가 전송되지 않습니다.

```ts
import { command, hook, on, say } from "scrim";

// 피해가 확정되기 전에 가로채어 수정
hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

// 완료된 시뮬레이션 이벤트에 반응
on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

// 채팅 또는 운영자 콘솔 명령 등록
command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

전용 서버에서 스크립트 실행:

```bash
bun run server --mode=dm --map=dust-yard --script=examples/scripts/gun-game.ts
```

- **전체 TypeScript 타입 정의:** [types/scrim.d.ts](../../types/scrim.d.ts)
- **SDK 가이드:** [64개 라이프사이클 및 게임플레이 훅](../../docs/scripting-hooks.md) · [액션·위젯·콘텐츠 변형 API](../../docs/scripting-power-api.md) · [스크립트별 SQLite 영속 저장](../../docs/scripting-sqlite.md) · [비동기 서버 HTTP](../../docs/scripting-http.md) · [폭탄 및 환경 목표](../../docs/scripting-objectives.md)
- **예제 모음:** [examples/](../../examples/) — 완성형 모드([deadwatch](../../examples/deadwatch/), [wildcard](../../examples/wildcard/), [shardfall](../../examples/shardfall/), [doghouse](../../examples/doghouse/)) 및 단독 스타터 스크립트([examples/scripts/](../../examples/scripts/)).

---

## 아키텍처 및 저장소 구조

```text
scrim/
├── index.ts                  # Bun 개발 및 프로덕션 정적 HTTP 진입점
├── src/
│   ├── sim/                  # 순수 결정론적 64 Hz 시뮬레이션 (상태, 물리, 2.5D 시야, 모드, 봇, 관심 관리)
│   ├── core/                 # smath (fdlibm), 시드 RNG 스트림, 이벤트 버스, 입력, 빌드 게이트
│   ├── render/               # 직접 작성한 WebGL2 렌더러, GLSL 셰이더, 차폐, 조명, 블룸/ACES
│   ├── audio/                # 절차적 WebAudio 엔진, HRTF 공간화, 벽면 에코, 자가 복구 가드
│   ├── client/               # 읽기 전용 레플리카 드라이버, 클라이언트 시스템, IK 리그, 외형, 예측/보간
│   ├── net/                  # 바이너리 와이어 코덱, 델타 압축, WebSocket 및 UDP 데이터그램 레인
│   ├── server/               # 권위 MatchServer, 관심 투영, 좌석 배정, 채팅, 관리자 콘솔
│   ├── script/               # QuickJS-NG WASM 샌드박스, 호스트 브리지, 게스트 SDK, SQLite 및 HTTP 브리지
│   ├── maps/                 # 데이터 기반 맵 레지스트리 및 절차적 맵 빌더
│   ├── custom-games/         # 기본 탑재 커스텀 게임용 번들 SDK 스크립트
│   ├── replay/               # .scrim-replay gzip 테이프 인코더, 헤더 검증 및 탐색
│   └── ui/                   # 메인 메뉴 셸, 설정, 콘솔, HUD, 레이더, 점수판, 상점 UI
├── server/                   # 헤드리스 전용 서버 CLI, 설정 로더, RCON 및 UDP 호스트
├── desktop/                  # Electron 메인 프로세스, ANGLE GPU 선택/폴백, 호스트 브리지, 패키저
├── examples/                 # 기본 탑재 커스텀 게임 소스 및 스타터 스크립트
├── types/                    # 생성된 공개 스크립팅 SDK 선언 파일 (scrim.d.ts)
├── tools/                    # 프로덕션 번들러, 리플레이 CLI, Playwright GPU 스크린샷 하네스, 병합 게이트
├── tests/                    # 전체 테스트 스위트 + 바이트 단위 골든 마스터 회귀 녹화본
└── docs/                     # 아키텍처 계약, 플랫폼 계획, 스크립팅 문서, 다국어 README
```

- **계약 및 엔진 사양:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- **플랫폼 계획 및 설계 결정:** [docs/plan/README.md](../../docs/plan/README.md)
- **코드베이스 참조 지도:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## 테스트 및 검증

| 명령 | 목적 |
| --- | --- |
| `bun run check` | 전체 통과 검증: 타입 체크 + 전체 테스트 스위트 + 프로덕션 번들(`dist/`). |
| `bun run typecheck` | 게임 본체, `desktop/`, 커스텀 게임 예제 전체에 대한 TypeScript 7 타입 검사. |
| `bun run test` | 8개 병렬 워커로 전체 테스트 스위트 실행(약 5초). |
| `bun run test:wire` | 직렬화된 와이어 프로토콜 및 네트워킹 통합 테스트 전체 실행. |
| `bun run desktop:build:check && bun run desktop:check` | 데스크톱 앱 빌드 및 부팅 점검(GPU 합성, 셰이더, FPS 검증). |
| `bun run desktop:sound` | 데스크톱 앱에서 음소거 상태로 1분간 스크립트 시나리오를 재생해 오디오 버스와 가드 검증. |
| `bun run desktop:net` / `bun run desktop:host` | 멀티 앱 실시간 네트워크 플레이 및 앱 내 호스팅/접속 E2E 검증. |
| `bun tools/replay.ts record <file> [mode] [map] [bots] [sec]` | 헤드리스 결정론적 매치 리플레이 녹화. |
| `bun tools/replay.ts check <file>` | `.json` 또는 `.scrim-replay` 파일을 재생하고 기록된 모든 상태 해시 검증. |
| `bun tools/shot.ts <scenario> <outDir>` | Playwright 샷 하네스를 통해 GPU 렌더링 검증 스크린샷 촬영. |

---

## 기여, 보안, 변경 이력 및 라이선스

- **기여 안내:** 작업 흐름, 코딩 표준 및 Pull Request 제출에 필요한 기여자 라이선스 부여 조건은 [CONTRIBUTING.md](../../CONTRIBUTING.md)를 확인하세요.
- **행동 강령:** 커뮤니티 참여는 [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md)를 따릅니다.
- **보안:** 취약점은 [SECURITY.md](../../SECURITY.md) 절차에 따라 책임감 있게 제보해 주세요.
- **변경 이력:** 릴리스 기록과 주요 변경 사항은 [CHANGELOG.md](../../CHANGELOG.md)에 정리되어 있습니다.
- **서드파티 고지:** 포함된 종속성과 폰트의 저작권 표기는 [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)에 수록되어 있습니다.

### 라이선스

**소스 공개 — 모든 권리 보유 (Source-Available — All Rights Reserved).** 개인적·비상업적 목적을 위해 로컬에서 Scrim을 복제, 빌드 및 실행하고 Pull Request 제출을 위해 저장소를 포크할 수 있습니다. 재배포, 상업적 이용, 상업적 파생 서비스 호스팅 또는 리브랜딩에는 `catinrage`의 사전 서면 허가가 필요합니다. 전체 조항은 [LICENSE](../../LICENSE)를 참조하세요.
