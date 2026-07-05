import { useState } from 'react';
import { Mascot } from '@/components/Mascot';
import { CITY_TYPE_LABEL, CITY_TYPE_CSS } from '@/game/theme';
import { CITY_TYPE_INFO } from '@/game/cityType';
import type { CityType } from '@/game/types';
import { PERSONA_NAMES, CPU_STYLE_ORDER } from '@/game/cpuPersona';

/**
 * 遊び方ガイド（チュートリアル）。
 * タイトル画面や設定から開ける、ページ送り式のルール・操作説明モーダル。
 * 初回プレイ時は自動表示される（localStorage で既読を管理）。
 */

const LEGEND_ORDER: CityType[] = ['urban', 'agriculture', 'rural'];

type Page = {
  icon: string;
  title: string;
  body: React.ReactNode;
};

const PAGES: Page[] = [
  {
    icon: '🎯',
    title: 'ゲームの目的',
    body: (
      <>
        あなたは中小企業の社長。目的地を目指して日本中を駆け、
        出店と取引で会社を大きくし、資産日本一を目指すボードゲームです。
        <ul className="mt-3 flex flex-col gap-1.5 text-left">
          <li>
            🏆 <span className="font-bold text-finance-gold">総資産1億円</span>{' '}
            に最初に到達すれば即勝利
          </li>
          <li>
            ⏳ <span className="font-bold">設定したターン数（20/30/40）</span>
            の終了時に総資産トップでも勝利
          </li>
          <li>
            🤖 あなた ＋ ライバル社長（セットアップで選んだ人数）で競います
          </li>
        </ul>
      </>
    ),
  },
  {
    icon: '🎲',
    title: 'サイコロを振って移動',
    body: (
      <>
        自分の番が来たら
        <span className="font-bold text-finance-gold">「サイコロをふる」</span>
        。出た目の数だけ、1マスずつ隣の駅へ進みます。
        <ul className="mt-3 flex flex-col gap-1.5 text-left">
          <li>👆 隣の駅をクリックで1マス移動</li>
          <li>
            🚄 <span className="font-bold text-finance-gold">おまかせ</span>
            ：タップで1マス自動移動、長押しで早送り連続移動
          </li>
          <li>↩ 1マス戻る：進みすぎてもそのターン内なら戻せます</li>
          <li>
            ✨ ハイライトをONにすると到達できるマスが光り、クリックで一気に
            そこまで進めます
          </li>
          <li>🖱️ マップはドラッグで移動、ホイールでズーム</li>
          <li>🔍 駅をクリックすると、その都市の情報が見られます</li>
        </ul>
      </>
    ),
  },
  {
    icon: '🚩',
    title: '目的地レース',
    body: (
      <>
        マップには常に
        <span className="font-bold text-finance-gold">🎯 目的地</span>
        が1つ示されています。
        <ul className="mt-3 flex flex-col gap-1.5 text-left">
          <li>
            🥇 <span className="font-bold">一番乗り</span>
            したプレイヤーは到着ボーナスを獲得（終盤ほど高額）
          </li>
          <li>🔄 誰かが到着すると、次の目的地が抽選されます</li>
          <li>
            💸 みんなが同じ道を通るので、道中の他社拠点では
            <span className="font-bold text-market-red">取引額の支払い</span>
            が発生しがち。逆に自分の拠点を置けば稼げます
          </li>
        </ul>
      </>
    ),
  },
  {
    icon: '🤖',
    title: 'ライバル社長たち',
    body: (
      <>
        セットアップで選んだ人数のライバル社長が、それぞれの経営スタイルで挑んできます。
        <ul className="mt-3 flex flex-col gap-1.5 text-left">
          <li>
            🔥 <span className="font-bold">{PERSONA_NAMES.aggressive}</span>
            ：攻撃型。現金バッファを薄くしてでも強化・M&A・借入に踏み込む
          </li>
          <li>
            🛡️ <span className="font-bold">{PERSONA_NAMES.defensive}</span>
            ：守備型。現金を厚く残し、自己資本比率を重視。借入は好まない
          </li>
          <li>
            ⚖️ <span className="font-bold">{PERSONA_NAMES.balanced}</span>
            ：中庸。攻めと守りのバランスを取って経営する
          </li>
        </ul>
        <p className="mt-3 text-[12px] text-smoke-gray">
          登場順：{CPU_STYLE_ORDER.map((s) => PERSONA_NAMES[s]).join(' → ')}
          。難易度が上がるほど、借入や投資判断も賢くなります。
        </p>
      </>
    ),
  },
  {
    icon: '🏪',
    title: '出店して会社を育てる',
    body: (
      <>
        止まった駅では、自分の番に拠点（店舗）の経営ができます。
        <ul className="mt-3 flex flex-col gap-1.5 text-left">
          <li>
            🏗️ <span className="font-bold">出店</span>：未出店の駅に拠点を構える
          </li>
          <li>
            ⬆️ <span className="font-bold">強化</span>
            ：自社の拠点を本社（Lv5）まで育てて収益UP
          </li>
          <li>
            🌱 <span className="font-bold">地域育成</span>
            ：費用を払って収益をさらにブースト
          </li>
          <li>
            🏷️ <span className="font-bold">売却</span>
            ：拠点は時価（投資額の7割 × 景気）で現金化できます。
            出店は「現金をリスク資産に変える」投資です
          </li>
          <li>
            💸 <span className="font-bold text-market-red">取引額</span>
            ：他社の拠点に止まると仕入れ・利用代金を支払います
          </li>
        </ul>
      </>
    ),
  },
  {
    icon: '⛓️',
    title: '取引信用と連鎖倒産',
    body: (
      <>
        取引代金は商慣行どおり、半分が即金・残り半分が
        <span className="font-bold">買掛金</span>
        （掛け＝後払い）になります。ここが勝負の肝。
        <ul className="mt-3 flex flex-col gap-1.5 text-left">
          <li>
            📊 <span className="font-bold">自己資本比率・格付</span>
            （AAA〜D）で会社の健全度が一目で分かります
          </li>
          <li>
            💸 買掛金には毎ターン金利相当のコストがかかり、余剰現金からは
            自動で繰上返済されます。現金が薄いほど掛けが膨らむ！
          </li>
          <li>
            💥 <span className="font-bold text-market-red">連鎖倒産</span>
            ：取引先が倒産すると売掛金が焦げ付き、あなたまで倒れることも
          </li>
          <li>🏆 ライバルが全社倒産すれば、生き残ったあなたの勝ち</li>
        </ul>
      </>
    ),
  },
  {
    icon: '🏦',
    title: '銀行借入で攻める',
    body: (
      <>
        資金が足りないときは、下部アクションバーの
        <span className="font-bold text-finance-gold">「🏦 銀行」</span>
        から借入できます。レバレッジ経営の要ですが、諸刃の剣です。
        <ul className="mt-3 flex flex-col gap-1.5 text-left">
          <li>
            📊 借入限度額は
            <span className="font-bold">自己資本比率・格付け</span>
            （AAA〜D）で決まり、格付けが高いほど多く借りられます
          </li>
          <li>
            🚫 格付け <span className="font-bold">BBB 未満</span>
            の会社は新規借入ができません
          </li>
          <li>
            💴 金利は毎ターン、格付け BBB 以上で
            <span className="font-bold">4%</span>、BB 以下は
            <span className="font-bold text-market-red">9%</span>
            の高金利がかかります
          </li>
          <li>
            ⚠️ 借入と買掛金が積み上がるほど倒産リスクが上がります。
            攻めの投資資金として使いつつ、返済も忘れずに
          </li>
        </ul>
      </>
    ),
  },
  {
    icon: '🚀',
    title: '経営投資で差をつける',
    body: (
      <>
        現金をためるだけでなく、会社そのものへ投資できます（地域金融機関の
        経営支援SaaSが束ねる、補助金・マッチング・DX支援のイメージ）。
        <ul className="mt-3 flex flex-col gap-1.5 text-left">
          <li>
            💻 <span className="font-bold">DX化</span>
            ：投資すると全拠点の売上が永続UP（Lv3まで）
          </li>
          <li>
            🔗 <span className="font-bold">経営支援SaaS</span>
            （月額）：取引額+25%／買掛金利息を軽減／補助金UP
          </li>
          <li>
            🎁 <span className="font-bold text-finance-gold">補助金</span>
            ：DX投資・過疎地域への出店で投資額の一部が戻る
          </li>
        </ul>
        <p className="mt-2 text-[12px] text-smoke-gray">
          ※ 先行投資とSaaS固定費は資金繰りを圧迫します。攻めすぎ注意。
        </p>
      </>
    ),
  },
  {
    icon: '🎨',
    title: 'マスの色＝売上効果',
    body: (
      <>
        駅の色は都市タイプを表し、拠点の
        <span className="font-bold">毎ターン売上</span>に影響します。
        <ul className="mt-3 flex flex-col gap-1.5 text-left">
          {LEGEND_ORDER.map((type) => {
            const info = CITY_TYPE_INFO[type];
            const pct = Math.round((info.revenueMult - 1) * 100);
            const tag = pct === 0 ? '±0%' : `${pct > 0 ? '+' : ''}${pct}%`;
            const color = pct > 0 ? '#5fd97a' : pct < 0 ? '#ff5d7a' : '#9aa0c8';
            return (
              <li key={type} className="flex items-center gap-2">
                <span
                  className="inline-block h-3 w-3 shrink-0 rounded-full"
                  style={{
                    backgroundColor: CITY_TYPE_CSS[type],
                    boxShadow: `0 0 6px ${CITY_TYPE_CSS[type]}99`,
                  }}
                />
                <span className="font-bold">{CITY_TYPE_LABEL[type]}</span>
                <span className="font-data" style={{ color }}>
                  売上 {tag}
                </span>
                {info.buildMult < 1 && (
                  <span className="font-data text-candy-teal">出店費安</span>
                )}
              </li>
            );
          })}
        </ul>
      </>
    ),
  },
  {
    icon: '🃏',
    title: 'イベントと景気',
    body: (
      <>
        移動先ではハプニングやチャンスが待っています。
        <ul className="mt-3 flex flex-col gap-1.5 text-left">
          <li>🃏 到着時に確率でイベントカードを引きます（効果は資産に比例）</li>
          <li>
            📈 景気（不況↔好況）は売上と
            <span className="font-bold">拠点の時価</span>
            の両方に影響。不況で安く買い、好況で売り抜けるのも戦略
          </li>
          <li>💾 進行は自動セーブ。「つづきから」で再開できます</li>
        </ul>
        <p className="mt-3 font-bold text-finance-gold">
          さあ、資産日本一を目指しましょう！
        </p>
      </>
    ),
  },
];

