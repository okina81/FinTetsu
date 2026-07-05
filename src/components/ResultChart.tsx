import type { Player } from '@/game/types';

/** チャート描画領域（viewBox）。 */
const CHART_W = 380;
const CHART_H = 160;
const PAD_L = 44;
const PAD_R = 10;
const PAD_T = 10;
const PAD_B = 20;

/**
 * 資産推移グラフの純粋なスケーリング関数（実装タスク 4）。
 * assetHistory の値域からグリッド目盛りと SVG 座標変換を計算する。
 * ライブラリを使わず自前で SVG を組み立てるための下準備。
 */
export function computeChartScale(series: number[][]): {
  minV: number;
  maxV: number;
  roundCount: number;
  gridLines: number[];
  xOf: (roundIndex: number) => number;
  yOf: (value: number) => number;
} {
  const values = series.flat();
  const minV = values.length > 0 ? Math.min(0, ...values) : 0;
  let maxV = values.length > 0 ? Math.max(...values) : 1;
  if (maxV === minV) maxV = minV + 1; // ゼロ割・平坦データを防ぐ

  // 全プレイヤー中もっとも長い履歴（=最終ラウンド数）に x 軸を揃える。
  // 倒産などで短い履歴のプレイヤーがいても、共通の x 軸上で線が途切れるだけにする。
  const roundCount = Math.max(1, ...series.map((s) => s.length - 1));

  const xOf = (roundIndex: number): number =>
    PAD_L + (roundIndex / roundCount) * (CHART_W - PAD_L - PAD_R);
  const yOf = (value: number): number => {
    const t = (value - minV) / (maxV - minV);
    return CHART_H - PAD_B - t * (CHART_H - PAD_T - PAD_B);
  };

  // グリッドは min〜max を3分割した2〜3本の薄い線
  const gridLines = [minV, (minV + maxV) / 2, maxV];

  return { minV, maxV, roundCount, gridLines, xOf, yOf };
}

/** 円を「万」単位の短い表記に丸める（グリッドラベル用）。 */
function shortMan(yen: number): string {
  const man = Math.round(yen / 10000);
  return `${man.toLocaleString('ja-JP')}万`;
}

/**
 * 資産推移の折れ線グラフ（SVG 自前描画・ライブラリ不使用）。
 * assetHistory[playerId] は index 0 = ゲーム開始時、以降 1 ラウンド 1 点。
 * 倒産などで記録が他プレイヤーより短い場合、その線は途中で途切れる。
 */
export function ResultChart({
  players,
  assetHistory,
}: {
  players: Player[];
  assetHistory: Record<string, number[]>;
}) {
  const series = players.map((p) => assetHistory[p.id] ?? []);
  const { gridLines, xOf, yOf } = computeChartScale(series);

  return (
    <svg
      viewBox={`0 0 ${CHART_W} ${CHART_H}`}
      className="w-full rounded-pop bg-blueberry-600/60"
      role="img"
      aria-label="資産推移グラフ"
    >
      {/* グリッド（薄い横線 + 万円目盛り） */}
      {gridLines.map((v, i) => (
        <g key={i}>
          <line
            x1={PAD_L}
            x2={CHART_W - PAD_R}
            y1={yOf(v)}
            y2={yOf(v)}
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={1}
          />
          <text
            x={PAD_L - 4}
            y={yOf(v) + 3}
            textAnchor="end"
            fontSize={8}
            fill="#9aa0c8"
            fontFamily="'JetBrains Mono', monospace"
          >
            {shortMan(v)}
          </text>
        </g>
      ))}

      {/* プレイヤーごとの折れ線（倒産などで記録が短ければ途中で途切れる） */}
      {players.map((p, i) => {
        const hist = series[i];
        if (hist.length === 0) return null;
        const points = hist.map((v, idx) => `${xOf(idx)},${yOf(v)}`).join(' ');
        return (
          <polyline
            key={p.id}
            points={points}
            fill="none"
            stroke={p.color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}
