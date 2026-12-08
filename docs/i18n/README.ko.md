<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**서드파티 게임 엔진 없이 TypeScript + Bun과 직접 작성한 WebGL2 및 WebAudio로 처음부터 구축한 현대적 2.5D 탑다운 전술 게임 겸 서버 스크립팅 커스텀 게임 플랫폼.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Download on itch.io](https://img.shields.io/badge/itch.io-Download-fa5c5c?logo=itchdotio&logoColor=white)](https://catinrage.itch.io/scrim)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · **한국어** · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Scrim 메인 메뉴](../../docs/media/main-menu.png)

<p align="center">
  <strong>⬇ <a href="https://catinrage.itch.io/scrim">itch.io에서 다운로드</a></strong>
  &nbsp;·&nbsp;
  <strong>📦 <a href="https://github.com/catinrage/scrim/releases">GitHub Releases</a></strong>
  &nbsp;·&nbsp;
  <strong>▶ <a href="https://www.youtube.com/watch?v=_R-aph8DnRc">게임플레이 티저 보기</a></strong>
</p>

---

## Scrim 소개

Scrim은 클래식 탑다운 슈터의 날카로운 전술적 명료함에 자체 2.5D 렌더링 및 공간 오디오 엔진, 비트 단위 결정론적 시뮬레이션, 그리고 CS2D와 SourceMod의 정신을 잇는 완전한 커스텀 게임 플랫폼을 결합했습니다. 게임 내 인터랙티브 **Tutorial**과 기본 전술 모드(경쟁 폭탄 해체, 야간 잠입부터 64인 Battle Royale까지)를 솔로로 즐기거나, VPS나 계정 없이 친구들을 위해 직접 매치를 호스팅하거나, **Scrim Tools**로 완전히 새로운 커스텀 게임을 제작·배포할 수 있습니다.

솔로, LAN, 데스크톱 호스팅, 전용 서버를 막론하고 모든 매치는 정확히 동일한 서버 권위 아키텍처로 실행됩니다.

---

## 직접 작성한 커스텀 엔진

Unity, Unreal, Godot, Three.js를 쓰지 않습니다. 모든 서브시스템이 TypeScript로 처음부터 작성되었습니다:

| 서브시스템 | 핵심 특징 |
| --- | --- |
| **WebGL2 2.5D 렌더러** | 타일 높이장 레이캐스팅으로 벽을 그리는 오버헤드 원근 카메라, 통합 2.5D 시야 및 앉기 엄폐 규칙(서 있을 때는 0.95 m 엄폐물 너머로 사격하고 앉으면 그 아래로 완전히 엄폐), 실시간 태양광 및 그림자 동적 조명, 동적 날씨(바람·안개·비·폭풍·눈·눈보라)와 주야·달빛 순환, 절차적 SDF 캐릭터 및 재질, 6단계 블룸, ACES 톤 매핑, 충격파 왜곡, 필름 그레인, 자동 WebGL 컨텍스트 손실 복구. |
| **공간 WebAudio 엔진** | 런타임 합성 무기·타격·환경음, 풀링된 HRTF 3D 패닝(방향감 있는 발소리와 음향 단서), 벽면 차폐 및 벽면 에코 탭, 거리 지연 및 공기 감쇠, 동적 날씨/앰비언스 베드, 그리고 비유한 값이나 폭주 필터를 감지해 마스터 체인을 자동 재구축하는 자가 복구 오디오 가드(`src/audio/guard.ts`). |
| **비트 단위 정밀 64 Hz 시뮬레이션** | `Math.random`, `Date`, `performance.now`가 전혀 없는 순수 시드 기반 시뮬레이션. IEEE-754 `fdlibm` 포팅인 `smath`(`src/core/smath.ts`)를 기반으로 Bun/JavaScriptCore와 V8 간 전투 및 물리 결과를 비트 단위로 일치시킵니다. 32 × 32 HPA* 경로 탐색으로 768 × 768 m 월드까지 확장되며, 탐색 가능한 경량 gzip `.scrim-replay` 녹화본과 바이트 단위 골든 마스터 테스트 스위트를 구동합니다. |
| **VPS 없는 멀티플레이어** | 신뢰성 있는 WebSocket 레인 위의 바이너리 와이어 코덱과 데스크톱 비신뢰 UDP 데이터그램 레인(매끄러운 WebSocket 폴백 지원)의 조합, 클라이언트 측 예측 및 보정, 랙 보상, 데스크톱 자동 **UPnP 포트 포워딩**, 무설정 **UDP LAN 탐색**, **재접속 및 좌석 유지**(`mp.seat_hold_s`), **매치 종료 맵/모드 투표**(`sv.map_vote`), CS 스타일 콘솔, `server.cfg`, `rcon`. |

---

## 커스텀 게임 플랫폼 및 크리에이터 스튜디오

Scrim의 **SDK v1.15.0**은 모든 서버를 프로그래밍 가능한 게임 플랫폼으로 탈바꿈시킵니다. 맵, 규칙, 아이템, 셰이더, VFX, 3D 모델, UI, 서버 측 TypeScript 로직을 독립 폴더(`addons/<id>/scrim.json`)에 패키징하면, 서버가 참가 플레이어를 위해 SHA-256으로 검증된 `.scrimpack` 다운로드로 자동 번들링합니다.

- **서버 측 TypeScript 런타임**: 스크립트마다 격리된 **QuickJS-NG WebAssembly** 샌드박스 안에서 64 Hz 틱으로 실행되며, 64종의 `before*`/`after*` 게임플레이 훅, Bot AI API(`bot.*`), 스크립트별 SQLite 영속 저장, 옵트인 비동기 HTTP, 정확한 리플레이 내장을 지원합니다.
- **Scrim Surface & SyncTables**: 포인터 패스스루, `Shift+F8` 토글, 양방향 타입 이벤트(`ui.send` / `ui.on`), 3D 투영(`worldToScreen`), 관심 영역별 **SyncTables**(`tables.set` / `setFor` / `setTeam`)를 지원하는 투명 샌드박스 iframe 안에서 완전한 커스텀 HTML/CSS/TypeScript HUD(`ui/`)를 제작할 수 있습니다.
- **4단계 3D 모딩 파이프라인**:
  1. **분위기, 카메라 및 색보정 (`graphics.*`)**: 매치별·플레이어별 포스트 프로세싱, 안개/태양/환경광 재정의, 카메라 줌/롤/흔들림/플래시.
  2. **커스텀 GLSL 포스트 셰이더 (`shaders/*.frag`)**: 정적 안전성 검증과 `video.custom_shaders` 토글을 갖춘 풀스크린 커스텀 프래그먼트 셰이더.
  3. **커스텀 VFX, 3D 조명, 빔 및 데칼 (`data/vfx.json`, `vfx.*`)**: 다층 파티클/충격파 레시피와 영구 3D 포인트/스포트 조명, 빔, 데칼.
  4. **커스텀 3D SDF 모델 및 아이템 (`data/models.json`, `data/items.json`, `models.*`)**: WebGL2 모델 아틀라스에 동적으로 패킹되는 절차적 3D SDF 무기, 소품, 액터, 건물.
- **Scrim Tools & Scrim Hammer (`--tools`)**: 모든 데스크톱 릴리스에 함께 제공되는 독립형 크리에이터 스튜디오로, 실시간 WebGL2 맵 에디터 **Scrim Hammer**(대칭/미러, 다중 선택 복사/붙여넣기, 조명, 차량), **3D Models** 및 **Custom Items** 에디터, 원클릭 `.scrimpack` 빌더, 나란히 실행하는 **Test Play**를 갖추고 있습니다.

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

- **레퍼런스 쇼케이스:** [examples/packages/prism-showcase](../../examples/packages/prism-showcase/README.md) — Scrim Surface, SyncTables, 4단계 3D 모딩 전체, 커스텀 GLSL 셰이더 3종, 커스텀 3D SDF 무기 3종, 봇 분대 지휘를 시연합니다.
- **SDK 타입 정의:** [types/scrim.d.ts](../../types/scrim.d.ts) · [types/scrim-ui.d.ts](../../types/scrim-ui.d.ts)
- **가이드:** [64개 훅](../../docs/scripting-hooks.md) · [액션, 위젯 및 콘텐츠 API](../../docs/scripting-power-api.md) · [SQLite 영속성](../../docs/scripting-sqlite.md) · [비동기 HTTP](../../docs/scripting-http.md) · [목표 시스템](../../docs/scripting-objectives.md) · [예제 모음](../../examples/)

---

## 설계 단계부터 내장된 보안 및 공정 플레이

보안과 경쟁의 공정성은 나중에 덧붙이는 대신 엔진 아키텍처 자체에 내장되어 있습니다:

- **구조적 안티 월핵 및 공정한 16:9 프레이밍**: 모든 매치는 클라이언트별 엄격한 전장의 안개 관심 필터링(`src/sim/field-groups.ts`, `src/sim/interest/`)을 적용하는 권위 `MatchServer`에서 실행됩니다. 숨겨진 적, 서버 전용 상태, 봇 사고 과정은 직렬화 전에 제거되어 서버 밖으로 절대 나가지 않으며, 클라이언트 코드는 엄격히 타입이 지정된 읽기 전용 레플리카만 읽습니다. 모든 모니터 화면비(`4:3`, `16:10`, `16:9`, `21:9`, `32:9`)에서 **Settings › Video › Display › Viewport**가 정확히 동일한 16:9 전투 시야선과 매치 줌 상한을 강제하며, 여분 가장자리에 어두운 정적 지형을 부드럽게 페더링해 채우거나(**Fog-masked fill**, 기본값) 매트 바로 프레이밍(**Fit 16:9**)하면서 모든 동적 엔티티, 데칼, 조명, 충격파, 풀밭 흔적, 열화상 열원을 16:9 내부에 완전히 봉인합니다.
- **데이터 전용 클라이언트 및 샌드박스 모딩**: 모드 서버에 접속하더라도 신뢰할 수 없는 네이티브 코드나 서버 스크립트를 다운로드하거나 실행하지 않습니다. 서버 스크립트는 인터럽트 카운트와 메모리 한도가 적용된 QuickJS-NG WebAssembly 샌드박스 내부에서 실행됩니다. 커스텀 **Scrim Surface** UI는 네트워크와 호스트 접근이 완전히 차단된 엄격한 CSP `<iframe>`(`sandbox="allow-scripts"`, `connect-src 'none'`)에서 실행되며, 커스텀 GLSL 포스트 셰이더는 정적 안전성 검증기(`while` 루프 금지, 반복 및 텍스처 샘플링 횟수 제한)와 런타임 GPU 워치독을 통과합니다.
- **클라이언트 설치 무결성, 검증된 자동 업데이트 및 `sv.pure`**: 패키징된 Electron 데스크톱 빌드는 네이티브 **FuseV1 강화**(`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, `RunAsNode`·`NODE_OPTIONS`·`--inspect` 비활성화)를 활성화하고, 시작 시 `resources/integrity.json`의 SHA-256 다이제스트를 검증하며, 원클릭 **GitHub Releases 자동 업데이트**(엄격한 HTTPS 호스트 허용 목록, `SHA256SUMS.txt` 검증, 스테이징 무결성 검사, 롤백 안전한 교체; 독립 서버도 `scrim-server --check-update` / `--update`로 동일하게 지원)를 제공합니다. 서버 운영자는 `sv.pure` / `sv.pure_hash`(`--pure`, `--pure-hash`)로 접속 단계에서 변조되지 않은 클라이언트만 허용할 수 있습니다.
- **강화된 네트워킹 및 텔레메트리 제로**: UDP 데이터그램 레인은 48비트 세션 토큰과 피어 경로 검증 챌린지를 사용하며, 바이너리 언패커와 랙 보상 `rewindCap`에는 엄격한 상한이 적용되고 `RconGuard`가 인증 시도를 속도 제한합니다. Scrim은 **어떠한 텔레메트리도 수집하지 않으며**, 선택적 진단 정보는 자격 증명/토큰을 자동 마스킹한 상태로 **Settings › Game › Export bug report**를 통해 오직 로컬로만 내보냅니다.

---

## 빠른 시작

### 다운로드 및 플레이 (데스크톱 앱 — 주 클라이언트)

[itch.io](https://catinrage.itch.io/scrim) 또는 [GitHub Releases](https://github.com/catinrage/scrim/releases)에서 사전 빌드된 **Windows x64** 및 **Linux x64** 패키지(**Scrim**, **Scrim Tools**, 독립형 **scrim-server** 포함)를 다운로드하세요.

Electron 데스크톱 앱은 Windows에서 **ANGLE Vulkan**(수 초 만에 셰이더를 컴파일하며 드라이버 오류 시 D3D11로 자동 폴백), Linux에서 **ANGLE OpenGL**, macOS에서 **ANGLE Metal**로 실행됩니다.

- **친구들을 위해 호스팅:** **Main Menu › Host a game**을 열고 원하는 모드나 커스텀 패키지를 선택한 뒤 **Host**를 클릭하세요. 데스크톱 호스팅은 **UPnP 자동 포트 포워딩**을 시도하며 일시정지 메뉴(`Esc`)에 공유 가능한 LAN/공인 주소를 표시합니다. 친구는 **Join a server** 또는 실시간 **Local network** 목록으로 접속할 수 있습니다.
- **Scrim Tools 실행:** `Scrim-Tools.cmd`(Windows), `./Scrim-Tools`(Linux)를 실행하거나 `--tools` 옵션을 전달하세요.

### 소스에서 빌드 및 개발

정확히 **[Bun](https://bun.sh/) `1.4.2`** 버전이 필요합니다(`.bun-version`에 고정되어 있으며 `tests/toolchain.test.ts`로 검증됩니다).

```bash
bun install
bun run dev                  # 로컬 브라우저 개발 서버 (http://localhost:3000)
bun run desktop:build        # 게임 + 서버 + Windows x64 패키지 빌드 (release/Scrim-win32-x64/)
bun run desktop:install      # %USERPROFILE%\Scrim\ 설치 및 Scrim·Scrim Tools 바로가기 생성
bun run desktop:build:linux  # Linux x64 패키지 빌드 (release/Scrim-linux-x64/Scrim)
```

### 헤드리스 전용 서버

```bash
bun run server --port=4477 --mode=tdm --map=harbor --bots=5v5
bun run server --addon=examples/packages/prism-showcase --port=4477
bun run server:build         # 독립 실행 바이너리 컴파일: release/server/scrim-server(.exe)
```

인터넷 플레이를 위해 동일 포트의 **TCP**(WebSocket)와 **UDP**(데스크톱 데이터그램)를 포트 포워딩하세요. 독립 바이너리는 `scrim-server --version`, `--check-update`, SHA-256 검증 기반 `--update`를 지원합니다. `server.cfg`, `rcon`, `sv.pure` 및 콘솔 명령은 [server/README.md](../../server/README.md)를 참고하세요.

---

## 아키텍처 및 저장소 지도

```text
scrim/
├── index.ts                  # Bun 개발 및 프로덕션 정적 HTTP 진입점
├── src/
│   ├── sim/                  # 순수 결정론적 64 Hz 시뮬레이션 (물리, 2.5D LOS, 모드, 봇, 관심 관리)
│   ├── core/                 # smath (fdlibm), 시드 RNG 스트림, 이벤트, 무결성 매니페스트, 빌드 게이트
│   ├── render/               # 직접 작성한 WebGL2 렌더러, GLSL 셰이더, 조명, 블룸/ACES, 커스텀 VFX/모델
│   ├── audio/                # 절차적 WebAudio 엔진, HRTF 공간화, 벽면 에코, 자가 복구 가드
│   ├── client/               # 읽기 전용 레플리카 드라이버, IK 리그, 외형, 예측 및 스무딩, 데스크톱 브리지
│   ├── net/                  # 바이너리 와이어 코덱, 델타 압축, WebSocket 및 UDP 데이터그램 레인
│   ├── server/               # 권위 MatchServer, 관심 투영, 좌석 관리, 채팅, 관리자 콘솔
│   ├── script/               # QuickJS-NG WASM 샌드박스, 호스트 브리지, 게스트 SDK, SQLite 및 HTTP 브리지
│   ├── packages/             # .scrimpack 번들러, SHA-256 검증기, Surface UI 및 커스텀 에셋 검증
│   ├── maps/                 # 데이터 기반 맵 레지스트리 및 절차적 맵 빌더
│   ├── replay/               # .scrim-replay gzip 테이프 인코더, 헤더 검증 및 탐색
│   ├── editor/ & tools-app/  # Scrim Hammer 실시간 WebGL2 맵 에디터 및 Scrim Tools 스튜디오 UI
│   └── ui/                   # 메인 메뉴 셸, 설정, 콘솔, HUD, 레이더, 점수판, Surface iframe 호스트
├── server/                   # 헤드리스 전용 서버 CLI, 설정 로더, RCON 및 UDP 호스트
├── desktop/                  # Electron 메인 프로세스, FuseV1, 무결성 검사, 자동 업데이터, UPnP, 버그 리포트 내보내기, 패키저
├── examples/                 # 레퍼런스 애드온 패키지 (prism-showcase, arena-duel), 커스텀 게임 및 스크립트
├── types/                    # 공개 TypeScript SDK 선언 파일 (scrim.d.ts, scrim-ui.d.ts)
├── tools/                    # 프로덕션 번들러, 릴리스 CLI, 리플레이 CLI, Playwright GPU 샷 하네스
├── tests/                    # 자동화 테스트 스위트 + 바이트 단위 골든 마스터 회귀 녹화본
└── docs/                     # 아키텍처 계약, 플랫폼 계획, 릴리스 체크리스트, 스크립팅 가이드
```

- **계약 및 사양:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) · **플랫폼 계획:** [docs/plan/README.md](../../docs/plan/README.md) · **코드베이스 지도:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## 테스트 및 검증

| 명령 | 목적 |
| --- | --- |
| `bun run check` | 전체 그린 게이트: 타입 체크 + 전체 테스트 스위트 + 프로덕션 번들(`dist/`). |
| `bun run typecheck` | 게임 본체, `desktop/`, 기본 탑재 커스텀 게임 예제 전체에 대한 TypeScript 7 검사. |
| `bun run test` | 8개 병렬 워커로 전체 테스트 스위트 실행(약 5초). |
| `bun run test:wire` | 직렬화된 와이어 프로토콜 및 네트워킹 통합 테스트 실행. |
| `bun run desktop:build:check && bun run desktop:check` | 데스크톱 앱 빌드 및 부팅 테스트(GPU 합성, 셰이더, 네이티브 FPS 검증). |
| `bun run desktop:sound` | 데스크톱 앱에서 음소거 상태로 1분간 스크립트 시나리오를 실행해 오디오 버스를 계측하고 오디오 가드를 검증. |
| `bun run desktop:net` / `bun run desktop:host` | 멀티 앱 네트워크 플레이 및 앱 내 호스팅/접속 E2E 검증. |
| `bun tools/replay.ts record/check <file>` | 결정론적 매치 리플레이 녹화 또는 바이트 단위 검증. |
| `bun tools/shot.ts <scenario> <outDir>` | Playwright로 GPU 렌더링 검증 스크린샷 촬영. |

---

## 기여, 릴리스, 보안 및 라이선스

- **기여:** 작업 흐름 가이드, 엔지니어링 불변 규칙 및 기여자 라이선스 부여 조건은 [CONTRIBUTING.md](../../CONTRIBUTING.md)를 참고하세요.
- **릴리스 및 버저닝:** 4단계(`MAJOR.MINOR.PATCH.HOTFIX`) 버전 규칙은 [docs/VERSIONING.md](../../docs/VERSIONING.md)를, 태그 전 검증 및 배포 체크리스트는 [docs/RELEASE-CHECKLIST.md](../../docs/RELEASE-CHECKLIST.md)를 참고하세요.
- **변경 이력:** 릴리스 기록은 [CHANGELOG.md](../../CHANGELOG.md)에서 관리합니다.
- **보안:** 취약점은 [SECURITY.md](../../SECURITY.md)에 따라 비공개로 제보해 주세요.
- **행동 강령 및 고지:** [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md) · [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)

### 라이선스

**소스 공개 — 모든 권리 보유 (Source-Available — All Rights Reserved).** 개인적·비상업적 목적을 위해 로컬에서 Scrim을 복제, 빌드 및 실행하고 Pull Request 제출을 위해 저장소를 포크할 수 있습니다. 재배포, 상업적 이용, 상업적 파생 서비스 호스팅 또는 리브랜딩에는 `catinrage`의 사전 서면 허가가 필요합니다. 전체 조건은 [LICENSE](../../LICENSE)를 참조하세요.