export function HowToPlay({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState(0);
  const last = PAGES.length - 1;
  const p = PAGES[page];

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-midnight-navy/85 backdrop-blur-sm">
      <div className="flex w-[460px] max-w-[92vw] flex-col rounded-pop border-4 border-candy-teal bg-blueberry-700 p-6 shadow-pop-lg">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg text-candy-teal">📖 遊び方</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="rounded-full bg-blueberry-600 px-2.5 py-1 text-smoke-gray transition hover:text-off-white active:translate-y-0.5"
          >
            ✕
          </button>
        </div>

        <div className="flex flex-col items-center rounded-pop bg-blueberry-600 px-5 py-6 text-center">
          {page === 0 ? (
            <Mascot size={72} className="animate-bob" />
          ) : (
            <div className="text-5xl">{p.icon}</div>
          )}
          <h3 className="mt-3 font-display text-xl text-off-white">
            {p.title}
          </h3>
          <div className="mt-2 text-sm leading-relaxed text-off-white/90">
            {p.body}
          </div>
        </div>

        {/* ページインジケータ */}
        <div className="mt-4 flex justify-center gap-2">
          {PAGES.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`${i + 1}ページ目`}
              onClick={() => setPage(i)}
              className="h-2.5 w-2.5 rounded-full transition"
              style={{
                backgroundColor:
                  i === page ? '#36d6c3' : 'rgba(255,255,255,0.2)',
                transform: i === page ? 'scale(1.2)' : 'none',
              }}
            />
          ))}
        </div>

        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => setPage((n) => Math.max(0, n - 1))}
            className={
              page === 0
                ? 'cursor-not-allowed rounded-pop bg-blueberry-600 px-4 py-2 text-sm font-bold text-smoke-gray opacity-40'
                : 'rounded-pop bg-blueberry-600 px-4 py-2 text-sm font-bold text-off-white shadow-pop transition hover:brightness-110 active:translate-y-0.5'
            }
          >
            ◀ 戻る
          </button>
          {page < last ? (
            <button
              type="button"
              onClick={() => setPage((n) => Math.min(last, n + 1))}
              className="flex-1 rounded-pop bg-candy-teal px-4 py-2 text-sm font-bold text-midnight-navy shadow-pop transition hover:brightness-110 active:translate-y-0.5"
            >
              次へ ▶
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-pop bg-finance-gold px-4 py-2 text-sm font-bold text-midnight-navy shadow-pop transition hover:brightness-110 active:translate-y-0.5"
            >
              🎮 はじめる！
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
