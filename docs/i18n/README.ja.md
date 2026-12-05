<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**TypeScript + Bun でゼロから構築し、手書きの WebGL2 と WebAudio を備えたモダンな 2.5D 見下ろし型タクティカルシューター兼サーバーサイド・スクリプタブルゲーム基盤——サードパーティ製ゲームエンジンは一切不使用。**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · **日本語** · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Português (BR)](./README.pt-BR.md) · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Scrim メインメニュー](../../docs/media/main-menu.png)

---

## Scrim の特長

Scrim は、古典的なトップダウン・タクティカルシューターの明快な戦術性に、独自の 2.5D レンダリングパイプライン、空間音響シンセシス、ビット単位で一致する決定論的シミュレーション、そしてサーバーサイドのサンドボックス型スクリプト SDK を融合させたプラットフォームです。ソロプレイ、LAN 対戦、専用サーバーのすべてが同一のサーバー権威型アーキテクチャ上で動作します。

| 基盤技術 | 特徴と機能 |
| --- | --- |
| **手書き WebGL2 2.5D エンジン** | タイル高度場に対するレイキャストで壁を描画する俯瞰パースペクティブカメラ。統一された 2.5D 視線・遮蔽・しゃがみ判定（立ち姿勢では高さ 0.95 m の低遮蔽越しに射撃でき、しゃがむと完全に遮蔽へ隠れる）、リアルタイム太陽光と影付き動的ライト、動的天候（風・霧・雨・嵐・雪・吹雪）および昼夜・月光サイクル、プロシージャル SDF キャラクター＆マテリアル、6 段階ブルーム、ACES トーンマッピング、衝撃波歪み、フィルムグレイン、さらに WebGL コンテキストロスト時の自動復旧を実装。 |
| **手書き WebAudio 空間音響エンジン** | 銃声・着弾音・環境音をランタイムで完全シンセサイズ。プール管理された HRTF 3D パンニング（方向感のある足音や空間手がかり）、壁面による音響遮蔽・エコー反射タップ、距離遅延と空気減衰、動的天候／アンビエンスベッド、そして `NaN` やフィルタ発散を検知してマスターチェーンを自動再構築する自己修復型オーディオガード（`src/audio/guard.ts`）を搭載。 |
| **ビット完全一致の 64 Hz シミュレーション** | `Math.random`・`Date`・`performance.now` を一切排した純粋シード駆動シミュレーション。IEEE-754 `fdlibm` 移植の `smath`（`src/core/smath.ts`）により、Bun/JavaScriptCore と V8 間で物理・戦闘結果がビット単位で一致。シーク対応のコンパクトな gzip 圧縮リプレイ（`.scrim-replay`）やバイト完全一致のゴールデンマスター回帰テストを支えています。 |
| **サーバー権威型ネットワーキングと運用** | 信頼性のある WebSocket レーン上のバイナリプロトコルに、48 ビットセッショントークンとパス検証チャレンジを備えたデスクトップ向け非信頼 UDP データグラムレーンを併用（UDP 非対応環境では WebSocket へ自動フォールバック）。クライアントサイド予測＆リコンシリエーション、ラグ補償、サーバー側での厳密なクライアント別フォグ・オブ・ウォー関心フィルタリング、CS スタイルのサーバーコンソール、`server.cfg`、`rcon` に対応。 |
| **サーバーサイド TypeScript SDK** | スクリプトごとに独立した QuickJS-NG WebAssembly サンドボックスを起動し、割り込み回数ベースの決定論的 CPU 予算と厳格なメモリ上限を強制。カスタム武器・ルール・64 種の `before*`/`after*` フック・HUD ウィジェット・カスタムアクション・ボット制御・オプトイン非同期 HTTP・スクリプト専用 SQLite 永続化を記述可能。クライアントへは検証済みデータのみを送信し、信頼できないコードは一切配布しません。 |

---

## ゲームモード＆カスタムゲーム

Scrim には標準搭載のタクティカルモードに加え、公開 SDK 上で構築された本格的なスクリプト製カスタムゲームが同梱されています。

### 標準ゲームモード

