# TERRA LIVE — リアルタイム地球観測コマンドセンター

**▶ Live: https://roj-share-x7.github.io/terra-live/**

地球で「今この瞬間」起きていることを1画面で監視する、ブラウザベースのミッションコントロール。
回転・ズーム可能な3D地球儀の上に、**すべて実データ**の4つのライブレイヤーを重ねて可視化します。

![desktop](shots/hero_desktop.png)

## レイヤーとデータソース（全てAPIキー登録不要）

| レイヤー | 内容 | ソース | 更新間隔 |
|---|---|---|---|
| 🔴 SEISMIC | 過去24時間の全地震。マグニチュード連動の波紋エフェクト、色分けドット | [USGS all_day GeoJSON](https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson) | 60秒 |
| 🟢 SPACE WX | Kp指数ゲージ（G-スケール）、太陽風（速度/密度/IMF Bz・Bt）、OVATIONオーロラ帯予測のパーティクル描画、太陽風ストリーム | [NOAA SWPC](https://services.swpc.noaa.gov/)（Kp 1分値+3時間値 / plasma・mag 1-day / ovation_aurora_latest） | 90秒 / オーロラ5分 |
| 🟠 NEO WATCH | 今週接近する地球近傍小惑星。**実軌道6要素からケプラー方程式を解いて地心相対軌道を3D描画** | [NASA NeoWs](https://api.nasa.gov/)（DEMO_KEY、登録不要） | 6時間（キャッシュ） |
| 🔵 ISS | ISS現在位置（5秒毎）+ 軌道トラック（±47分をサンプリング） | [wheretheiss.at](https://wheretheiss.at/) | 5秒 / トラック10分 |

各レイヤーはパネルヘッダのスイッチでオン/オフ。地震ドット・小惑星マーカー・ISSはクリックで詳細パネルが開きます。

## 主な機能

- **24時間タイムライン再生** — 下部スライダーで過去24時間をスクラブ/再生（×600/×1800/×5400）。
  地震はGPUシェーダ側で時刻フィルタされ、再生中にイベント発生時刻を跨ぐと波紋が発火。
  Kp・太陽風の計器類もその時刻の値を表示し、**昼夜ターミネーターも再生時刻の実太陽位置**で動きます。
- **実天文計算** — 太陽位置（赤緯/均時差込み）、GMST恒星時、黄道→赤道座標変換、ケプラー伝播、
  地球軌道暦（JPL近似要素）をすべて自前実装。テストでwheretheiss.atの太陽直下点と1°以内で一致することを実データ検証。
- **管制室UI** — ベクターホログラム地球儀（Natural Earth 110m実地理データの海岸線+陸ドットマトリクス）、
  IBM Plex Mono数値、コーナーブラケット付きパネル、フィード健全性チップ、イベントログ。
- **モバイル対応** — 880px以下でパネルはドロワー化（☰）、詳細はボトムシート、タッチ操作（OrbitControls）。

## 起動方法

要件: Node.js 18+（fetch内蔵）。ビルド不要・依存パッケージゼロ。

```sh
npm start          # → http://localhost:8421
# ポート変更: PORT=3000 npm start
```

> **Note**: `start` スクリプトが `node -e "import('./server.js')"` という形なのは意図的です。
> このプロジェクトのように**パスに非ASCII文字（地球観測）を含むディレクトリ**では、
> Windows の Node 22 がエントリスクリプトの直接実行時にクラッシュする環境があり、
> 動的importを経由することで回避しています。

## テスト

```sh
npm test           # node --test（31テスト）
```

- `geo.test.mjs` — 座標変換・GMST（J2000基準値）・太陽位置（至点/分点の赤緯）・point-in-polygon
- `orbital.test.mjs` — ケプラー解法（高離心率収束）・地球軌道暦・**NASA公表の接近距離を二体伝播で5%以内に再現**
- `usgs.test.mjs` / `swpc.test.mjs` / `iss.test.mjs` / `neo.test.mjs` — **実APIを叩く統合テスト**。
  値域・鮮度・ソート保証・物理的整合性（ISS地上速度≈7.7km/s等）を検証

※ 統合テストは実エンドポイントに接続します。`neo.test.mjs` はDEMO_KEYのクォータ（30req/時/IP）を
消費するため、短時間に繰り返すと `HTTP 429` で失敗します（仕様通りの挙動）。
`NASA_API_KEY` 環境変数で自分のキーを使えます。

## レート制限とフォールバック設計

- 共通fetcher: タイムアウト（12s）+ 指数バックオフ付きリトライ + URL毎の最小間隔ガード
- フィード障害時は**最後に取得できた実データを保持**し、ヘッダのチップが `STALE`（黄）/`DOWN`（赤）に変化。
  ダミーデータへの差し替えは一切しません
- NeoWs（DEMO_KEY: 30req/時・50req/日）対策:
  - フィードはlocalStorageに6時間キャッシュ、軌道要素は7日キャッシュ
  - 軌道lookupは最接近10天体のみ・400ms間隔・429検出で即中断→20分後に自動リトライ
  - 自前キー利用: `http://localhost:8421/?nasa_key=YOUR_KEY`（localStorageに保存される）
- SWPCの3時間Kp製品はオブジェクト配列/ヘッダ付き二次元配列の両形式に対応（過去に両方の配信実績があるため）

## アーキテクチャ

```
index.html            importmap（three → vendor/）+ パネルDOM
server.js             依存ゼロの静的サーバー（/__shot は開発用キャンバスキャプチャ受け口）
js/
  main.js             起動シーケンス・マスタークロック（タイムライン進行）
  scene.js            renderer/camera/OrbitControls/レイキャストピッキング/フレームループ
  globe.js            海洋シェーダ（昼夜・黎明帯）/海岸線/陸ドット/大気/星空/太陽
  store.js            状態 + イベントバス
  feeds.js            フィードスケジューラ（健全性管理・キャッシュ・リトライ）
  data/               fetcher + USGS/SWPC/NeoWs/ISS のfetch&parse（Node/ブラウザ両用）
  util/               geo（測地・太陽・GMST）/ orbital（ケプラー）/ format
  layers/             earthquakes / spacewx / asteroids / iss
  ui/                 hud / panels / detail / timeline
data/ne_110m_land.json  Natural Earth 110m 陸地ポリゴン（実地理データ）
vendor/               three.js 0.180（ローカル化、CDN非依存）
tests/                node:test スイート
```

### 設計メモ

- **小惑星軌道の3D化**: NeoWs lookupの軌道6要素（a, e, i, Ω, ω, M₀, n, epoch）から
  ケプラー方程式をニュートン法で解き、日心黄道座標 → 地球暦差分で地心ベクトル →
  赤道座標(RA/Dec) → GMSTで地球固定系へ回転。シーンでは慣性系グループを毎フレーム
  `-GMST` 回転させており、**方向は実物理・動径のみ対数圧縮**（パネルに明記）。
- **タイムラインのGPUフィルタ**: 地震ドットは`aTime`属性を持ち、シェーダで`uT`と比較して
  表示/輝度を決めるため、スクラブしてもジオメトリ再構築が発生しない。
- **Bz連動オーロラ**: IMF Bzが南向き（負）に振れるとオーロラ輝度が実データ連動で増光。

## スクリーンショット

`shots/` に自己検証用キャプチャ:

| ファイル | 内容 |
|---|---|
| `hero_desktop.png` | デスクトップ全景（全フィードLIVE） |
| `final_mobile.png` | モバイル 390×844 |
| `boot.png` | 起動シーケンス（アップリンク確立ログ） |
| `canvas_aurora.jpg` | 北極オーロラオーバル（OVATION実データ） |
| `canvas_pacific2.jpg` | 西太平洋の地震帯 + 小惑星 530520 の実軌道 |
| `canvas_replay.jpg` | タイムライン再生中（T−19:51、波紋発火・ターミネーターも再生時刻） |

## クレジット

データ: USGS Earthquake Hazards Program / NOAA SWPC / NASA NeoWs / Where The ISS At? / Natural Earth。
本アプリは観測・予報データの可視化であり、防災判断には公式情報を使用してください。
