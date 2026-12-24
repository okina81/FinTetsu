import { useState, type ReactNode } from 'react';
import {
  formatMan,
  SETTLEMENT_MONTHS,
  victoryAssetsOf,
} from '@/store/gameStore';
import { HAND_MAX } from '@/game/handCards';
import { Backdrop, Win, Z } from './Window';

const Dot = ({ c, children }: { c: string; children: ReactNode }) => (
  <span
    className="mr-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-sm text-white shadow"
    style={{ backgroundColor: c }}
  >
    {children}
  </span>
);

/** はじめの 3 ページだけで遊べる。残りは、知りたい人だけが読む。 */
const BASIC = 3;
const PAGES: { title: string; img?: string; body: ReactNode[] }[] = [
  {
    title: 'やることは、3つだけ！',
    img: '/img/navi_happy.webp',
    body: [
      <>
        <Dot c="#d3222f">1</Dot>
        サイコロをふって、旗の立つ目的地をめざす
      </>,
      <>
        <Dot c="#1d6fe0">2</Dot>
        止まった駅で、店を買う。毎年お金がもらえる <span className="ml-4" />
        <Dot c="#d3222f">−</Dot>
        お金を払う
      </>,
      `カードのマス：カードを1枚えらべる。手持ちは${HAND_MAX}枚まで`,
      '空港：お金を払って、ほかの空港へ飛べます。',
      '温泉：お金をもらうか、用心棒をやといます。アカジンも追いはらえます。',
      'カード売り場と大福引：カードやお金が手に入ります。',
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
      '長くとりつかれると、とつぜん変身します。姿は6つで、悪さもそれぞれちがいます。',
      '福の神「クロジン」が出たら大当たり。すれちがって、うばいとろう。',
    ],
  },
  {
    title: '店でかせぐ',
    body: [
      'だれの店もない駅なら、店を買えます。また止まれば、大きくできます。',
      `店の売上は、3月の終わりに${SETTLEMENT_MONTHS}か月分がまとめて入ります。`,
      'ほかの社長があなたの駅に止まると、お代をくれます。あなたも、ほかの社長の駅ではお代を払います。',
      `3年なら${formatMan(victoryAssetsOf(36))}、5年なら${formatMan(victoryAssetsOf(60))}に届いた社長が、その場で勝ちます。`,
    ],
  },
  {
    title: '線でかせぐ、集金日',
    img: '/img/ic_link.webp',
    body: [
      '自分の店がある駅か、プラスマスで、線を1本つなげます。ほかの社長の店ともつなげます。',
      '6・9・12・3月の終わりが集金日。線をお金が次々に流れ、つながりが大きいほど、たくさんふえます。',
      'ちがう種類の街どうしを結ぶと「産地直送」で、4割ふえます。',
      'お金が足りないときは「あとで払う」になり、集金日に払います。払えないと倒産！',
      '金色の線は、ライバルの「強気の線」。大きくもうかるけれど、相手が倒産すると道づれになります。',
      '倒産しても、1回目ならやりなおせます。2回目で脱落です。',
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
            {last
              ? 'とじる'
              : page === BASIC - 1
                ? 'もっとくわしく ▶'
                : '次へ ▶'}
          </button>
          {page < BASIC && (
            <button type="button" className="btn" onClick={onClose}>
              これで遊べる！
            </button>
          )}
        </div>
      </Win>
    </Backdrop>
  );
}
