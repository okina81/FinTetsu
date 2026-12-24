import { useState, type ReactNode } from 'react';
import {
  CREDIT_MARKUP,
  formatMan,
  SETTLEMENT_MONTHS,
  victoryAssetsOf,
} from '@/store/gameStore';
import { LOAN_RATE } from '@/game/finance';
import { HAND_MAX } from '@/game/handCards';
import { Backdrop, Win, Z } from './Window';

const pct = (r: number) => `${Math.round(r * 100)}%`;

const Dot = ({ c, children }: { c: string; children: ReactNode }) => (
  <span
    className="mr-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-sm text-white shadow"
    style={{ backgroundColor: c }}
  >
    {children}
  </span>
);

const PAGES: { title: string; img?: string; body: ReactNode[] }[] = [
  {
    title: 'めざせ、日本一の社長！',
    img: '/img/navi_happy.webp',
    body: [
      '列車で日本をまわり、駅に店を出して会社を大きくします。',
      '店と店を「取引線」でつなぐと、3か月ごとの締め日にお金が流れこみます。',
      '決めた年数が終わったとき、総資産が一番多い社長の勝ち。',
      `3年なら${formatMan(victoryAssetsOf(36))}、5年なら${formatMan(victoryAssetsOf(60))}に届いた社長が、その場で勝ちます。`,
      '1回の番が1か月。4月に始まり、3月の終わりに決算があります。',
    ],
  },
  {
    title: 'うごかしかた',
    body: [
      '矢印キー（ゲームパッドは十字ボタン）で、進みたい方向の線路へ1マスずつ進みます。',
      'Enter：決定。移動中は目的地へ1マス、押しっぱなしで走り続けます。',
      '線路の赤い道しるべと赤い矢印が、目的地へのいちばん近い道です。',
      'ライバルの番は、クリックかEnterで次へ、長押しで早送り。「▶▶」のボタンで自分の番まで飛ばします。',
      'Esc：もどる。移動中は1マスもどります。',
      'M：マップ。矢印で動かし、Enterで駅の情報を見られます。',
      'マウスやタッチなら、矢印や光っているマスを押すだけで進めます。',
    ],
  },
  {
    title: '目的地に一番乗り',
    body: [
      '赤い光の柱が目的地。ちょうどの目で止まると、到着ボーナスがもらえます。',
      'だれかが着くと、次の目的地が決まります。',
      'このとき、目的地から一番遠い社長にアカジンがとりつきます。',
    ],
  },
  {
    title: 'マスの種類',
    body: [
      <>
        <Dot c="#1d6fe0">＋</Dot>
        プラスマス：お金をもらうか、取引線をのばす
      </>,
      <>
        <Dot c="#d3222f">−</Dot>
        マイナスマス：いま払うか、手形にして締め日に払う
      </>,
      <>
        <Dot c="#f2b300">★</Dot>
        カードマス：カードを1枚えらべる。手持ちは{HAND_MAX}枚まで
      </>,
      '駅：店を出したり、大きくしたりできる',
    ],
  },
  {
    title: '特別なマス',
    img: '/img/ic_airport.webp',
    body: [
      '空港：お金を払って、ほかの空港へ飛べます。',
      '温泉：お金をもらうか、用心棒をやといます。アカジンも追いはらえます。',
      'カード売り場：カードを買ったり、売ったりできます。',
      '大福引：1回は無料。お金やカードが当たります。',
    ],
  },
  {
    title: 'カードで攻める、守る',
    img: '/img/ic_card.webp',
    body: [
      'サイコロの前に、カードを1枚だけ使えます。',
      'こうげき：相手を選んで、店を買い取る・線を切る・休みにするなど。',
      'まもり：持っているだけで、攻撃を1回ふせぐか、そのまま返します。',
      'ライバルもカードで攻めてきます。攻めた相手には、仕返しされるかも。',
    ],
  },
  {
    title: 'お邪魔なアカジン',
    img: '/img/ak_normal.webp',
    body: [
      'とりつかれると、番の終わりごとにムダづかいやカードすてなどの悪さをします。',
      'ほかの社長とすれちがえば、なすりつけられます。',
      '長くとりつかれると、ある月とつぜん変身します。姿は6つで、悪さもそれぞれちがいます。',
      '店を売る大アカジン、借金をころがすリボジン、取引先まで道づれにするレンサジン…。',
      '黒字の福の神「クロジン」が出たら大当たり。すれちがって、うばいとろう。',
    ],
  },
  {
    title: '店を出して、かせぐ',
    body: [
      'だれの店もない駅では、店を出せます。同じ駅にまた止まれば、大きくできます。',
      `店の売上は、3月の決算で${SETTLEMENT_MONTHS}か月分がまとめて入ります。`,
      'ほかの社長があなたの駅に止まると、取引額が入ります。',
      'お金に余裕があれば、ライバルの店を買収することもできます。',
    ],
  },
  {
    title: '締め日は、決済ドミノ',
    img: '/img/ic_link.webp',
    body: [
      '自分の店がある駅か、プラスマスで、取引線を1本のばせます。ほかの社長の店ともつなげます。',
      '6・9・12・3月の終わりが締め日。つながった線をお金が次々に流れ、線と会社が多いほど倍率が上がります。',
      '金色の線＝掛け。先に仕入れ代を払い、あとで大きく返ってきます。',
      '青い点線＝現金。入金は小さめですが、損はしません。',
      '種類のちがう街を結ぶと「産地直送」で40%増えます。',
    ],
  },
  {
    title: '倒産も、線をつたわる',
    img: '/img/navi_sad.webp',
    body: [
      `ほかの社長の駅では、現金で払うか、掛けにして締め日に${pct(CREDIT_MARKUP - 1)}多く払うかを選べます。`,
      '締め日に払えないと倒産。掛けの線でつながった会社も損をかぶり、つづけて倒れることがあります。',
      '左上の「締め日」で、払う額と入る額をいつでも確かめられます。',
      '危ない相手の線は、会社情報から切れます。締め月には、助けることもできます。',
      `1回目の倒産なら再出発できます。2回目で脱落です。銀行の利息は締め日ごとに${pct(LOAN_RATE)}。`,
    ],
  },
];

