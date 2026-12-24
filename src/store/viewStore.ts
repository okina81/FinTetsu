import { create } from 'zustand';

/** 開いているサブ画面。 */
export type Panel = null | 'cards' | 'company' | 'more' | 'settings' | 'guide';

/**
 * 集金日の演出の進み具合。ClosingShow（React）が書き、3D 盤面が読む。
 * 線はどれも Line.id で指す。
 */
export type Flow = {
  /** カメラに収める線（いま見せている網、または倒れた会社の線）。 */
  frame: string[];
  /** いまお金が流れている線と、流れきるまでの時間（ミリ秒）。 */
  now: string | null;
  ms: number;
  /** 流れ終わって光っている線。 */
  lit: string[];
  /** 倒産で切れた線。 */
  broken: string[];
};

/**
 * 画面の見え方（ゲームの進行とは無関係な表示状態）。
 *   follow : 手番の列車を追いかける
 *   map    : マップを自由に見る（十字キー / ドラッグ / ホイール）
 */
type ViewState = {
  /** おまかせ。turn = この番だけ, on = 止めるまでずっと。 */
  auto: 'off' | 'turn' | 'on';
  setAuto: (a: ViewState['auto']) => void;
  mode: 'follow' | 'map';
  setMode: (mode: 'follow' | 'map') => void;
  panel: Panel;
  setPanel: (p: Panel) => void;
  /** 人間がサイコロを転がしている最中（ボタンで止める）。 */
  rolling: boolean;
  setRolling: (r: boolean) => void;
  /** 目的地発表の演出。spin = 抽選中, show = 発表してカメラを飛ばす。 */
  cinema: null | 'spin' | 'show';
  setCinema: (c: null | 'spin' | 'show') => void;
  /** 集金日の演出中だけ非 null。 */
  flow: Flow | null;
  setFlow: (f: Flow | null) => void;
  /** 線の相手選びで、カーソルが当たっている候補（3D で仮の線を引く）。 */
  linkPreview: { a: string; b: string; credit: boolean } | null;
  setLinkPreview: (p: ViewState['linkPreview']) => void;
  /** れんしゅう中に、ちがう操作をした回数。案内の札をゆらす合図。 */
  nudge: number;
  /** 3D 盤面の読み込み状態。 */
  board: 'loading' | 'ready' | 'error';
  setBoard: (b: 'loading' | 'ready' | 'error') => void;
};

export const useViewStore = create<ViewState>((set) => ({
  auto: 'off',
  // 開いていた画面や、転がしかけのサイコロは片づけてから任せる
  setAuto: (auto) =>
    set(
      auto === 'off'
        ? { auto }
        : { auto, panel: null, rolling: false, mode: 'follow' },
    ),
  mode: 'follow',
  setMode: (mode) => set({ mode }),
  panel: null,
  setPanel: (panel) => set({ panel }),
  rolling: false,
  setRolling: (rolling) => set({ rolling }),
  cinema: null,
  setCinema: (cinema) => set({ cinema }),
  flow: null,
  setFlow: (flow) => set({ flow }),
  linkPreview: null,
  setLinkPreview: (linkPreview) => set({ linkPreview }),
  nudge: 0,
  board: 'loading',
  setBoard: (board) => set({ board }),
}));
