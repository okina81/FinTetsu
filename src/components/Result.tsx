import { useState } from 'react';
import { formatMan, useGameStore } from '@/store/gameStore';
import {
  bestMult,
  drawShareCard,
  markOf,
  shareText,
  type ShareInfo,
} from '@/game/shareCard';
import { useRecordsStore } from '@/store/recordsStore';
import { ACHIEVEMENTS } from '@/game/achievements';
import { Boss, Face } from './Art';
import { Confetti } from './Confetti';
import { ResultChart } from './ResultChart';
import { Backdrop, Win, Z } from './Window';

/** 最終結果。 */
export function Result({ onReplaySetup }: { onReplaySetup: () => void }) {
  const st = useGameStore();
  const unlocks = useRecordsStore((s) => s.lastGameUnlocks);
  const ranking = [...st.players].sort(
    (a, b) =>
      +(b.id === st.winnerId) - +(a.id === st.winnerId) ||
      +a.bankrupt - +b.bankrupt ||
      st.totalAssets(b.id) - st.totalAssets(a.id),
  );
  const winner = st.players.find((p) => p.id === st.winnerId);
  const won = !!winner && !winner.isCpu;
  const self = st.players.find((p) => !p.isCpu);
  const info: ShareInfo | null = self
    ? {
        title: st.config.daily
          ? `フィン鉄 きょうの決戦 ${st.config.daily.replace(/-/g, '/')}`
          : `フィン鉄 ${st.config.maxTurn / 12}年勝負`,
        rank: ranking.indexOf(self) + 1,
        assets: st.totalAssets(self.id),
        won,
        log: st.dominoLog,
        selfId: self.id,
      }
    : null;
  const got = ACHIEVEMENTS.filter((a) => unlocks.includes(a.id));

  return (
    <Backdrop>
      {won && <Confetti />}
      <Win
        z={Z.overlay}
        tone="gold"
        title={<span className="block text-center text-xl">最終結果</span>}
        className="max-h-full w-full max-w-[600px] animate-pop-in"
        bodyClass="p-4 short:p-2"
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              className="btn flex-1 whitespace-nowrap px-1"
              onClick={() => {
                useGameStore.setState({ started: false });
                onReplaySetup();
              }}
            >
              設定を変える
            </button>
            <button
              type="button"
              data-first
              className="btn btn-gold flex-1 whitespace-nowrap px-1"
              onClick={st.reset}
            >
              もう一度あそぶ
            </button>
          </div>
        }
      >
        <div className="mb-3 flex items-center justify-center gap-3">
          <Boss
            seat={Math.max(
              0,
              st.players.findIndex((p) => p === winner),
            )}
            mood="happy"
            className="-my-2 h-28 w-28 animate-bob sm:h-32 sm:w-32"
          />
          <div>
            <p className="font-display text-xl sm:text-2xl">
              <span style={{ color: winner?.color }}>{winner?.name}</span>
              <span className="inline-block">が日本一！</span>
            </p>
            <p className="text-sm text-ink-soft">
              {won ? 'おめでとうございます！' : '次こそは日本一の社長に！'}
            </p>
          </div>
        </div>
        <ol className="mb-2 flex flex-col gap-1">
          {ranking.map((p, i) => (
            <li
              key={p.id}
              className="flex items-center gap-2 rounded-xl bg-white px-3 py-0.5"
            >
              <span className="w-10 font-display text-lg">{i + 1}位</span>
              <Face
                seat={st.players.indexOf(p)}
                mood={i === 0 ? 'happy' : p.bankrupt ? 'sad' : 'normal'}
                color={p.color}
                className="h-9 w-9"
              />
              <span
                className="min-w-0 flex-1 truncate"
                style={{ color: p.color }}
              >
                {p.name}
              </span>
              <span className="hidden text-xs text-ink-soft sm:inline">
                拠点{' '}
                {
                  Object.values(st.branches).filter((b) => b.ownerId === p.id)
                    .length
                }
                ／格付 {st.capital(p.id).rating}
              </span>
              <span className="font-display tabular-nums">
                {p.bankrupt ? '脱落' : formatMan(st.totalAssets(p.id))}
              </span>
            </li>
          ))}
        </ol>
        <div className="mx-auto max-w-[440px]">
          <ResultChart players={st.players} assetHistory={st.assetHistory} />
        </div>
        {got.length > 0 && (
          <p className="mt-2 text-center text-sm">
            実績解除：{got.map((a) => `${a.icon}${a.title}`).join('　')}
          </p>
        )}
        {info && <Share info={info} />}
      </Win>
    </Backdrop>
  );
}

/** 締め日ごとの成績と、結果を人に見せるためのボタン。 */
function Share({ info }: { info: ShareInfo }) {
  const [note, setNote] = useState('');
  const text = shareText(info);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setNote('コピーしました'),
      () => setNote('コピーできませんでした'),
    );
  const save = async () => {
    const blob = await drawShareCard(info).catch(() => null);
    if (!blob) return setNote('画像を作れませんでした');
    const file = new File([blob], 'fintetsu.png', { type: 'image/png' });
    // スマホなどは共有メニューへ、それ以外はファイルに保存する
    if (
      matchMedia('(pointer: coarse)').matches &&
      navigator.canShare?.({ files: [file] })
    )
      return navigator.share({ files: [file], text }).catch(() => undefined);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    setNote('画像を保存しました');
  };
  return (
    <div className="mt-2 rounded-xl bg-white p-2 text-center text-sm">
      <p className="text-xs text-ink-soft">締め日ごとの成績</p>
      <p className="break-all text-xl leading-snug">
        {info.log.map((d) => markOf(d, info.selfId)).join('')}
      </p>
      <p className="text-xs text-ink-soft">
        👑入金1位 🟩黒字 🟥赤字 💥倒産 ／ 最高倍率 ×
        {bestMult(info.log, info.selfId).toFixed(2)}
      </p>
      <div className="mt-1.5 flex justify-center gap-2">
        <button
          type="button"
          className="btn whitespace-nowrap px-2"
          onClick={copy}
        >
          コピー
        </button>
        <button
          type="button"
          className="btn whitespace-nowrap px-2"
          onClick={save}
        >
          画像にする
        </button>
      </div>
      <p aria-live="polite" className="text-xs text-good">
        {note}
      </p>
    </div>
  );
}
