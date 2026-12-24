# 🏪 FinTetsu（フィン鉄）

> 中小企業の社長として日本全国に出店し、資産日本一を目指すボードゲーム型ブラウザゲーム。
> 店と店を線でつなぐと、3か月ごとの集金日にお金がドミノのように流れこむ。倒産も、同じ線をつたわる。
> ライバルとは、24 種のカードで攻めて、守って、はね返す。PC 向け。

ゲームルールは `docs/game-design-fintech-momotetsu.md`（いまの中核は 19〜20 章）、初期の技術設計は
`docs/fintetsu-impl-design.md` を参照。

## 技術スタック

| 層           | 技術                           |
| ------------ | ------------------------------ |
| ビルド       | Vite                           |
| UI           | React 18 + TypeScript          |
| 3D 盤面      | Three.js（WebGL）              |
| 3D モデル    | Blender（Python で生成 → GLB） |
| 状態管理     | Zustand                        |
| スタイリング | Tailwind CSS                   |

React（DOM）が HUD・コマンド・演出ウィンドウを、Three.js（Canvas）が日本地図・
列車・エフェクトを担う。どちらも同じ `gameStore` を購読し、互いを直接は呼ばない。

## セットアップ

```bash
npm install
npm run dev          # 開発サーバ（http://localhost:5173）
npm run build        # 型チェック + 本番ビルド
npm run preview      # ビルド結果のプレビュー

# 品質チェック（CI と同じ）
npm run typecheck    # tsc 型チェック
npm run lint         # ESLint
npm run format       # Prettier で整形（format:check で確認のみ）
npm test             # Vitest（ルールのテストと、CPU 対戦のシミュレーション）
```

## 操作

| 操作       | キーボード          | ゲームパッド        | マウス / タッチ             |
| ---------- | ------------------- | ------------------- | --------------------------- |
| 進む・選ぶ | 矢印 / WASD         | 十字 / 左スティック | 矢印や光るマスを押す        |
| 決定       | Enter / Space / Z   | A                   | ボタンを押す                |
| もどる     | Esc / X / Backspace | B                   | ✕ ボタン                    |
| マップ     | M                   | Y                   | ドラッグ、ホイール / ピンチ |

移動中は、決定で目的地へ 1 マス（押しっぱなしで連続）、もどるで 1 マス戻る。
ライバルの番は読める速さで進み、クリックか決定で次へ、長押しで早送り、「▶▶」で自分の番まで飛ばせる。
はじめて遊ぶときは、約 2 分のチュートリアルをするか聞く。途中でやめられ（Q キーか画面のボタン）、タイトルからいつでもできる。
迷ったら「おまかせ」（O キー）で、この番の残りを自動で進められる。「ずっと」で続けて、O か Esc で止まる。
遊び方は 1 つだけ。次にやることをふくろうが 1 行で教え、おすすめに印が付く。迷ったら決定ボタンだけでも進める。
設定の「ライバルの番」で、じっくり・ふつう・まとめだけを選べる。集金日の演出も決定で次の場面へ進む。
設定に、揺れと点滅をへらす・文字を大きくするがある。

## 盤面と 3D モデルの作り直し

```bash
# 駅・マス・線路 → src/game/boardData.ts
node scripts/build-board.mjs

# 3D モデル・立ち絵・アイコンをまとめて作り直す（Git Bash などで）
# 引数は Blender の場所。PATH が通っていれば省略できる
sh blender/build.sh "/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"

# アイコンを一部だけ描き直す（.blend を作り直したあとに）
blender --background blender/fintetsu.blend --python blender/render_portraits.py -- 0/1 ic_link,ic_booster
```

| ファイル              | 中身                                                      |
| --------------------- | --------------------------------------------------------- |
| `kit.py`              | 部品と材質、陰影の焼き込み                                |
| `build_assets.py`     | 盤面・列車・店・駅。ほかのファイルも読み込む              |
| `scenery.py`          | 街並み・名所・名物・乗り物・生き物                        |
| `people.py`           | 社長 4 人（体・頭・腕・表情の部品）と案内役のふくろう駅長 |
| `akajin.py`           | アカジンの7つの姿（体・腕・表情を別部品に）               |
| `heroes.py`           | 列車・駅・店・名所・街並み                                |
| `squares.py`          | マスの台・記号・小物、特別なマスの建物                    |
| `icons.py`            | メニューとカードのアイコン                                |
| `render_portraits.py` | 立ち絵とアイコンを `public/img/*.webp` に描画             |

生成物はコミットしてあるので、遊ぶだけなら Blender は不要。