| モード | ID | デフォルトマップ | 概要 |
| --- | --- | --- | --- |
| **Tutorial** | `tutorial` | `dust-yard` | 移動・反動制御・グレネード・2.5D 遮蔽・視界と音・特殊装備を学べる全 14 レッスンのソロチュートリアル。 |
| **Sandbox** | `sandbox` | `dust-valley` | 全武器・車両・固定機銃／迫撃砲・クアッドコプタードローン・建築・Arcana アイテムと `F1` ルール／支給パネルが自由に使える諸兵科連合サンドボックス。 |
| **Team Deathmatch** | `tdm` | `dust-yard` | キル上限または制限時間（デフォルト 25 キル／10 分）を競うチーム対戦。 |
| **Deathmatch** | `dm` | `dust-yard` | 敵の視線を避けてマップ全域へ動的にリスポーンする個人戦（デフォルト 15 キル先取）。 |
| **Elimination** | `elimination` | `dust-yard` | 1 ラウンド 1 ライフ制のチーム戦（標準 8 ラウンド先取／ショート 4 ラウンド先取）。ラウンド制モードの基盤。 |
| **Strike** | `strike` | `dust-strike` | 経済システム・購入ゾーン・購入メニュー・ハーフタイム陣営交代を備えた 5v5 競技爆破モード。サンドボックスツールは無効（`strike-practice` でツールと無限資金を利用可能）。 |
| **Heist** | `heist` | `depot` | ソロ夜間ステルス。ピック・スモーク・ノイズメーカーのみを携え、9 人の警備員が巡回する倉庫へ潜入し、毎回配置が変わる金庫を破って光と音を避けながら脱出。 |
| **Capture the Flag** | `ctf` | `dust-yard` | 4v4 フラッグ争奪戦（標準 3 本先取／クイック／ロング）。旗持ち追跡、接触帰還、役割別ボット AI を搭載。 |
| **Nightfall** | `nightfall` | `depot` | 夕暮れから夜明けまで（7 分間）生き延びるサバイバル。仲間から感染体 Hollow が発生し、光は奴らを減速させ、フレアは焼き、闇は傷を癒やす。 |
| **Beacon** | `beacon` | `dust-yard` | 夕闇の中で 60 秒ごとに移動する強力な光円を奪い合う陣取り戦。光の中に留まると得点できるが、遠方からも姿が露わになる。 |
| **Base War** | `basewar` | `old-town` | 見下ろし型コマンダーモード。スポナーと防衛タレットを建設し、3 レーンへ各陣営最大 200 体のユニットを進軍させ、前線パッドを制圧して敵 HQ シールドを破壊。味方ユニットへの直接憑依も可能。 |

### 同梱スクリプト製カスタムゲーム

| カスタムゲーム | ID | マップ | 概要 |
| --- | --- | --- | --- |
| **Deadwatch** | `deadwatch` | `quarantine` | 1〜4 人用のエンドレス感染者ウェーブサバイバル。103 種の武器庫オファー、76 ノードのタレントツリー、24 モジュールの強化グラフ、5 種の護衛ドローン、雇用可能な Operative を実装（[詳細](../../examples/deadwatch/README.md)）。 |
| **Wildcard** | `wildcard` | `wildcard` | *The Circuit* の専用ステージで 22 種のミニゲーム（Frag Factory、Golden Shot、Rocket Rumble、Arms Race、Kingpin、Hot Potato など）を毎ラウンド抽選する 8v8 パーティー殲滅戦（[詳細](../../examples/wildcard/README.md)）。 |
| **Shardfall** | `shardfall` | `meridian` | デュエリスト／イニシエーター／コントローラー／センチネルの計 10 ヒーロー、3 列構成のアイテムショップ、シャード確保目標を備えた 5v5 ラウンド制ヒーローシューター。練習用 `shardfall-demo` も同梱（[詳細](../../examples/shardfall/README.md)）。 |
| **Doghouse** | `doghouse` | `doghouse` | 96 個のランダム装備抽選セル、生存者ロードアウト引き継ぎ、Raiders 陣営の C4 爆破目標を備えた 8v8 専用サーバー向け殲滅アリーナ（[詳細](../../examples/doghouse/README.md)）。 |

### 同梱マップ一覧

