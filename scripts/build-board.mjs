/**
 * 格子の盤面を生成する。
 *   node scripts/build-board.mjs   →  src/game/boardData.ts
 *
 * 1. 下の STATIONS（実在都市の緯度経度と名産）を投影し、格子点に吸着させる
 * 2. 相対近傍グラフで「つなぐべき駅の組」を決める
 * 3. 各組を格子上の A*（曲がり角・並走・海上にペナルティ）で敷設する。
 *    既設線路への合流は安いので、自然に分岐マスが生まれる
 * 4. 線路が通った格子点がすべて「マス」になる（駅 / プラス / マイナス / カード）。
 *    SPECIALS に近いマスは、空港・温泉・カード売り場・福引になる
 *
 * 辺はすべて上下左右の隣接マス同士なので、十字キーの方向と必ず一致する。
 * 乱数は使わない（座標ハッシュのみ）ため、同じ入力からは同じ盤面ができる。
 */
import fs from 'node:fs';

const CELL = 36;
/** coastline.json と同じ投影（等距円筒）。 */
const project = (lat, lng) => [
  1436 + (lng - 139.69) * 109.3,
  1433 - (lat - 35.69) * 135.2,
];
/** 沖縄は遠すぎるので、海岸線・駅とも本土側へ寄せる（地図の別枠表示に相当）。 */
const OKINAWA = { minY: 2300, dx: 70, dy: -430 };

