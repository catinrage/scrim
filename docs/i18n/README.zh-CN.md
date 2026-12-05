<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**一款基于 TypeScript 与 Bun 从零打造的现代 2.5D 俯视角战术射击游戏及服务端可脚本化游戏平台，内置手写 WebGL2 渲染引擎与 WebAudio 空间音频引擎——不依赖任何第三方游戏引擎。**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · **简体中文** · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Scrim 主菜单](../../docs/media/main-menu.png)

---

## 为什么选择 Scrim

Scrim 将经典俯视角战术射击游戏的清晰手感，与自研 2.5D 渲染管线、空间音频合成引擎、逐比特精确的确定性仿真系统以及服务端沙箱脚本 SDK 融为一体。无论是单人对战、局域网联机还是独立服务器，所有对局均运行在同一套权威服务端架构之上。

| 核心支柱 | 核心能力 |
| --- | --- |
| **手写 WebGL2 2.5D 引擎** | 俯视透视摄像机配合基于瓦片高度场的墙体光线投射；统一的 2.5D 视线、掩体与蹲伏规则（站立时可越过 0.95 m 低矮掩体射击，蹲伏时完全藏身于掩体之后）；实时太阳光与动态阴影光源；动态天气（微风、薄雾、降雨、风暴、降雪、暴雪）及昼夜月光循环；程序化 SDF 角色与材质；六级泛光（Bloom）、ACES 色调映射、冲击波畸变、胶片颗粒，以及自动 WebGL 上下文丢失恢复机制。 |
| **手写 WebAudio 空间音频引擎** | 运行时实时合成枪声、命中与环境音效，支持池化 HRTF 3D 声像定位（立体脚步声与空间提示音）、墙体声学遮挡与回声反射、距离延迟与空气吸收、动态天气/环境音床，以及自愈型音频守护模块（`src/audio/guard.ts`）——自动检测 `NaN` 或失控滤波器并透明重建主音频链。 |
| **逐比特精确的 64 Hz 仿真** | 纯净的随机种子驱动仿真，完全禁止 `Math.random`、`Date` 与 `performance.now`，底层采用 `smath`（`src/core/smath.ts`，IEEE-754 `fdlibm` 移植版），确保 Bun/JavaScriptCore 与 V8 之间的物理和战斗结果逐比特一致。支持紧凑的 gzip 压缩 `.scrim-replay` 录像回放、时间轴跳转及逐字节校验的黄金样本（Golden Master）回归测试集。 |
| **权威多人联机与服务器运维** | 采用二进制线协议：可靠通道走 WebSocket，桌面端另配不可靠 UDP 数据报通道，支持 48 位会话令牌与路径验证挑战（UDP 受阻时无缝回退至 WebSocket）；提供客户端预测与状态纠偏、延迟补偿、严格的服务端按客户端战争迷雾兴趣过滤，以及类 CS 风格服务端控制台、`server.cfg` 与 `rcon`。 |
| **服务端 TypeScript 脚本 SDK** | 每个脚本运行在独立的 QuickJS-NG WebAssembly 沙箱中，配备基于确定性中断计数的 CPU 预算和严格内存上限。可自由编写自定义武器、规则、64 个 `before*`/`after*` 生命周期钩子、HUD 控件、自定义操作、Bot 逻辑、按需异步 HTTP 以及独立脚本 SQLite 持久化存储。客户端仅接收经过校验的数据，绝不下发不可信代码。 |

---

## 游戏模式与自定义游戏

Scrim 内置丰富的战术玩法模式，并附带基于公开 SDK 构建的完整脚本化自定义游戏。

### 内置游戏模式