`dust-valley`（192 × 128 m・デフォルト） · `dust-yard`（64 × 48 m） · `dust-strike`（90 × 80 m） · `depot`（128 × 48 m） · `old-town`（208 × 120 m） · `quarantine`（82 × 70 m） · `wildcard`（150 × 201 m） · `meridian`（72 × 48 m） · `doghouse`（63 × 57 m）

---

## クイックスタート

### 前提条件

- **[Bun](https://bun.sh/) `1.4.2`** —— `.bun-version` に厳密固定されています（`tests/toolchain.test.ts` がバージョン一致を検証します）。

### ブラウザ開発

```bash
bun install
bun run dev
```

WebGL2 対応のデスクトップブラウザで `http://localhost:3000`（または `.env` の `PORT` 指定先）を開きます。既定では**メインメニュー**が表示されますが、URL クエリを指定すれば任意のマッチへ直接入れます：

```text
http://localhost:3000/?mode=strike&map=dust-strike&bots=4v5
http://localhost:3000/?mode=tdm&map=dust-yard&bots=3v3&difficulty=hard&weather=rain&time=22
http://localhost:3000/?menu=0                                  # メニューを飛ばして既定のサンドボックスを開始
http://localhost:3000/?menu=1                                  # 他オプションに関係なくメインメニューを表示
http://localhost:3000/?join=ws://192.168.1.20:4477&name=Ada    # サーバーへ直接参加
```

### デスクトップアプリ（主力クライアント）

**Electron デスクトップアプリ**（`desktop/`）が主力クライアントです。Windows では **ANGLE Vulkan**（Chrome の D3D11/FXC で数分かかるシェーダーコンパイルを 4〜7 秒に短縮、ドライバ非対応時は自動で D3D11 へフォールバック）、Linux では **ANGLE OpenGL**、macOS では **ANGLE Metal** を使用し、ディスプレイのネイティブリフレッシュレートで描画します。

```bash
bun run desktop:build             # ゲーム＋サーバーをビルドし Windows x64 版をパッケージング（release/Scrim-win32-x64/）
bun run desktop:install           # %USERPROFILE%\Scrim\ へインストール＆デスクトップショートカット作成（Windows / WSL）
bun run desktop:build:linux       # Linux x64 リリースをパッケージング（release/Scrim-linux-x64/Scrim）
bun run desktop:build:demo        # Windows デモ版をパッケージング（単体サーバーバイナリ除外）
bun run desktop:build:demo:linux  # Linux デモ版をパッケージング
```

> **ヒント：** デスクトップアプリに `--dev` を渡すと Vulkan 上でローカルの `bun run dev` サーバーへ接続できます。`--query=mode=strike&map=dust-strike` を渡せばマッチへ直接起動します。

### 専用サーバーとホスト機能

アカウント登録や外部マッチメイキングサーバーは不要で、アドレス指定だけで接続できます。

- **デスクトップアプリからホスト：** **Main Menu › Host a game** を開き、モード・マップ・チーム人数・ポート（既定 `4477`）を選んで **Host** をクリック。ポーズメニュー（`Esc`）に共有用アドレスとワンクリックコピーが表示されます。フレンドは **Main Menu › Join a server** から参加できます。
- **ヘッドレス専用サーバーの起動：**

```bash
bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
bun run server --config=examples/doghouse/server.json
bun run server:build              # スタンドアロンバイナリをビルド：release/server/scrim-server(.exe)
```

インターネット越しにプレイする場合は、同一ポートで **TCP**（WebSocket 信頼レーン）と **UDP**（デスクトップ用データグラムレーン）を開放してください。UDP が閉じている環境でもデスクトップ・ブラウザ双方とも WebSocket へ自動でフォールバックします。サーバーは `http://<host>:<port>/status` でリアルタイム JSON ステータスを返し、`server.cfg`、`SCRIM_ADMIN_TOKEN`、`rcon`、gzip リプレイ自動保存に対応しています。詳細は [server/README.md](../../server/README.md) を参照してください。

---

## 基本操作

すべての操作は **Settings › Controls** から自由に変更できます（キーボード・マウス・ゲームパッド対応）。

| 入力 | 操作 |
| --- | --- |
| `W A S D` / マウス | 移動 / エイム（カメラがカーソル方向へ先読み移動） |
| 左クリック / 右クリック | 射撃・グレネード投擲 / セカンダリアクション（スコープ、射撃モード切替、サプレッサー着脱、近接強攻撃、ライオットシールド構え切替） |
| `1`–`4`, `6`, `7`, `Q`, ホイール | メイン武器、サイドアーム、近接、グレネード、設置装備（地雷・サッチェル・弾薬箱・ドローン）、消耗品（包帯・医療キット）、武器切替 |
| `R` / `E` / `G` | リロード / インタラクト（武器・ドア・機銃陣地・迫撃砲・車両・ドローン・爆弾解除） / アイテム投棄 |
| `C` / `Shift` | 低遮蔽の後ろへしゃがむ（無音・高精度） / 静かに歩く |
| `F` / `N` / `X` | フラッシュライト / ナイトビジョン・サーマルゴーグル / ガスマスク |
| `Z` または中クリック | タクティカルピン＆ピンホイール（味方に共有され、味方ボットも応答） |
| `B` / `M` / `Tab` / `P` | 購入メニュー（Strike・Deadwatch・Shardfall） / チーム＆観戦メニュー / スコアボード / レーダーズーム |
| `F1` / `` ` `` / `Esc` | サンドボックスパネル / コンソール / ポーズ＆設定 |

---

## スクリプティング＆カスタムゲーム開発

Scrim の **SDK v1.15.0** は、隔離された **QuickJS-NG WebAssembly** ランタイム上でサーバーサイド TypeScript / JavaScript を実行します。スクリプトは 64 Hz の決定論的ティック内で動作し、完全再生のためリプレイファイルへ自動的に埋め込まれます。クライアントへ実行コードが送られることはありません。

```ts
import { command, hook, on, say } from "scrim";

// ダメージ確定前に介入して値を変更
hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

// 完了したシミュレーションイベントに反応
on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

// チャットコマンドまたはオペレーターコマンドを登録
command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

専用サーバーでスクリプトを実行：

```bash
bun run server --mode=dm --map=dust-yard --script=examples/scripts/gun-game.ts
```

- **完全な TypeScript 型定義：** [types/scrim.d.ts](../../types/scrim.d.ts)
- **SDK ガイド：** [64 種のライフサイクル＆ゲームプレイフック](../../docs/scripting-hooks.md) · [アクション・ウィジェット・コンテンツ変種 API](../../docs/scripting-power-api.md) · [スクリプト専用 SQLite 永続化](../../docs/scripting-sqlite.md) · [サーバー非同期 HTTP](../../docs/scripting-http.md) · [爆弾＆環境オブジェクティブ](../../docs/scripting-objectives.md)
- **サンプル集：** [examples/](../../examples/) —— 本格モード（[deadwatch](../../examples/deadwatch/)、[wildcard](../../examples/wildcard/)、[shardfall](../../examples/shardfall/)、[doghouse](../../examples/doghouse/)）および単体スタータースクリプト（[examples/scripts/](../../examples/scripts/)）。

---

## アーキテクチャとリポジトリ構成

```text
scrim/
├── index.ts                  # Bun 開発＆本番静的 HTTP エントリーポイント
├── src/
│   ├── sim/                  # 純粋・決定論的 64 Hz シミュレーション（状態・物理・2.5D LOS・モード・ボット・関心管理）
│   ├── core/                 # smath (fdlibm)・シード RNG ストリーム・イベント・入力・ビルドゲート
│   ├── render/               # 手書き WebGL2 レンダラー・GLSL シェーダー・遮蔽・ライティング・Bloom/ACES
│   ├── audio/                # プロシージャル WebAudio エンジン・HRTF 空間化・壁エコー・自己修復ガード
│   ├── client/               # 読み取り専用レプリカ駆動・クライアントシステム・IK リグ・外観・予測補間
│   ├── net/                  # バイナリ線プロトコル・デルタ圧縮・WebSocket ＆ UDP データグラムレーン
│   ├── server/               # 権威 MatchServer・関心投影・席割り当て・チャット・管理コンソール
│   ├── script/               # QuickJS-NG WASM サンドボックス・ホストブリッジ・ゲスト SDK・SQLite/HTTP 連携
│   ├── maps/                 # データ駆動マップレジストリ＆プロシージャルマップビルダー
│   ├── custom-games/         # 同梱カスタムゲーム用バンドル済み SDK スクリプト
│   ├── replay/               # .scrim-replay gzip エンコーダー・ヘッダー検証・シーク機能
│   └── ui/                   # メインメニューシェル・設定・コンソール・HUD・レーダー・スコアボード・ショップ
├── server/                   # ヘッドレス専用サーバー CLI・設定ローダー・RCON・UDP ホスト
├── desktop/                  # Electron メインプロセス・ANGLE GPU 選択／フォールバック・ホスト連携・パッケージャー
├── examples/                 # 同梱カスタムゲームソース＆スタータースクリプト
├── types/                    # 生成済み公開スクリプト SDK 型宣言（scrim.d.ts）
├── tools/                    # 本番バンドラー・リプレイ CLI・Playwright GPU スクリーンショット検証・マージゲート
├── tests/                    # 全テストスイート＋バイト完全一致ゴールデンマスター回帰データ
└── docs/                     # アーキテクチャ契約・プラットフォーム計画・スクリプト仕様・多言語 README
```

- **契約およびエンジン仕様：** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- **プラットフォーム計画と設計判断：** [docs/plan/README.md](../../docs/plan/README.md)
- **コードベース参照マップ：** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## テストと検証

| コマンド | 目的 |
| --- | --- |
| `bun run check` | 完全グリーン検証：型チェック＋全テストスイート＋本番ビルド（`dist/`）。 |
| `bun run typecheck` | ゲーム本体・`desktop/`・同梱カスタムゲームに対する TypeScript 7 型チェック。 |
| `bun run test` | 8 並列ワーカーで全テストスイートを実行（約 5 秒）。 |
| `bun run test:wire` | シリアライズ済みバイナリ通信・ネットワーク統合テストを全件実行。 |
| `bun run desktop:build:check && bun run desktop:check` | デスクトップ版をビルドして起動検証（GPU コンポジット・シェーダー・FPS を確認）。 |
| `bun run desktop:sound` | デスクトップアプリをミュートで 1 分間スクリプト再生し、オーディオバス計測とガードを検証。 |
| `bun run desktop:net` / `bun run desktop:host` | 複数デスクトップアプリ間の実ネットワーク対戦およびアプリ内ホスト／参加 E2E 検証。 |
| `bun tools/replay.ts record <file> [mode] [map] [bots] [sec]` | ヘッドレスで決定論的マッチリプレイを録画。 |
| `bun tools/replay.ts check <file>` | `.json` または `.scrim-replay` を再生し、記録されたすべての状態ハッシュを検証。 |
| `bun tools/shot.ts <scenario> <outDir>` | Playwright ハーネスで GPU 描画の検証スクリーンショットを取得。 |

---

## コントリビューション・セキュリティ・変更履歴・ライセンス

- **コントリビューション：** 開発ワークフロー、コーディング規約、および Pull Request 時に必要なコントリビューターライセンス許諾については [CONTRIBUTING.md](../../CONTRIBUTING.md) をご覧ください。
- **行動規範：** コミュニティへの参加は [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md) に従います。
- **セキュリティ：** 脆弱性の報告は [SECURITY.md](../../SECURITY.md) に沿って責任ある開示をお願いします。
- **変更履歴：** リリース履歴と主な変更点は [CHANGELOG.md](../../CHANGELOG.md) で管理しています。
- **サードパーティ表記：** 同梱依存ライブラリおよびフォントの権利表記は [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md) に記載しています。

### ライセンス

**Source-Available — All Rights Reserved（ソース公開・全著作権留保）。** 個人の非商用利用を目的としたローカルでのクローン・ビルド・実行、および Pull Request 提出のためのリポジトリフォークは自由に行えます。再配布、商用利用、商用派生サービスのホスティング、またはリブランディングには `catinrage` からの事前の書面による許可が必要です。全文は [LICENSE](../../LICENSE) をご確認ください。