/** 遊び方ガイド。はじめて遊ぶ人には、場面ごとの Tip が 1 つずつ教える。 */
export function HowToPlay({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState(0);
  const p = PAGES[page];
  const last = page === PAGES.length - 1;
  return (
    <Backdrop className="items-center z-[70] bg-[#0b1c4a]/50 backdrop-blur-[3px]">
      <Win
        z={Z.guide}
        onCancel={onClose}
        title={
          <span className="text-lg">
            遊び方 {page + 1}/{PAGES.length}
          </span>
        }
        className="max-h-full w-full max-w-[520px] animate-pop-in"
        bodyClass="p-4"
      >
        <div className="min-h-[270px]">
          <div className="mb-2 flex items-center gap-3">
            <img
              src={p.img ?? '/img/navi_normal.webp'}
              alt=""
              className="h-20 w-20 object-contain"
            />
            <h3 className="font-display text-xl sm:text-2xl">{p.title}</h3>
          </div>
          <ul className="flex flex-col gap-1.5 text-[15px] leading-relaxed">
            {p.body.map((b, i) => (
              <li key={i} className="rounded-lg bg-white/80 px-3 py-1.5">
                {b}
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className="btn"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            ◀ 前へ
          </button>
          <button
            type="button"
            data-first
            className="btn btn-gold flex-1"
            onClick={() => (last ? onClose() : setPage(page + 1))}
          >
            {last ? 'はじめよう！' : '次へ ▶'}
          </button>
        </div>
      </Win>
    </Backdrop>
  );
}