| 模式 | ID | 默认地图 | 玩法简介 |
| --- | --- | --- | --- |
| **Tutorial（新手教程）** | `tutorial` | `dust-yard` | 14 节单人引导课程，循序渐进教学移动、后坐力控制、投掷物、2.5D 掩体、视觉听觉与特种装备。 |
| **Sandbox（沙盒）** | `sandbox` | `dust-valley` | 开放式联合作战演练场，提供全套军械库、载具、固定火力点、四旋翼无人机、建筑工事、奥术装备（Arcana）及 `F1` 规则/发放面板。 |
| **Team Deathmatch（团队死斗）** | `tdm` | `dust-yard` | 双阵营对抗，率先达成击杀目标或时间结束时领先获胜（默认 25 杀 / 10 分钟），支持完整联合作战装备。 |
| **Deathmatch（个人死斗）** | `dm` | `dust-yard` | 全员混战，支持避开敌方视线的全图动态随机重生（默认 15 杀获胜）。 |
| **Elimination（歼灭战）** | `elimination` | `dust-yard` | 回合制单命团战（标准模式 8 胜 / 快速模式 4 胜）——所有回合制玩法的基础模式。 |
| **Strike（爆破模式）** | `strike` | `dust-strike` | 5v5 竞技炸弹拆防：包含回合经济系统、购买区、购买菜单、半场换边，禁用沙盒工具（`strike-practice` 开启练习工具与无限资金）。 |
| **Heist（夜盗潜行）** | `heist` | `depot` | 单人夜间潜行玩法：一名仅携带撬锁器、烟雾弹与诱饵发声器的潜行者，潜入 9 名警卫巡逻的仓库，破解随机点位保险箱、规避光影与声响侦测并成功撤离。 |
| **Capture the Flag（夺旗模式）** | `ctf` | `dust-yard` | 4v4 夺旗攻防（标准 3 旗 / 快速 / 长局），支持持旗追踪、触碰归旗与具备战术分工的夺旗 Bot。 |
| **Nightfall（长夜降临）** | `nightfall` | `depot` | 从黄昏坚守至黎明（7 分钟）：幸存者中会异化出感染体 Hollow，强光可减速、照明弹可灼烧，而黑暗会为其疗伤。 |
| **Beacon（信标争夺）** | `beacon` | `dust-yard` | 黄昏据点争夺战：每 60 秒轮换一次强光信标区——站在光圈内即可得分，但也会让你在远方暴露无遗。 |
| **Base War（基地战）** | `basewar` | `old-town` | 俯视角指挥官模式：建造产兵建筑与防御炮塔，沿三条兵线派遣每方最多 200 个作战单位，占领前线阵地、击破敌方总部护盾，或直接附身操控任意友方单位。 |

### 内置脚本化自定义游戏

| 自定义游戏 | ID | 地图 | 玩法概览 |
| --- | --- | --- | --- |
| **Deadwatch** | `deadwatch` | `quarantine` | 1–4 人无尽感染潮生存模式：内置 103 项军械库商品、76 节点天赋树、24 模块升级图谱、5 类护卫无人机及可雇佣作战干员（[详情](../../examples/deadwatch/README.md)）。 |
| **Wildcard** | `wildcard` | `wildcard` | 8v8 派对轮换歼灭赛：每回合在 *The Circuit* 专属场地随机发牌 22 种截然不同的迷你玩法——包括 Frag Factory、Golden Shot、Rocket Rumble、Arms Race、Kingpin、Hot Potato 等（[详情](../../examples/wildcard/README.md)）。 |
| **Shardfall** | `shardfall` | `meridian` | 5v5 回合制英雄射击游戏：包含 10 位特性鲜明的英雄（决斗者、先锋、控场者、哨卫）、三栏位装备商店、碎晶争夺目标，并附带 `shardfall-demo` 试玩训练场（[详情](../../examples/shardfall/README.md)）。 |
| **Doghouse** | `doghouse` | `doghouse` | 8v8 独立服务器歼灭竞技场：配备 96 个随机装备抽取格、幸存者装备跨回合继承机制，以及 Raiders 阵营 C4 爆破目标（[详情](../../examples/doghouse/README.md)）。 |

### 内置地图一览