// id, 名前, 緯度, 経度, タイプ(u/a/r), 人口指数, 産業指数, 名産・店の種類
const STATIONS = `
wakkanai 稚内 45.41 141.67 r 38 40 かに
rumoi 留萌 43.94 141.64 r 25 32 数の子
asahikawa 旭川 43.77 142.36 u 66 58 しょうゆラーメン
shibetsu 士別 44.18 142.40 r 20 32 ひつじ
mombetsu 紋別 44.35 143.35 r 24 35 ほたて
abashiri 網走 44.02 144.27 r 32 38 流氷グルメ
nemuro 根室 43.33 145.58 r 25 34 さんま
kushiro 釧路 42.98 144.38 a 45 48 炉端焼き
kitami 北見 43.80 143.89 a 42 50 たまねぎ
obihiro 帯広 42.92 143.20 a 48 62 豚丼
furano 富良野 43.34 142.38 a 34 50 ラベンダー
sapporo 札幌 43.06 141.35 u 96 85 みそラーメン
otaru 小樽 43.19 140.99 u 50 52 ガラス細工
tomakomai 苫小牧 42.63 141.60 u 48 66 ほっき貝
muroran 室蘭 42.32 140.97 u 36 60 やきとり
hakodate 函館 41.77 140.73 u 62 58 いか料理
urakawa 浦河 42.17 142.77 r 18 30 競走馬
aomori 青森 40.82 140.74 a 62 55 りんご
mutsu むつ 41.29 141.18 r 22 34 まぐろ
hachinohe 八戸 40.51 141.49 a 46 58 せんべい汁
hirosaki 弘前 40.60 140.46 a 42 48 アップルパイ
akita 秋田 39.72 140.10 a 62 56 きりたんぽ
morioka 盛岡 39.70 141.15 a 63 55 わんこそば
odate 大館 40.27 140.56 r 28 42 比内地鶏
miyako 宮古 39.64 141.95 r 26 34 うに
kitakami 北上 39.29 141.11 a 38 58 南部鉄器
kesennuma 気仙沼 38.91 141.57 r 28 44 ふかひれ
sendai 仙台 38.27 140.87 u 90 80 牛たん
yamagata 山形 38.24 140.36 a 61 54 さくらんぼ
yonezawa 米沢 37.92 140.12 a 40 52 米沢牛
sakata 酒田 38.91 139.84 a 34 46 庄内米
fukushima 福島 37.75 140.47 a 61 56 もも
koriyama 郡山 37.40 140.36 u 60 64 薄皮まんじゅう
aizu 会津若松 37.49 139.93 r 34 42 赤べこ
iwaki いわき 37.05 140.89 u 46 58 めひかり
niigata 新潟 37.92 139.04 a 78 68 コシヒカリ
sado 佐渡 38.02 138.37 r 20 28 金細工
nagaoka 長岡 37.45 138.85 a 44 56 花火
joetsu 上越 37.15 138.24 a 42 54 笹団子
utsunomiya 宇都宮 36.55 139.88 u 72 74 ぎょうざ
mito 水戸 36.37 140.47 a 64 62 納豆
maebashi 前橋 36.39 139.06 a 62 60 焼きまんじゅう
omiya 大宮 35.91 139.62 u 80 74 盆栽
tokyo 東京 35.69 139.75 u 100 100 江戸前寿司
chiba 千葉 35.61 140.12 u 78 76 落花生
choshi 銚子 35.73 140.83 a 28 44 しょうゆ
tateyama 館山 34.99 139.86 r 26 34 びわ
yokohama 横浜 35.44 139.64 u 98 90 中華まん
kofu 甲府 35.66 138.57 a 62 54 ぶどう
numazu 沼津 35.10 138.86 u 48 60 あじの干物
nagano 長野 36.65 138.19 a 66 58 信州そば
matsumoto 松本 36.24 137.97 a 46 52 山賊焼き
iida 飯田 35.51 137.82 r 30 46 水引細工
shizuoka 静岡 34.98 138.38 a 76 72 お茶
hamamatsu 浜松 34.71 137.73 u 70 82 うなぎ
toyohashi 豊橋 34.77 137.39 u 56 72 ちくわ
toyama 富山 36.70 137.21 u 64 66 ますのすし
takayama 高山 36.15 137.25 r 34 44 飛騨牛
kanazawa 金沢 36.56 136.66 u 74 66 金箔
nanao 七尾 37.04 136.97 r 22 36 能登かき
wajima 輪島 37.39 136.90 r 20 34 漆器
fukui 福井 36.06 136.22 a 60 58 越前がに
gifu 岐阜 35.42 136.76 u 62 60 鮎料理
nagoya 名古屋 35.17 136.88 u 96 96 みそカツ
hikone 彦根 35.27 136.26 a 46 54 近江牛
tsu 津 34.73 136.51 u 60 58 天むす
ise 伊勢 34.49 136.71 r 38 48 伊勢えび
shingu 新宮 33.73 135.99 r 22 32 めはり寿司
kyoto 京都 35.01 135.75 u 88 78 八ツ橋
nara 奈良 34.69 135.80 u 64 56 柿の葉寿司
owase 尾鷲 34.07 136.19 r 18 36 ひもの
osaka 大阪 34.69 135.50 u 98 94 たこ焼き
wakayama 和歌山 34.23 135.17 a 62 60 みかん
shirahama 白浜 33.69 135.35 r 28 38 温泉
kobe 神戸 34.69 135.18 u 86 82 神戸牛
himeji 姫路 34.82 134.69 u 56 66 穴子料理
maizuru 舞鶴 35.47 135.39 r 34 48 肉じゃが
tottori 鳥取 35.50 134.24 a 60 46 二十世紀梨
tsuyama 津山 35.07 134.00 r 32 44 ホルモンうどん
okayama 岡山 34.66 133.92 a 74 68 きびだんご
matsue 松江 35.47 133.05 r 60 48 しじみ
miyoshi 三次 34.81 132.85 r 26 38 ピオーネ
hamada 浜田 34.90 132.08 r 24 36 のどぐろ
onomichi 尾道 34.41 133.20 r 36 46 尾道ラーメン
hiroshima 広島 34.40 132.46 u 88 80 お好み焼き
yamaguchi 山口 34.18 131.47 a 60 56 ういろう
hagi 萩 34.41 131.40 r 24 36 萩焼
shimonoseki 下関 33.95 130.93 u 46 58 ふぐ
takamatsu 高松 34.34 134.05 a 68 58 讃岐うどん
tokushima 徳島 34.07 134.55 a 61 54 すだち
muroto 室戸 33.29 134.15 r 16 28 きんめだい
kochi 高知 33.56 133.53 a 62 50 かつお
matsuyama 松山 33.84 132.77 a 68 58 じゃこ天
shimanto 四万十 32.99 132.93 r 24 32 天然うなぎ
uwajima 宇和島 33.22 132.56 r 26 38 鯛めし
kitakyushu 北九州 33.88 130.88 u 72 84 焼きカレー
fukuoka 福岡 33.59 130.40 u 94 82 辛子明太子
saga 佐賀 33.26 130.30 a 60 52 のり
hita 日田 33.32 130.94 r 30 44 下駄
sasebo 佐世保 33.18 129.72 u 42 56 バーガー
nagasaki 長崎 32.75 129.88 u 68 60 カステラ
kumamoto 熊本 32.80 130.71 a 78 68 馬刺し
oita 大分 33.24 131.61 u 66 70 とり天
nobeoka 延岡 32.58 131.66 r 34 52 チキン南蛮
miyazaki 宮崎 31.91 131.42 a 66 56 マンゴー
aso 阿蘇 32.95 131.12 r 26 38 あか牛
hitoyoshi 人吉 32.21 130.76 r 24 34 焼酎
kagoshima 鹿児島 31.60 130.56 a 76 66 黒豚
miyakonojo 都城 31.72 131.06 a 44 58 鶏刺し
ibusuki 指宿 31.25 130.64 r 28 36 砂むし温泉
nago 名護 26.59 127.98 r 30 34 シークヮーサー
naha 那覇 26.21 127.68 u 72 54 ソーキそば
`
  .trim()
  .split('\n')
  .map((l) => {
    const [id, name, lat, lng, t, pop, ind, product] = l.trim().split(/\s+/);
    const [x, y] = project(+lat, +lng);
    const oki = y > OKINAWA.minY;
    return {
      id,
      name,
      type: { u: 'urban', a: 'agriculture', r: 'rural' }[t],
      population: +pop,
      industryIndex: +ind,
      product,
      px: x + (oki ? OKINAWA.dx : 0),
      py: y + (oki ? OKINAWA.dy : 0),
    };
  });