## 品質ゲート（CI）

`.github/workflows/ci.yml` が push / PR 時に **型チェック → lint → format:check →
テスト → ビルド** を実行する。ローカルでは上記スクリプトで同じ検証ができる。

## 実装の進捗（コーディング開始順序）

- [x] **Step 1** Vite + React + TypeScript プロジェクト作成
- [x] **Step 2** Phaser 3 を React に埋め込む（`usePhaserGame` hook）
- [x] **Step 3** MapLayer で都市ノード＋路線を描画（ネオングロウ込み）
- [x] **Step 4** ネオングロウの拡張（自社路線の色染め）
- [x] **Step 5** Zustand でゲーム状態の骨格（`store/gameStore.ts`）
- [x] **Step 6** サイコロ → コマ移動ループ（`PieceLayer` + `pathfind`）
- [x] **Step 7** 支店設立・強化・手数料徴収・収益（`branchSpec` + 経済ロジック）
- [x] **Step 8** React サイドパネル（全プレイヤー資産・拠点一覧）
- [x] **Step 9** イベントカードシステム
- [x] **Step 10** CPU AI（ペルソナベース・`useCpuController`、難易度3段階）
- [x] **Step 11** ゲームセットアップUI（CPU数・難易度・ターン数選択）
- [x] **Step 12** 勝利判定・リザルト画面（1億円達成 / 最終ターン、資産推移グラフ付き）
- [x] **Step 13** 連鎖倒産の中核（取引信用・自己資本比率・連鎖倒産）★最小スライス
- [x] **Step 14** 経営投資レイヤー（補助金・経営支援SaaS・DX化）
- [x] **Step 15** ゲームデザイン v0.5（目的地レース・掛け取引・時価評価・売却・20/30/40ターン制）
- [x] **Step 16** 銀行借入システム・M&A・セーブ/ロード
- [x] **Step 17** ゲームログ・生成BGM/SE
- [x] **Step 19** 画と演出の強化 v0.7（立体の山と街並み・名所、昼夜と天気、
      社長と案内役の立ち絵、目的地の抽選、花火、新聞風の決算、8 曲の音楽、画質設定）
- [x] **Step 18** 3D 盤面・すごろくルール刷新 v0.6（Phaser → Three.js + Blender、
      マス・手札・アカジン・決算、キーボード / ゲームパッド / タッチ操作）
- [x] **Step 20** 決済ドミノ v0.8（取引線・締め日の倍率と連鎖倒産、支払いの選択、
      倒産からの再建、1 年決戦、きょうの決戦、結果カード）
- [x] **Step 21** カードの攻防 v0.9（307 マスの盤面、空港・温泉・カード売り場・大福引、
      カード 24 種、物件を直接買う駅画面、PC 前提の操作）

> **設計の方向転換：** 中核を「物件収集すごろく」から
> **連鎖倒産（取引先倒産→売掛金焦げ付き）** へ作り直し（v0.2）、
> 世界観を **「中小企業の社長」** に再構成（v0.3）、
> **経営投資レイヤー（補助金・経営支援SaaS・DX化）** を追加（v0.4）、
> **目的地レース・掛け取引・時価評価** で中核を発火させる全面リバランス（v0.5）。
> 詳細は `docs/game-design-fintech-momotetsu.md` 13〜20章。

## ディレクトリ構成

```
blender/          3D モデルと立ち絵の生成スクリプト
scripts/          盤面データの生成スクリプト
public/models/    board.glb（生成物）
public/img/       立ち絵（生成物）
public/audio/     音楽と効果音（すべて CC0。出どころは CREDITS.md）
src/
├── App.tsx       画面の組み立て
├── components/   HUD・コマンド・演出・モーダル（Window.tsx が共通部品）
├── input/        仮想ボタン入力（キーボード / パッド / タッチ共通）
├── game3d/       Three.js の盤面（World / Terrain / Train / Assets）
├── game/         ルールとデータ（盤面・暦・手札・カードの攻防・特別なマス・決済ドミノ・財務・CPU の考え方）
├── store/        gameStore（進行）/ viewStore（表示）/ 設定 / 戦績
├── hooks/        CPU 操作・音・戦績
└── audio/        BGM・効果音（録音の再生と、使えないときの合成）
```

開発時は `window.__gameStore`（状態）と `window.__FINTETSU__.debug()`
（描画数・列車の位置）をコンソールから使える。

## デザイントークン

UI の色とフォントは `tailwind.config.js`、会社カラーと駅の色は
`src/game/theme.ts`、3D モデルの色は `blender/build_assets.py` にある。
