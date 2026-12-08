<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**一款基于 TypeScript + Bun 从零打造的现代 2.5D 俯视角战术游戏及服务端可脚本化自定义游戏平台——内置手写 WebGL2 与 WebAudio，不依赖任何第三方游戏引擎。**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Download on itch.io](https://img.shields.io/badge/itch.io-Download-fa5c5c?logo=itchdotio&logoColor=white)](https://catinrage.itch.io/scrim)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · **简体中文** · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Scrim 主菜单](../../docs/media/main-menu.png)

<p align="center">
  <strong>⬇ <a href="https://catinrage.itch.io/scrim">在 itch.io 下载</a></strong>
  &nbsp;·&nbsp;
  <strong>📦 <a href="https://github.com/catinrage/scrim/releases">GitHub Releases</a></strong>
  &nbsp;·&nbsp;
  <strong>▶ <a href="https://www.youtube.com/watch?v=_R-aph8DnRc">观看实机预告片</a></strong>
</p>

---

## 什么是 Scrim

Scrim 将经典俯视角射击游戏利落的战术清晰度，与自研 2.5D 渲染和空间音频引擎、逐比特精确的确定性仿真系统，以及承袭 CS2D 与 SourceMod 精神的完整自定义游戏平台融为一体。你可以单人体验游戏内交互式 **Tutorial** 与内置战术模式——从竞技炸弹拆防、夜间潜行到 64 人大逃杀（Battle Royale）——无需 VPS 或账号即可直接为好友建房联机，也可以借助 **Scrim Tools** 开发并发布全新的自定义游戏。

无论是单人游玩、局域网、桌面端建房还是独立服务器，每一场对局都运行在完全相同的权威服务端架构之上。

---

## 手写自研引擎

没有 Unity、Unreal、Godot 或 Three.js。每一个子系统均使用 TypeScript 从零手写：

| 子系统 | 核心亮点 |
| --- | --- |
| **WebGL2 2.5D 渲染器** | 俯视透视摄像机配合基于瓦片高度场的墙体光线投射；统一的 2.5D 视线与蹲伏掩体规则（站立可越过 0.95 m 掩体射击，蹲伏可完全藏身其后）；实时太阳光与动态阴影光源；动态天气（微风、薄雾、降雨、风暴、降雪、暴雪）及昼夜月光循环；程序化 SDF 角色与材质；六级泛光（Bloom）、ACES 色调映射、冲击波畸变、胶片颗粒，以及自动 WebGL 上下文丢失恢复机制。 |
| **WebAudio 空间音频引擎** | 运行时实时合成武器、命中与环境音效，支持池化 HRTF 3D 声像定位（方向感脚步声与声学提示）、墙体遮挡与墙面回声反射、距离延迟与空气吸收、动态天气/环境音床，以及自愈型音频守护模块（`src/audio/guard.ts`）——可自动检测非有限值或失控滤波器并重建主音频链。 |
| **逐比特精确的 64 Hz 仿真** | 纯净的随机种子驱动仿真，零 `Math.random`、`Date` 或 `performance.now`，由 `smath`（`src/core/smath.ts`，IEEE-754 `fdlibm` 移植版）驱动，确保战斗与物理在 Bun/JavaScriptCore 与 V8 间逐比特一致。可扩展至 768 × 768 m 地图并配备 32 × 32 HPA* 寻路，同时支撑紧凑、支持跳转的 gzip 压缩 `.scrim-replay` 录像与逐字节校验的黄金样本（Golden Master）测试集。 |
| **零 VPS 多人联机** | 基于可靠 WebSocket 通道的二进制线协议，配合桌面端不可靠 UDP 数据报通道（无缝回退至 WebSocket）；具备客户端预测与状态纠偏、延迟补偿、桌面端自动 **UPnP 端口映射**、零配置 **UDP 局域网发现**、**断线重连与席位保留**（`mp.seat_hold_s`）、**局末地图/模式投票**（`sv.map_vote`）、类 CS 控制台、`server.cfg` 与 `rcon`。 |

---

## 自定义游戏平台与创作者工作室

Scrim **SDK v1.15.0** 将每台服务器都变成可编程的游戏平台。将地图、规则、物品、着色器、VFX、3D 模型、UI 与服务端 TypeScript 逻辑打包到独立目录（`addons/<id>/scrim.json`）中，服务器便会自动将其封装为经 SHA-256 校验的 `.scrimpack` 下载包，分发给加入的玩家。

- **服务端 TypeScript 运行时**：每个脚本在 64 Hz 仿真 Tick 上运行于独立的 **QuickJS-NG WebAssembly** 沙箱中，提供 64 个 `before*`/`after*` 玩法钩子、Bot AI API（`bot.*`）、每脚本独立 SQLite 持久化、按需异步 HTTP 以及精确录像内嵌。
- **Scrim Surface 与 SyncTables**：在透明的沙箱 iframe 内构建完整的自定义 HTML/CSS/TypeScript HUD（`ui/`），支持指针穿透、`Shift+F8` 开关、双向强类型事件（`ui.send` / `ui.on`）、3D 投影（`worldToScreen`）以及按兴趣作用域同步的 **SyncTables**（`tables.set` / `setFor` / `setTeam`）。
- **四层 3D 模组管线**：
  1. **氛围、摄像机与调色（`graphics.*`）**：按对局和按玩家覆盖后处理、雾效/太阳光/环境光，以及摄像机缩放/滚转/抖动/闪光。
  2. **自定义 GLSL 后处理着色器（`shaders/*.frag`）**：全屏自定义片段着色器，内置静态安全校验与 `video.custom_shaders` 开关。
  3. **自定义 VFX、3D 光源、光束与贴花（`data/vfx.json`、`vfx.*`）**：多层粒子/冲击波配方，以及持久化 3D 点光源/聚光灯、光束和贴花。
  4. **自定义 3D SDF 模型与物品（`data/models.json`、`data/items.json`、`models.*`）**：程序化 3D SDF 武器、道具、角色与建筑，动态打包进 WebGL2 模型图集。
- **Scrim Tools 与 Scrim Hammer（`--tools`）**：随每个桌面发行版附带的独立创作者工作室，内置实时 WebGL2 地图编辑器 **Scrim Hammer**（对称/镜像、多选复制粘贴、光照、载具）、**3D Models** 与 **Custom Items** 编辑器、一键 `.scrimpack` 打包器以及并排 **Test Play** 试玩。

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

- **参考示例展示：** [examples/packages/prism-showcase](../../examples/packages/prism-showcase/README.md) —— 综合演示 Scrim Surface、SyncTables、全部四层 3D 模组管线、3 个自定义 GLSL 着色器、3 把自定义 3D SDF 武器以及 Bot 小队指挥。
- **SDK 类型声明：** [types/scrim.d.ts](../../types/scrim.d.ts) · [types/scrim-ui.d.ts](../../types/scrim-ui.d.ts)
- **开发指南：** [64 个钩子](../../docs/scripting-hooks.md) · [动作、控件与内容 API](../../docs/scripting-power-api.md) · [SQLite 持久化](../../docs/scripting-sqlite.md) · [异步 HTTP](../../docs/scripting-http.md) · [目标系统](../../docs/scripting-objectives.md) · [示例集](../../examples/)

---

## 原生安全与公平竞技设计

安全性与竞技公平性深度融入引擎架构本身，而非事后修补：

- **架构级反透视与公平 16:9 视野裁框**：每场对局均运行在权威 `MatchServer` 上，执行严格的按客户端战争迷雾兴趣过滤（`src/sim/field-groups.ts`、`src/sim/interest/`）。不可见敌人、仅服务端状态与 Bot 思维在序列化前即被剔除，绝不离开服务器；客户端代码仅能读取强类型的只读副本。在所有显示器纵横比（`4:3`、`16:10`、`16:9`、`21:9`、`32:9`）下，**Settings › Video › Display › Viewport** 强制保证完全一致的 16:9 战斗视距与缩放上限——可将暗化静态地形柔和羽化填充至多余边缘（**Fog-masked fill**，默认），或使用遮幅黑边对齐（**Fit 16:9**），同时将所有动态实体、贴花、光源、冲击波、草地足迹与热成像热源严格封锁在 16:9 区域内。
- **纯数据客户端与沙箱化模组**：加入模组服务器绝不会下载或执行不可信的原生代码或服务端脚本。服务端脚本运行在带中断计数与内存上限的 QuickJS-NG WebAssembly 沙箱内。自定义 **Scrim Surface** 界面运行在严格 CSP 的 `<iframe>`（`sandbox="allow-scripts"`、`connect-src 'none'`）中，零网络与宿主访问权限；自定义 GLSL 后处理着色器须通过静态安全校验（禁止 `while` 循环，限制迭代与纹理采样次数）并受运行时 GPU 看门狗保护。
- **客户端安装完整性、已校验自动更新与 `sv.pure`**：打包的 Electron 桌面版启用原生 **FuseV1 加固**（`EnableEmbeddedAsarIntegrityValidation`、`OnlyLoadAppFromAsar`，禁用 `RunAsNode`、`NODE_OPTIONS` 与 `--inspect`），启动时校验 `resources/integrity.json` 中的 SHA-256 摘要，并支持一键 **GitHub Releases 自动更新**（严格 HTTPS 域名白名单、`SHA256SUMS.txt` 校验、暂存区完整性验证与可回滚安全替换；独立服务器亦可通过 `scrim-server --check-update` / `--update` 使用同套机制）。服主可通过 `sv.pure` / `sv.pure_hash`（`--pure`、`--pure-hash`）在接入阶段强制要求未篡改的纯净客户端。
- **加固网络与零遥测**：UDP 数据报通道采用 48 位会话令牌与对端路径验证挑战；二进制解包器与延迟补偿 `rewindCap` 均有严格边界；`RconGuard` 会对鉴权尝试实施速率限制；且 Scrim 收集**零遥测数据**——可选诊断信息仅通过 **Settings › Game › Export bug report** 严格导出至本地，并自动脱敏凭据与令牌。

---

## 快速开始

### 下载即玩（桌面客户端——主力客户端）

从 [itch.io](https://catinrage.itch.io/scrim) 或 [GitHub Releases](https://github.com/catinrage/scrim/releases) 下载预构建的 **Windows x64** 与 **Linux x64** 安装包（包含 **Scrim**、**Scrim Tools** 与独立 **scrim-server**）。

Electron 桌面客户端在 Windows 上基于 **ANGLE Vulkan** 运行（数秒即可完成着色器编译，若驱动异常则自动回退至 D3D11），在 Linux 上使用 **ANGLE OpenGL**，在 macOS 上使用 **ANGLE Metal**。

- **为好友建房：** 打开 **Main Menu › Host a game**，选择任意模式或自定义包并点击 **Host**。桌面端建房会尝试 **UPnP 自动端口映射**，并在暂停菜单（`Esc`）中展示可分享的局域网/公网地址。好友可通过 **Join a server** 或实时 **Local network** 列表加入。
- **启动 Scrim Tools：** 运行 `Scrim-Tools.cmd`（Windows）、`./Scrim-Tools`（Linux），或在启动时传入 `--tools`。

### 从源码构建与开发

需要精确版本的 **[Bun](https://bun.sh/) `1.4.2`**（锁定于 `.bun-version`，并由 `tests/toolchain.test.ts` 强制检查）。

```bash
bun install
bun run dev                  # 本地浏览器开发服务器 (http://localhost:3000)
bun run desktop:build        # 构建游戏 + 服务端 + Windows x64 安装包 (release/Scrim-win32-x64/)
bun run desktop:install      # 安装至 %USERPROFILE%\Scrim\ 并创建 Scrim 与 Scrim Tools 快捷方式
bun run desktop:build:linux  # 构建 Linux x64 安装包 (release/Scrim-linux-x64/Scrim)
```

### 无头独立服务器

```bash
bun run server --port=4477 --mode=tdm --map=harbor --bots=5v5
bun run server --addon=examples/packages/prism-showcase --port=4477
bun run server:build         # 编译独立可执行文件：release/server/scrim-server(.exe)
```

公网联机请在同一端口上同时转发 **TCP**（WebSocket）与 **UDP**（桌面端数据报）。独立二进制支持 `scrim-server --version`、`--check-update` 以及经 SHA-256 校验的 `--update`。关于 `server.cfg`、`rcon`、`sv.pure` 与控制台指令，请参阅 [server/README.md](../../server/README.md)。

---

## 架构与仓库地图

```text
scrim/
├── index.ts                  # Bun 开发与生产静态 HTTP 入口
├── src/
│   ├── sim/                  # 纯净、确定性 64 Hz 仿真（物理、2.5D 视线、模式、Bot、兴趣过滤）
│   ├── core/                 # smath (fdlibm)、种子 RNG 流、事件、完整性清单、构建门控
│   ├── render/               # 手写 WebGL2 渲染器、GLSL 着色器、光照、Bloom/ACES、自定义 VFX/模型
│   ├── audio/                # 程序化 WebAudio 引擎、HRTF 空间化、墙面回声、自愈守护
│   ├── client/               # 只读副本驱动、IK 骨骼、外观、预测与平滑、桌面桥接
│   ├── net/                  # 二进制线协议编解码、增量压缩、WebSocket 与 UDP 数据报通道
│   ├── server/               # 权威 MatchServer、兴趣投影、席位管理、聊天、管理控制台
│   ├── script/               # QuickJS-NG WASM 沙箱、宿主桥、客体 SDK、SQLite 与 HTTP 桥
│   ├── packages/             # .scrimpack 打包器、SHA-256 校验器、Surface UI 与自定义资源校验
│   ├── maps/                 # 数据驱动地图注册表与程序化地图构建器
│   ├── replay/               # .scrim-replay gzip 录像编码器、头部校验与跳转
│   ├── editor/ & tools-app/  # Scrim Hammer 实时 WebGL2 地图编辑器与 Scrim Tools 工作室 UI
│   └── ui/                   # 主菜单外壳、设置、控制台、HUD、雷达、计分板、Surface iframe 宿主
├── server/                   # 无头独立服务器 CLI、配置加载器、RCON 与 UDP 宿主
├── desktop/                  # Electron 主进程、FuseV1、完整性校验、自动更新、UPnP、问题报告导出、打包器
├── examples/                 # 参考扩展包（prism-showcase、arena-duel）、自定义游戏与脚本
├── types/                    # 公开 TypeScript SDK 类型声明（scrim.d.ts、scrim-ui.d.ts）
├── tools/                    # 生产打包器、发布 CLI、录像 CLI、Playwright GPU 截图测试套件
├── tests/                    # 自动化测试套件 + 逐字节校验的黄金样本回归录像
└── docs/                     # 架构契约、平台计划、发布检查清单、脚本开发指南
```

- **契约与规范：** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) · **平台计划：** [docs/plan/README.md](../../docs/plan/README.md) · **代码库地图：** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## 测试与验证

| 命令 | 用途 |
| --- | --- |
| `bun run check` | 完整绿灯门禁：类型检查 + 全量测试套件 + 生产构建产物（`dist/`）。 |
| `bun run typecheck` | 覆盖游戏本体、`desktop/` 及内置自定义游戏示例的 TypeScript 7 类型检查。 |
| `bun run test` | 在 8 个并行 Worker 上运行完整测试套件（约 5 秒）。 |
| `bun run test:wire` | 运行序列化线协议与网络联机集成测试。 |
| `bun run desktop:build:check && bun run desktop:check` | 构建并启动测试桌面客户端（验证 GPU 合成、着色器与原生 FPS）。 |
| `bun run desktop:sound` | 在桌面客户端中静音运行一分钟脚本化场景，计量音频总线并验证音频守护。 |
| `bun run desktop:net` / `bun run desktop:host` | 端到端多桌面实例联机与客户端内建房/加入验证。 |
| `bun tools/replay.ts record/check <file>` | 录制或逐字节校验确定性对局录像。 |
| `bun tools/shot.ts <scenario> <outDir>` | 通过 Playwright 捕获 GPU 渲染的视觉验证截图。 |

---

## 贡献、发布、安全与许可协议

- **参与贡献：** 参阅 [CONTRIBUTING.md](../../CONTRIBUTING.md)，了解开发工作流、工程不变量及贡献者许可授权。
- **发布与版本控制：** 参阅 [docs/VERSIONING.md](../../docs/VERSIONING.md) 了解四段式（`MAJOR.MINOR.PATCH.HOTFIX`）版本规范，并参阅 [docs/RELEASE-CHECKLIST.md](../../docs/RELEASE-CHECKLIST.md) 了解打标前的验证与发布检查清单。
- **变更日志：** 发布历史记录于 [CHANGELOG.md](../../CHANGELOG.md)。
- **安全：** 请遵循 [SECURITY.md](../../SECURITY.md) 私下报告安全漏洞。
- **行为准则与声明：** [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md) · [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)

### 许可协议

**源码可用 — 保留所有权利（Source-Available — All Rights Reserved）。** 您可出于个人、非商业目的在本地克隆、构建并运行 Scrim，亦可 Fork 本仓库以提交 Pull Request。再分发、商业使用、托管商业衍生服务或更名换皮须事先获得 `catinrage` 的书面许可。完整条款请参阅 [LICENSE](../../LICENSE)。