// ---- 海岸線 -------------------------------------------------------------
// Natural Earth 50m を下の project() と同じ式で投影済みの座標
const rings = JSON.parse(fs.readFileSync('scripts/coastline.json', 'utf8'))
  .map((r) => {
    const cy = r.reduce((s, p) => s + p[1], 0) / r.length;
    const cx = r.reduce((s, p) => s + p[0], 0) / r.length;
    if (cy > OKINAWA.minY && cx > 600) return null; // 小笠原などは省く
    return cy > OKINAWA.minY
      ? r.map(([x, y]) => [x + OKINAWA.dx, y + OKINAWA.dy])
      : r;
  })
  .filter(Boolean);

const inRing = (x, y, r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (
      r[i][1] > y !== r[j][1] > y &&
      x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]
    )
      c = !c;
  return c;
};
const isLand = (x, y) => rings.some((r) => inRing(x, y, r));

const W = 62;
const H = 70;
const key = (c, r) => r * W + c;
const land = new Uint8Array(W * H);
for (let r = 0; r < H; r++)
  for (let c = 0; c < W; c++) land[key(c, r)] = +isLand(c * CELL, r * CELL);

// ---- 駅を格子へ吸着 ------------------------------------------------------
// 貪欲に置いたあと「ずれの2乗和」が減る移動・入れ替えを繰り返す。
// 2乗なので 1 駅だけ大きくずれる配置（函館と室蘭が逆転する等）が嫌われる。
const stationAt = new Map();
const err = (s, c, r) => {
  const d =
    Math.hypot(c * CELL - s.px, r * CELL - s.py) +
    (land[key(c, r)] ? 0 : CELL * 0.8);
  return d * d;
};
const free = (c, r, self) => {
  if (c < 1 || r < 1 || c >= W - 1 || r >= H - 1) return false;
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      const o = stationAt.get(key(c + dc, r + dr));
      if (o && !self.includes(o)) return false;
    }
  return true;
};
const place = (s, c, r) => {
  if (s.c !== undefined && stationAt.get(key(s.c, s.r)) === s)
    stationAt.delete(key(s.c, s.r));
  s.c = c;
  s.r = r;
  stationAt.set(key(c, r), s);
};
for (const s of [...STATIONS].sort((a, b) => b.population - a.population)) {
  let best = null;
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++)
      if (free(c, r, []) && (!best || err(s, c, r) < best.e))
        best = { c, r, e: err(s, c, r) };
  place(s, best.c, best.r);
}
const near = (s, R = 5) => {
  const c0 = Math.round(s.px / CELL);
  const r0 = Math.round(s.py / CELL);
  const out = [];
  for (let r = r0 - R; r <= r0 + R; r++)
    for (let c = c0 - R; c <= c0 + R; c++) out.push([c, r]);
  return out;
};
for (let pass = 0, improved = true; improved && pass < 60; pass++) {
  improved = false;
  for (const s of STATIONS) {
    let best = { gain: 1 };
    const e0 = err(s, s.c, s.r);
    for (const [c, r] of near(s)) {
      if (free(c, r, [s])) {
        const gain = e0 - err(s, c, r);
        if (gain > best.gain) best = { gain, run: () => place(s, c, r) };
        continue;
      }
      // 邪魔している駅が 1 つだけなら、その駅の引っ越し先も合わせて評価する
      const blockers = new Set();
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          const o = stationAt.get(key(c + dc, r + dr));
          if (o && o !== s) blockers.add(o);
        }
      if (blockers.size !== 1) continue;
      const [o] = blockers;
      if (!free(c, r, [s, o])) continue;
      for (const [oc, or] of near(o)) {
        if (!free(oc, or, [s, o])) continue;
        if (Math.max(Math.abs(oc - c), Math.abs(or - r)) < 2) continue;
        const gain = e0 + err(o, o.c, o.r) - err(s, c, r) - err(o, oc, or);
        if (gain > best.gain)
          best = {
            gain,
            run: () => {
              stationAt.delete(key(s.c, s.r));
              stationAt.delete(key(o.c, o.r));
              place(s, c, r);
              place(o, oc, or);
            },
          };
      }
    }
    if (best.run) {
      best.run();
      improved = true;
    }
  }
}

