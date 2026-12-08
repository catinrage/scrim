<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**TypeScript + Bun と手書きの WebGL2・WebAudio でゼロから構築した、サードパーティ製ゲームエンジン不要のモダン 2.5D 見下ろし型タクティカルゲーム兼サーバーサイド・スクリプタブルカスタムゲーム基盤。**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Download on itch.io](https://img.shields.io/badge/itch.io-Download-fa5c5c?logo=itchdotio&logoColor=white)](https://catinrage.itch.io/scrim)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · **日本語** · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Scrim メインメニュー](../../docs/media/main-menu.png)

<p align="center">
  <strong>⬇ <a href="https://catinrage.itch.io/scrim">itch.io でダウンロード</a></strong>
  &nbsp;·&nbsp;
  <strong>📦 <a href="https://github.com/catinrage/scrim/releases">GitHub Releases</a></strong>
  &nbsp;·&nbsp;
  <strong>▶ <a href="https://www.youtube.com/watch?v=_R-aph8DnRc">ゲームプレイティーザーを見る</a></strong>
</p>

---

## Scrim とは

Scrim は、古典的な見下ろし型シューターの研ぎ澄まされた戦術的視認性に、独自の 2.5D レンダリング＆空間音響エンジン、ビット完全一致の決定論的シミュレーション、そして CS2D や SourceMod の精神を受け継ぐ本格的なカスタムゲーム基盤を融合させたプロジェクトです。ゲーム内のインタラクティブな **Tutorial** や標準タクティカルモード（競技爆破、夜間ステルス、64 人対戦の Battle Royale まで）をソロで楽しむことも、VPS やアカウント不要でフレンド向けに直接マッチをホストすることも、**Scrim Tools** でまったく新しいカスタムゲームを制作・配布することもできます。

ソロ・LAN・デスクトップホスト・専用サーバーを問わず、すべてのマッチはまったく同じサーバー権威型アーキテクチャで動作します。

---

## 手書きカスタムエンジン

Unity、Unreal、Godot、Three.js は一切使っていません。すべてのサブシステムを TypeScript でゼロから手書きしています：

| サブシステム | 主な特長 |
| --- | --- |
| **WebGL2 2.5D レンダラー** | タイル高度場に対するレイキャストで壁を描画する俯瞰パースペクティブカメラ。統一された 2.5D 視線・しゃがみ遮蔽ルール（立ち姿勢では高さ 0.95 m の遮蔽越しに射撃でき、しゃがむと完全に遮蔽下へ隠れる）、リアルタイム太陽光と影付き動的ライト、動的天候（風・霧・雨・嵐・雪・吹雪）と昼夜・月光サイクル、プロシージャル SDF キャラクター＆マテリアル、6 段階ブルーム、ACES トーンマッピング、衝撃波歪み、フィルムグレイン、WebGL コンテキストロスト時の自動復旧を実装。 |
| **WebAudio 空間音響エンジン** | 武器音・着弾音・環境音をランタイムで合成。プール管理された HRTF 3D パンニング（方向感のある足音や音響手がかり）、壁面遮蔽と壁面エコー反射タップ、距離遅延と空気減衰、動的天候／アンビエンスベッド、さらに非有限値やフィルタ発散を検知してマスターチェーンを自動再構築する自己修復オーディオガード（`src/audio/guard.ts`）を搭載。 |
| **ビット完全一致の 64 Hz シミュレーション** | `Math.random`・`Date`・`performance.now` を一切使わない純粋シード駆動シミュレーション。IEEE-754 `fdlibm` 移植の `smath`（`src/core/smath.ts`）により、Bun/JavaScriptCore と V8 間で戦闘と物理がビット単位で一致。32 × 32 HPA* ルーティングで最大 768 × 768 m のワールドに対応し、コンパクトでシーク可能な gzip 圧縮 `.scrim-replay` 録画やバイト完全一致のゴールデンマスターテストスイートを支えています。 |
| **VPS 不要のマルチプレイヤー** | 信頼性のある WebSocket レーン上のバイナリ線プロトコルと、デスクトップ向け非信頼 UDP データグラムレーン（WebSocket へのシームレスなフォールバック付き）を併用。クライアント側予測＆リコンシリエーション、ラグ補償、デスクトップの自動 **UPnP ポートフォワーディング**、設定不要の **UDP LAN 検出**、**再接続＆席保持**（`mp.seat_hold_s`）、**マッチ終了時マップ／モード投票**（`sv.map_vote`）、CS スタイルのコンソール、`server.cfg`、`rcon` を搭載。 |

---

## カスタムゲーム基盤＆クリエイタースタジオ

Scrim の **SDK v1.15.0** は、すべてのサーバーをプログラマブルなゲーム基盤へと変えます。マップ、ルール、アイテム、シェーダー、VFX、3D モデル、UI、サーバーサイド TypeScript ロジックを自己完結型フォルダ（`addons/<id>/scrim.json`）にまとめると、サーバーが参加プレイヤー向けに SHA-256 検証済みの `.scrimpack` ダウンロードへ自動バンドルします。

- **サーバーサイド TypeScript ランタイム**：スクリプトごとに隔離された **QuickJS-NG WebAssembly** サンドボックス上で 64 Hz ティックに同期して実行。64 種の `before*`/`after*` ゲームプレイフック、Bot AI API（`bot.*`）、スクリプト別 SQLite 永続化、オプトイン非同期 HTTP、リプレイへの厳密な埋め込みに対応。
- **Scrim Surface & SyncTables**：ポインターパススルーや `Shift+F8` 切替を備えた透過サンドボックス iframe 内に、本格的なカスタム HTML/CSS/TypeScript HUD（`ui/`）を構築可能。双方向の型付きイベント（`ui.send` / `ui.on`）、3D 投影（`worldToScreen`）、関心範囲でスコープされた **SyncTables**（`tables.set` / `setFor` / `setTeam`）を提供。
- **4 段階 3D モッディングパイプライン**：
  1. **大気・カメラ・カラーグレーディング（`graphics.*`）**：マッチ単位およびプレイヤー単位のポストプロセス、霧／太陽光／環境光のオーバーライド、カメラのズーム／ロール／シェイク／フラッシュ。
  2. **カスタム GLSL ポストシェーダー（`shaders/*.frag`）**：静的安全性検証と `video.custom_shaders` トグルを備えたフルスクリーンカスタムフラグメントシェーダー。
  3. **カスタム VFX・3D ライト・ビーム・デカール（`data/vfx.json`, `vfx.*`）**：多層パーティクル／衝撃波レシピに加え、永続的な 3D ポイント／スポットライト、ビーム、デカール。
  4. **カスタム 3D SDF モデル＆アイテム（`data/models.json`, `data/items.json`, `models.*`）**：WebGL2 モデルアトラスへ動的にパックされるプロシージャル 3D SDF 武器、プロップ、アクター、建造物。
- **Scrim Tools & Scrim Hammer（`--tools`）**：すべてのデスクトップ版に同梱されるスタンドアロン制作スタジオ。リアルタイム WebGL2 マップエディタ **Scrim Hammer**（対称／ミラー、複数選択コピー＆ペースト、ライティング、車両）、**3D Models**＆**Custom Items** エディタ、ワンクリック `.scrimpack` ビルダー、並べて確認できる **Test Play** を搭載。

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

- **リファレンスショーケース：** [examples/packages/prism-showcase](../../examples/packages/prism-showcase/README.md) —— Scrim Surface、SyncTables、全 4 段階の 3D モッディング、カスタム GLSL シェーダー 3 種、カスタム 3D SDF 武器 3 種、ボット分隊指揮を網羅。
- **SDK 定義：** [types/scrim.d.ts](../../types/scrim.d.ts) · [types/scrim-ui.d.ts](../../types/scrim-ui.d.ts)
- **ガイド：** [64 フック](../../docs/scripting-hooks.md) · [アクション・ウィジェット＆コンテンツ API](../../docs/scripting-power-api.md) · [SQLite 永続化](../../docs/scripting-sqlite.md) · [非同期 HTTP](../../docs/scripting-http.md) · [オブジェクティブ](../../docs/scripting-objectives.md) · [サンプル集](../../examples/)

---

## 設計段階からのセキュリティ＆フェアプレイ

セキュリティと競技の公正性は後付けではなく、エンジンアーキテクチャそのものに組み込まれています：

- **構造的なアンチウォールハック＆公平な 16:9 フレーミング**：すべてのマッチはクライアントごとの厳密なフォグ・オブ・ウォー関心フィルタリング（`src/sim/field-groups.ts`、`src/sim/interest/`）を備えた権威 `MatchServer` 上で動作します。隠れた敵、サーバー専用状態、ボット思考はシリアライズ前に除去されサーバー外へ一切出ません。クライアントコードは厳密に型付けされた読み取り専用レプリカのみを参照します。あらゆるモニター縦横比（`4:3`、`16:10`、`16:9`、`21:9`、`32:9`）で、**Settings › Video › Display › Viewport** が完全に同一の 16:9 戦闘視界とマッチズーム上限を強制し、余剰端へ暗くした静的地形を滑らかにフェザー補完する **Fog-masked fill**（既定）またはマット帯で収める **Fit 16:9** のいずれかで表示しつつ、動的エンティティ・デカール・ライト・衝撃波・草の軌跡・サーマル熱源をすべて 16:9 の内側へ封じ込めます。
- **データ専用クライアント＆サンドボックス化モッディング**：MOD サーバーに参加しても、信頼できないネイティブコードやサーバースクリプトがダウンロード・実行されることはありません。サーバースクリプトは割り込みカウント・メモリ上限付きの QuickJS-NG WebAssembly サンドボックス内で実行されます。カスタム **Scrim Surface** UI は厳格な CSP の `<iframe>`（`sandbox="allow-scripts"`、`connect-src 'none'`）内で動作しネットワークやホストへ一切アクセスできず、カスタム GLSL ポストシェーダーも静的安全性バリデータ（`while` ループ禁止、反復回数とテクスチャサンプリング回数を制限）とランタイム GPU ウォッチドッグで保護されます。
- **クライアント整合性保護・検証済み自動更新＆ `sv.pure`**：パッケージ済み Electron デスクトップビルドはネイティブの **FuseV1 強化**（`EnableEmbeddedAsarIntegrityValidation`、`OnlyLoadAppFromAsar`、`RunAsNode`・`NODE_OPTIONS`・`--inspect` の無効化）を有効化し、起動時に `resources/integrity.json` の SHA-256 ダイジェストを検証するとともに、ワンクリックの **GitHub Releases 自動更新**（厳格な HTTPS ホスト許可リスト、`SHA256SUMS.txt` 検証、ステージ済み整合性チェック、ロールバック安全なスワップ。単体サーバーも `scrim-server --check-update` / `--update` で同機能に対応）を備えています。サーバー運営者は `sv.pure` / `sv.pure_hash`（`--pure`、`--pure-hash`）により接続口で無改変クライアントを強制できます。
- **堅牢なネットワーキング＆テレメトリゼロ**：UDP データグラムレーンは 48 ビットセッショントークンとピア経路検証チャレンジを採用。バイナリ展開処理とラグ補償の `rewindCap` は厳密に上限管理され、`RconGuard` が認証試行をレート制限します。また Scrim のテレメトリ収集は**完全ゼロ**で、任意の診断情報は **Settings › Game › Export bug report** から認証情報やトークンを自動マスクしたうえでローカルのみに出力されます。

---

## クイックスタート

### ダウンロードしてプレイ（デスクトップアプリ — 主力クライアント）

ビルド済みの **Windows x64** および **Linux x64** パッケージ（**Scrim**、**Scrim Tools**、単体 **scrim-server** 同梱）を [itch.io](https://catinrage.itch.io/scrim) または [GitHub Releases](https://github.com/catinrage/scrim/releases) からダウンロードしてください。

Electron デスクトップアプリは Windows で **ANGLE Vulkan**（数秒でシェーダーをコンパイルし、ドライバ障害時は自動で D3D11 へフォールバック）、Linux で **ANGLE OpenGL**、macOS で **ANGLE Metal** 上で動作します。

- **フレンド向けにホスト：** **Main Menu › Host a game** を開き、任意のモードまたはカスタムパッケージを選んで **Host** をクリックします。デスクトップホストでは **UPnP 自動ポートフォワーディング** を試行し、ポーズメニュー（`Esc`）に共有可能な LAN／グローバルアドレスを表示します。フレンドは **Join a server** またはライブの **Local network** 一覧から参加できます。
- **Scrim Tools の起動：** `Scrim-Tools.cmd`（Windows）、`./Scrim-Tools`（Linux）を実行するか、`--tools` を指定してください。

### ソースからビルド＆開発

厳密に **[Bun](https://bun.sh/) `1.4.2`** が必要です（`.bun-version` に固定され、`tests/toolchain.test.ts` で強制検証されます）。

```bash
bun install
bun run dev                  # ローカルブラウザ開発サーバー (http://localhost:3000)
bun run desktop:build        # ゲーム＋サーバー＋Windows x64 パッケージをビルド (release/Scrim-win32-x64/)
bun run desktop:install      # %USERPROFILE%\Scrim\ へインストール（Scrim & Scrim Tools ショートカット作成）
bun run desktop:build:linux  # Linux x64 パッケージをビルド (release/Scrim-linux-x64/Scrim)
```

### ヘッドレス専用サーバー

```bash
bun run server --port=4477 --mode=tdm --map=harbor --bots=5v5
bun run server --addon=examples/packages/prism-showcase --port=4477
bun run server:build         # スタンドアロンバイナリをコンパイル：release/server/scrim-server(.exe)
```

インターネット対戦には同一ポートで **TCP**（WebSocket）と **UDP**（デスクトップデータグラム）を転送してください。スタンドアロンバイナリは `scrim-server --version`、`--check-update`、SHA-256 検証付き `--update` に対応しています。`server.cfg`、`rcon`、`sv.pure`、コンソールコマンドの詳細は [server/README.md](../../server/README.md) をご覧ください。

---

## アーキテクチャとリポジトリマップ

```text
scrim/
├── index.ts                  # Bun 開発＆本番静的 HTTP エントリーポイント
├── src/
│   ├── sim/                  # 純粋・決定論的 64 Hz シミュレーション（物理・2.5D LOS・モード・ボット・関心管理）
│   ├── core/                 # smath (fdlibm)・シード RNG ストリーム・イベント・整合性マニフェスト・ビルドゲート
│   ├── render/               # 手書き WebGL2 レンダラー・GLSL シェーダー・ライティング・Bloom/ACES・カスタム VFX/モデル
│   ├── audio/                # プロシージャル WebAudio エンジン・HRTF 空間化・壁エコー・自己修復ガード
│   ├── client/               # 読み取り専用レプリカ駆動・IK リグ・外観・予測＆補間・デスクトップブリッジ
│   ├── net/                  # バイナリ線プロトコル・デルタ圧縮・WebSocket ＆ UDP データグラムレーン
│   ├── server/               # 権威 MatchServer・関心投影・席管理・チャット・管理コンソール
│   ├── script/               # QuickJS-NG WASM サンドボックス・ホストブリッジ・ゲスト SDK・SQLite/HTTP ブリッジ
│   ├── packages/             # .scrimpack バンドラー・SHA-256 検証・Surface UI ＆カスタムアセット検証
│   ├── maps/                 # データ駆動マップレジストリ＆プロシージャルマップビルダー
│   ├── replay/               # .scrim-replay gzip テープエンコーダー・ヘッダー検証＆シーク
│   ├── editor/ & tools-app/  # Scrim Hammer ライブ WebGL2 マップエディタ＆ Scrim Tools スタジオ UI
│   └── ui/                   # メインメニューシェル・設定・コンソール・HUD・レーダー・スコアボード・Surface iframe ホスト
├── server/                   # ヘッドレス専用サーバー CLI・設定ローダー・RCON ＆ UDP ホスト
├── desktop/                  # Electron メインプロセス・FuseV1・整合性検査・自動更新・UPnP・バグレポート出力・パッケージャー
├── examples/                 # リファレンスアドオンパッケージ（prism-showcase、arena-duel）・カスタムゲーム＆スクリプト
├── types/                    # 公開 TypeScript SDK 型宣言（scrim.d.ts、scrim-ui.d.ts）
├── tools/                    # 本番バンドラー・リリース CLI・リプレイ CLI・Playwright GPU スクリーンショットハーネス
├── tests/                    # 自動テストスイート＋バイト完全一致ゴールデンマスター回帰録画
└── docs/                     # アーキテクチャ契約・プラットフォーム計画・リリースチェックリスト・スクリプトガイド
```

- **契約＆仕様：** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) · **プラットフォーム計画：** [docs/plan/README.md](../../docs/plan/README.md) · **コードベースマップ：** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## テストと検証

| コマンド | 目的 |
| --- | --- |
| `bun run check` | 完全グリーンゲート：型チェック＋全テストスイート＋本番バンドル（`dist/`）。 |
| `bun run typecheck` | ゲーム本体・`desktop/`・同梱カスタムゲーム例に対する TypeScript 7 チェック。 |
| `bun run test` | 8 並列ワーカーで全テストスイートを実行（約 5 秒）。 |
| `bun run test:wire` | シリアライズ済み線プロトコルおよびネットワーキング統合テストを実行。 |
| `bun run desktop:build:check && bun run desktop:check` | デスクトップアプリをビルドして起動テスト（GPU コンポジット・シェーダー・ネイティブ FPS を検証）。 |
| `bun run desktop:sound` | デスクトップアプリをミュートで 1 分間スクリプト実行し、オーディオバス計測とオーディオガードを検証。 |
| `bun run desktop:net` / `bun run desktop:host` | 複数アプリの E2E ネットワーク対戦およびアプリ内ホスト／参加検証。 |
| `bun tools/replay.ts record/check <file>` | 決定論的マッチリプレイの録画またはバイト単位検証。 |
| `bun tools/shot.ts <scenario> <outDir>` | Playwright 経由で GPU レンダリング検証スクリーンショットを撮影。 |

---

## コントリビューション・リリース・セキュリティ・ライセンス

- **コントリビューション：** ワークフロー指針、エンジニアリング不変条件、コントリビューターライセンス許諾については [CONTRIBUTING.md](../../CONTRIBUTING.md) を参照してください。
- **リリースとバージョニング：** 4 セグメント（`MAJOR.MINOR.PATCH.HOTFIX`）のバージョニング規則は [docs/VERSIONING.md](../../docs/VERSIONING.md)、タグ作成前の検証・公開チェックリストは [docs/RELEASE-CHECKLIST.md](../../docs/RELEASE-CHECKLIST.md) を参照してください。
- **変更履歴：** リリース履歴は [CHANGELOG.md](../../CHANGELOG.md) で管理しています。
- **セキュリティ：** 脆弱性は [SECURITY.md](../../SECURITY.md) に従い非公開でご報告ください。
- **行動規範と権利表記：** [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md) · [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)

### ライセンス

**Source-Available — All Rights Reserved（ソース公開・全著作権留保）。** 個人の非商用利用を目的としたローカルでのクローン・ビルド・実行、および Pull Request 提出のためのリポジトリフォークは許可されています。再配布、商用利用、商用派生サービスのホスティング、またはリブランディングには `catinrage` からの事前の書面による許可が必要です。全文は [LICENSE](../../LICENSE) をご確認ください。