`dust-valley`（192 × 128 m，默认） · `dust-yard`（64 × 48 m） · `dust-strike`（90 × 80 m） · `depot`（128 × 48 m） · `old-town`（208 × 120 m） · `quarantine`（82 × 70 m） · `wildcard`（150 × 201 m） · `meridian`（72 × 48 m） · `doghouse`（63 × 57 m）

---

## 快速开始

### 环境要求

- **[Bun](https://bun.sh/) `1.4.2`** —— 版本严格锁定在 `.bun-version` 中（`tests/toolchain.test.ts` 会校验精确版本号）。

### 浏览器开发模式

```bash
bun install
bun run dev
```

在任意支持 WebGL2 的桌面浏览器中访问 `http://localhost:3000`（或 `.env` 中 `PORT` 指定的端口）。默认进入**主菜单**，也可通过 URL 查询参数直达自定义配置的对局：

```text
http://localhost:3000/?mode=strike&map=dust-strike&bots=4v5
http://localhost:3000/?mode=tdm&map=dust-yard&bots=3v3&difficulty=hard&weather=rain&time=22
http://localhost:3000/?menu=0                                  # 跳过主菜单，直接进入默认沙盒对局
http://localhost:3000/?menu=1                                  # 无论携带何种参数均强制打开主菜单
http://localhost:3000/?join=ws://192.168.1.20:4477&name=Ada    # 直接加入指定服务器
```

### 桌面客户端（主力客户端）

**Electron 桌面客户端**（`desktop/`）是 Scrim 的主力运行环境：在 Windows 上基于 **ANGLE Vulkan** 运行（着色器编译仅需 4–7 秒，告别 Chrome D3D11/FXC 数分钟的首次编译等待；若驱动无法创建 Vulkan 交换链则自动回退至 D3D11），在 Linux 上使用 **ANGLE OpenGL**，在 macOS 上使用 **ANGLE Metal**，以显示器原生刷新率流畅呈现画面。

```bash
bun run desktop:build             # 构建游戏与服务端，并打包 Windows x64 版本（release/Scrim-win32-x64/）
bun run desktop:install           # 安装至 %USERPROFILE%\Scrim\ 并创建桌面快捷方式（Windows / WSL）
bun run desktop:build:linux       # 打包 Linux x64 发行版（release/Scrim-linux-x64/Scrim）
bun run desktop:build:demo        # 打包 Windows 试玩版（不包含独立服务端可执行文件）
bun run desktop:build:demo:linux  # 打包 Linux 试玩版
```

> **提示：** 使用 `--dev` 启动桌面客户端，即可在 Vulkan 后端上直连本地实时运行的 `bun run dev` 开发服务器；也可通过 `--query=mode=strike&map=dust-strike` 直接启动指定对局。

### 独立服务器与联机建房

无需账号系统或第三方匹配服务器，玩家可直接通过地址互联。

- **桌面端一键建房：** 打开 **Main Menu › Host a game**，选择模式、地图、队伍人数与端口（默认 `4477`），点击 **Host**。暂停菜单（`Esc`）会直接显示可分享的网络地址及一键复制按钮；好友通过 **Main Menu › Join a server** 即可加入。
- **启动无头独立服务器：**

```bash
bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
bun run server --config=examples/doghouse/server.json
bun run server:build              # 编译独立服务端二进制文件：release/server/scrim-server(.exe)
```

公网联机请在同一端口上转发 **TCP**（WebSocket 可靠通道）与 **UDP**（桌面端数据报通道）；若 UDP 不可达，桌面端与浏览器客户端都会自动无缝回退至纯 WebSocket 通信。服务端会在 `http://<host>:<port>/status` 提供实时 JSON 状态接口，支持 `server.cfg`、`SCRIM_ADMIN_TOKEN`、`rcon` 及自动 gzip 录像录制。完整运维手册请参阅 [server/README.md](../../server/README.md)。

---

## 基础键位一览

所有按键均可在 **Settings › Controls** 中自由重绑（全面支持键盘、鼠标与手柄）。

| 按键 | 功能 |
| --- | --- |
| `W A S D` / 鼠标 | 移动 / 瞄准（摄像机向准星方向平滑前探） |
| 鼠标左键 / 右键 | 射击或蓄力投掷手雷 / 副功能（开镜、连发切换、消音器拆装、重击、防爆盾姿态切换） |
| `1`–`4`、`6`、`7`、`Q`、滚轮 | 主武器、副武器、近战、投掷物、部署装备（地雷、遥控炸药、弹药箱、无人机）、消耗品（绷带、医疗包）、切枪 |
| `R` / `E` / `G` | 换弹 / 交互（拾取武器、开关门、机枪阵地、迫击炮、载具、无人机、拆弹） / 丢弃物品 |
| `C` / `Shift` | 蹲伏躲入低矮掩体（静步、弹道更稳） / 静步慢走 |
| `F` / `N` / `X` | 手电筒 / 夜视仪或热成像护目镜 / 防毒面具 |
| `Z` 或鼠标中键 | 战术标记与标记轮盘（队友可见，Bot 队友亦会响应支援） |
| `B` / `M` / `Tab` / `P` | 购买菜单（Strike、Deadwatch、Shardfall） / 选边与观战菜单 / 计分板 / 雷达缩放 |
| `F1` / `` ` `` / `Esc` | 沙盒面板 / 控制台 / 暂停与设置 |

---

## 脚本开发与自定义游戏

Scrim **SDK v1.15.0** 在隔离的 **QuickJS-NG WebAssembly** 运行时中执行服务端 TypeScript/JavaScript 脚本。脚本严格运行在 64 Hz 确定性仿真 Tick 内，其源码会直接嵌入录像文件以确保精确回放，且绝不向客户端下发任何可执行代码。

```ts
import { command, hook, on, say } from "scrim";

// 在伤害结算前拦截并改写数值
hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

// 监听已提交的仿真事件
on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

// 注册聊天指令或管理员控制台指令
command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

在独立服务器上加载脚本运行：

```bash
bun run server --mode=dm --map=dust-yard --script=examples/scripts/gun-game.ts
```

- **完整 TypeScript 类型声明：** [types/scrim.d.ts](../../types/scrim.d.ts)
- **SDK 专题文档：** [64 个生命周期与玩法钩子](../../docs/scripting-hooks.md) · [自定义动作、界面控件与内容变体 API](../../docs/scripting-power-api.md) · [独立脚本 SQLite 持久化](../../docs/scripting-sqlite.md) · [服务端异步 HTTP 请求](../../docs/scripting-http.md) · [爆破目标与环境控制](../../docs/scripting-objectives.md)
- **官方示例：** [examples/](../../examples/) —— 包含完整自定义游戏源码（[deadwatch](../../examples/deadwatch/)、[wildcard](../../examples/wildcard/)、[shardfall](../../examples/shardfall/)、[doghouse](../../examples/doghouse/)）以及单文件入门脚本（[examples/scripts/](../../examples/scripts/)）。

---

## 架构与仓库导航

```text
scrim/
├── index.ts                  # Bun 开发服务器与生产静态资源 HTTP 入口
├── src/
│   ├── sim/                  # 纯净确定性 64 Hz 仿真核心（状态、物理、2.5D 视线、模式、Bot、兴趣过滤）
│   ├── core/                 # smath（fdlibm）、分流随机种子、事件总线、输入与构建开关
│   ├── render/               # 手写 WebGL2 渲染器、GLSL 着色器、遮挡、光照与 Bloom/ACES 后处理
│   ├── audio/                # 程序化 WebAudio 引擎、HRTF 空间定位、墙体回声与自愈守护
│   ├── client/               # 只读副本驱动、客户端系统、IK 骨骼动画、外观注册表、预测与平滑
│   ├── net/                  # 二进制线协议编解码、增量压缩、WebSocket 与 UDP 数据报通道
│   ├── server/               # 权威 MatchServer、视野投影、席位管理、聊天与管理员控制台
│   ├── script/               # QuickJS-NG WASM 沙箱、宿主桥接、客户端 SDK 库、SQLite 与 HTTP 桥
│   ├── maps/                 # 数据驱动地图注册表与程序化地图构建器
│   ├── custom-games/         # 内置自定义游戏的打包 SDK 脚本
│   ├── replay/               # .scrim-replay gzip 录像编码、文件头校验与时间轴跳转
│   └── ui/                   # 主菜单外壳、设置页、控制台、HUD、雷达、计分板与商店界面
├── server/                   # 无头独立服务器 CLI、配置加载器、RCON 与 UDP 宿主
├── desktop/                  # Electron 主进程、ANGLE GPU 选择与回退、联机桥接、应用打包器
├── examples/                 # 内置自定义游戏源码与入门脚本示例
├── types/                    # 生成的公开脚本 SDK 类型声明（scrim.d.ts）
├── tools/                    # 生产打包器、录像 CLI、Playwright GPU 截图测试套件、合并门禁
├── tests/                    # 全量单元测试 + 逐字节校验的黄金样本回归录像
└── docs/                     # 架构契约、平台规划、脚本开发文档与多语言 README
```

- **架构契约与引擎规范：** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- **平台路线图与设计决策：** [docs/plan/README.md](../../docs/plan/README.md)
- **代码库结构参考：** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## 测试与质量验证

| 命令 | 用途 |
| --- | --- |
| `bun run check` | 完整绿灯检查：类型检查 + 全量测试套件 + 生产包构建（`dist/`）。 |
| `bun run typecheck` | 运行 TypeScript 7 类型检查，覆盖游戏本体、`desktop/` 及所有自定义游戏示例。 |
| `bun run test` | 以 8 进程并行运行完整测试套件（约 5 秒）。 |
| `bun run test:wire` | 运行完整序列化线协议与网络联机集成测试。 |
| `bun run desktop:build:check && bun run desktop:check` | 构建并启动桌面端自检（校验 GPU 合成、着色器编译与帧率）。 |
| `bun run desktop:sound` | 在桌面端静音执行一分钟脚本化场景，计量各音频总线并验证音频自愈守护。 |
| `bun run desktop:net` / `bun run desktop:host` | 多桌面端实例联机同步及应用内建房/加入端到端测试。 |
| `bun tools/replay.ts record <file> [mode] [map] [bots] [sec]` | 无头录制一场确定性对局录像。 |
| `bun tools/replay.ts check <file>` | 回放 `.json` 或 `.scrim-replay` 录像并逐一校验所有记录的状态哈希。 |
| `bun tools/shot.ts <scenario> <outDir>` | 通过 Playwright GPU 截图套件生成视觉验证截图。 |

---

## 贡献指南、安全策略、变更日志与许可协议

- **参与贡献：** 参阅 [CONTRIBUTING.md](../../CONTRIBUTING.md)，了解开发工作流、代码规范以及提交 Pull Request 所需的贡献者许可授权条款。
- **行为准则：** 社区协作请遵守 [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md)。
- **安全漏洞报告：** 如发现安全隐患，请遵循 [SECURITY.md](../../SECURITY.md) 进行负责任的披露。
- **变更日志：** 版本发布历史与重要更新记录见 [CHANGELOG.md](../../CHANGELOG.md)。
- **第三方声明：** 随项目打包的依赖项与字体版权声明详见 [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)。

### 许可协议

**源码可用 — 保留所有权利（Source-Available — All Rights Reserved）。** 您可出于个人非商业目的自由克隆、构建并在本地运行 Scrim，亦可 Fork 本仓库以提交 Pull Request。任何形式的再分发、商业使用、托管商业衍生服务或更名换皮均须事先获得 `catinrage` 的书面许可。完整条款请参阅 [LICENSE](../../LICENSE)。