// ---- つなぐ駅の組（相対近傍グラフ） --------------------------------------
const dist = (a, b) => Math.hypot(a.c - b.c, a.r - b.r);
const pairs = [];
for (let i = 0; i < STATIONS.length; i++)
  for (let j = i + 1; j < STATIONS.length; j++) {
    const a = STATIONS[i];
    const b = STATIONS[j];
    const d = dist(a, b);
    const blocked = STATIONS.some(
      (k) => k !== a && k !== b && Math.max(dist(a, k), dist(b, k)) < d * 0.96,
    );
    if (!blocked) pairs.push([a, b, d]);
  }
pairs.sort((p, q) => p[2] - q[2]);

// ---- 敷設（A*） ----------------------------------------------------------
const DIRS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
const used = new Set();
const edges = new Set();
const ek = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
for (const [a, b] of pairs) {
  const start = key(a.c, a.r);
  const goal = key(b.c, b.r);
  const cost = new Map([[start * 5 + 4, 0]]);
  const from = new Map();
  const open = [{ k: start, d: 4, f: 0 }];
  let end = null;
  while (open.length) {
    open.sort((p, q) => p.f - q.f);
    const cur = open.shift();
    const g = cost.get(cur.k * 5 + cur.d);
    if (cur.k === goal) {
      end = cur.k * 5 + cur.d;
      break;
    }
    const c = cur.k % W;
    const r = (cur.k / W) | 0;
    DIRS.forEach(([dc, dr], d) => {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= W || nr >= H) return;
      const nk = key(nc, nr);
      let step = land[nk] ? 1 : 1.7;
      if (edges.has(ek(cur.k, nk)))
        step = 0.45; // 既設を再利用
      else {
        if (used.has(nk) && nk !== goal) step += 0.5; // 合流・交差は控えめに
        // 並走（すぐ隣に別の線路）を避ける
        for (const [ac, ar] of DIRS) {
          const ak = key(nc + ac, nr + ar);
          if (ak !== cur.k && ak !== goal && used.has(ak)) step += 0.7;
        }
      }
      if (cur.d !== 4 && cur.d !== d) step += 0.55; // 曲がり角
      const ng = g + step;
      const id = nk * 5 + d;
      if (ng < (cost.get(id) ?? Infinity)) {
        cost.set(id, ng);
        from.set(id, cur.k * 5 + cur.d);
        open.push({
          k: nk,
          d,
          f: ng + 0.45 * (Math.abs(nc - b.c) + Math.abs(nr - b.r)),
        });
      }
    });
  }
  for (let id = end; from.has(id); id = from.get(id)) {
    const k1 = (id / 5) | 0;
    const k0 = (from.get(id) / 5) | 0;
    edges.add(ek(k0, k1));
    used.add(k0);
    used.add(k1);
  }
}

// ---- マスの種類 ----------------------------------------------------------
// 特別なマス：種類, 名前, 緯度, 経度。近くの線路のマスをひとつ、これに変える
const SPECIALS = `
airport 新千歳空港 42.78 141.69
airport 釧路空港 43.04 144.19
airport 青森空港 40.73 140.69
airport 仙台空港 38.14 140.92
airport 新潟空港 37.96 139.12
airport 羽田空港 35.55 139.78
airport 小松空港 36.39 136.41
airport 中部空港 34.86 136.81
airport 関西空港 34.43 135.23
airport 広島空港 34.44 132.92
airport 高知空港 33.55 133.67
airport 福岡空港 33.59 130.45
airport 鹿児島空港 31.80 130.72
airport 那覇空港 26.20 127.65
spa 登別温泉 42.46 141.17
spa 定山渓温泉 42.97 141.17
spa 層雲峡温泉 43.73 142.95
spa 乳頭温泉 39.80 140.78
spa 銀山温泉 38.57 140.53
spa 草津温泉 36.62 138.60
spa 鬼怒川温泉 36.83 139.72
spa 箱根温泉 35.23 139.10
spa 下呂温泉 35.81 137.24
spa 城崎温泉 35.63 134.81
spa 有馬温泉 34.80 135.25
spa 道後温泉 33.85 132.79
spa 別府温泉 33.28 131.50
spa 黒川温泉 33.08 131.14
spa 霧島温泉 31.90 130.83
shop 札幌カード市 43.10 141.30
shop 道東カード市 43.50 143.80
shop 函館カード市 41.90 140.70
shop 南部カード市 40.10 141.30
shop 庄内カード市 38.70 139.90
shop みちのくカード市 37.80 140.50
shop 越後カード市 37.60 138.90
shop お江戸カード市 35.75 139.80
shop 房総カード市 35.50 140.40
shop 信州カード市 36.40 138.10
shop 東海カード市 34.85 137.90
shop 尾張カード市 35.25 136.95
shop なにわカード市 34.72 135.60
shop 紀州カード市 34.00 135.40
shop 山陰カード市 35.40 133.60
shop 瀬戸内カード市 34.50 133.50
shop 四国カード市 34.05 133.70
shop 長州カード市 34.20 131.60
shop 博多カード市 33.50 130.50
shop 日向カード市 32.30 131.50
shop 琉球カード市 26.40 127.80
lottery 旭川大福引 43.70 142.30
lottery 十勝大福引 42.90 143.30
lottery 津軽大福引 40.70 140.50
lottery 三陸大福引 39.30 141.60
lottery 仙台大福引 38.30 140.80
lottery 常陸大福引 36.50 140.30
lottery 横浜大福引 35.42 139.55
lottery 駿河大福引 35.00 138.50
lottery 加賀大福引 36.60 136.80
lottery 飛騨大福引 36.10 137.40
lottery 伊勢大福引 34.60 136.60
lottery 京都大福引 35.05 135.90
lottery 播磨大福引 34.80 134.50
lottery 安芸大福引 34.40 132.30
lottery 伊予大福引 33.60 132.60
lottery 肥前大福引 33.20 130.10
lottery 肥後大福引 32.70 130.80
lottery 薩摩大福引 31.50 130.50
`
  .trim()
  .split('\n')
  .map((l) => {
    const [kind, name, lat, lng] = l.trim().split(/\s+/);
    const [x, y] = project(+lat, +lng);
    const oki = y > OKINAWA.minY;
    return {
      kind,
      name,
      c: (x + (oki ? OKINAWA.dx : 0)) / CELL,
      r: (y + (oki ? OKINAWA.dy : 0)) / CELL,
    };
  });
const hash = (c, r) => {
  let h = (c * 374761393 + r * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const idOf = (k) => stationAt.get(k)?.id ?? `m${k % W}_${(k / W) | 0}`;
const adj = new Map([...used].map((k) => [k, []]));
for (const e of edges) {
  const [a, b] = e.split('-').map(Number);
  adj.get(a).push(b);
  adj.get(b).push(a);
}
const kind = new Map();
const nameOf = new Map();
for (const s of SPECIALS) {
  // 特別なマスどうしは隣り合わせにしない
  const spot = [...used]
    .filter(
      (k) =>
        !stationAt.has(k) &&
        !kind.has(k) &&
        !adj.get(k).some((n) => nameOf.has(n)),
    )
    .map((k) => ({ k, d: Math.hypot((k % W) - s.c, ((k / W) | 0) - s.r) }))
    .sort((a, b) => a.d - b.d)[0];
  if (!spot || spot.d > 4.5) {
    console.log('置けなかった特別なマス', s.name, spot?.d.toFixed(1));
    continue;
  }
  kind.set(spot.k, s.kind);
  nameOf.set(spot.k, s.name);
}
for (const k of [...used].sort((a, b) => a - b)) {
  if (stationAt.has(k) || kind.has(k)) continue;
  const h = hash(k % W, (k / W) | 0);
  let v = h < 0.46 ? 'plus' : h < 0.72 ? 'minus' : 'card';
  // 赤が続くと理不尽なので、隣が赤なら青にする
  if (v === 'minus' && adj.get(k).some((n) => kind.get(n) === 'minus'))
    v = 'plus';
  kind.set(k, v);
}

// ---- 出力 ----------------------------------------------------------------
const squares = [...kind].map(([k, v]) =>
  nameOf.has(k)
    ? [k % W, (k / W) | 0, v, nameOf.get(k)]
    : [k % W, (k / W) | 0, v],
);
const st = STATIONS.map((s) => ({
  id: s.id,
  name: s.name,
  type: s.type,
  col: s.c,
  row: s.r,
  population: s.population,
  industryIndex: s.industryIndex,
  product: s.product,
}));
fs.writeFileSync(
  'src/game/boardData.ts',
  `// 自動生成（scripts/build-board.mjs）。手で編集しないこと。
import type { CityType, SquareKind } from './types';

export const GRID_COLS = ${W};
export const GRID_ROWS = ${H};
export const CELL = ${CELL};

export type StationRow = {
  id: string;
  name: string;
  type: CityType;
  col: number;
  row: number;
  population: number;
  industryIndex: number;
  product: string;
};

export const STATION_ROWS: StationRow[] = ${JSON.stringify(st, null, 1)};

/** 駅以外のマス [col, row, kind, 名前（特別なマスだけ）]。id は \`m{col}_{row}\`。 */
export const SQUARE_ROWS: [number, number, SquareKind, string?][] = ${JSON.stringify(squares)};

/** 線路（必ず上下左右に隣り合うマス同士）。 */
export const TRACK_ROWS: [string, string][] = ${JSON.stringify(
    [...edges].map((e) => e.split('-').map((k) => idOf(+k))),
  )};

/** 海岸線（格子座標）。 */
export const COASTLINE: [number, number][][] = ${JSON.stringify(
    rings.map((r) =>
      r.map(([x, y]) => [+(x / CELL).toFixed(2), +(y / CELL).toFixed(2)]),
    ),
  )};
`,
);

// ---- 検証と目視用プレビュー ----------------------------------------------
const seen = new Set([[...used][0]]);
const q = [...seen];
while (q.length)
  for (const n of adj.get(q.pop()))
    if (!seen.has(n)) {
      seen.add(n);
      q.push(n);
    }
const bfs = (a) => {
  const d = new Map([[a, 0]]);
  const qq = [a];
  while (qq.length) {
    const k = qq.shift();
    for (const n of adj.get(k))
      if (!d.has(n)) {
        d.set(n, d.get(k) + 1);
        qq.push(n);
      }
  }
  return d;
};
const byId = (id) => {
  const s = STATIONS.find((x) => x.id === id);
  return key(s.c, s.r);
};
const dT = bfs(byId('tokyo'));
const deg = [0, 0, 0, 0, 0];
for (const k of used) deg[adj.get(k).length]++;
console.log({
  worst: [...STATIONS]
    .map((s) => [
      s.name,
      +(Math.hypot(s.c * CELL - s.px, s.r * CELL - s.py) / CELL).toFixed(1),
      land[key(s.c, s.r)],
    ])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .join(' / '),
  stations: st.length,
  squares: squares.length,
  edges: edges.size,
  connected: seen.size === used.size,
  degree: deg,
  fromTokyo: Object.fromEntries(
    ['osaka', 'nagoya', 'sapporo', 'fukuoka', 'naha', 'sendai'].map((i) => [
      i,
      dT.get(byId(i)),
    ]),
  ),
  kinds: ['plus', 'minus', 'card', 'airport', 'spa', 'shop', 'lottery'].map(
    (v) => squares.filter((s) => s[2] === v).length,
  ),
});
if (process.argv[2]) {
  const S = 16;
  const col = {
    plus: '#28f',
    minus: '#e33',
    card: '#fc0',
    airport: '#0aa',
    spa: '#f7a',
    shop: '#a4f',
    lottery: '#3b5',
  };
  fs.writeFileSync(
    process.argv[2],
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W * S}" height="${H * S}" style="background:#6cf">` +
      rings
        .map(
          (r) =>
            `<polygon fill="#9d6" points="${r.map((p) => p.map((v) => (v / CELL) * S).join(',')).join(' ')}"/>`,
        )
        .join('') +
      [...edges]
        .map((e) => {
          const [a, b] = e.split('-').map(Number);
          return `<line x1="${(a % W) * S}" y1="${((a / W) | 0) * S}" x2="${(b % W) * S}" y2="${((b / W) | 0) * S}" stroke="#555" stroke-width="3"/>`;
        })
        .join('') +
      squares
        .map(
          ([c, r, v]) =>
            `<circle cx="${c * S}" cy="${r * S}" r="4.5" fill="${col[v]}"/>`,
        )
        .join('') +
      st
        .map(
          (s) =>
            `<rect x="${s.col * S - 7}" y="${s.row * S - 7}" width="14" height="14" fill="#fff" stroke="#000"/><text font-size="10" x="${s.col * S + 8}" y="${s.row * S - 6}">${s.name}</text>`,
        )
        .join('') +
      '</svg>',
  );
}
