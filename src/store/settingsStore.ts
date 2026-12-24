import { create } from 'zustand';
import { storage } from '@/lib/persist';

/**
 * ユーザー設定（音量・ゲーム速度）。ゲーム状態とは独立に永続化し、
 * 起動時に localStorage から復元する。音量は次の「音」PR で
 * オーディオエンジンが購読して使用する。
 */

const KEY = 'fintetsu:settings';

export type Quality = 'auto' | 'high' | 'normal' | 'light';

/**
 * ライバルの番の見せ方。
 *   click  : 1 つずつ、クリックで進む
 *   auto   : 読める長さで、ひとりでに進む
 *   digest : 飛ばして、自分に関わることだけまとめる
 */
export type RivalPace = 'click' | 'auto' | 'digest';

export type SettingsState = {
  /** マスター音量 0–1。 */
  masterVolume: number;
  /** BGM 音量 0–1。 */
  bgmVolume: number;
  /** 効果音 音量 0–1。 */
  seVolume: number;
  /** ゲーム速度倍率（アニメ・CPU 思考時間に作用）。 */
  gameSpeed: number;
  /** 画質。auto は動きが重いときに自動で下げる。 */
  quality: Quality;
  rivalPace: RivalPace;
  /** 昼夜の移り変わり。 */
  dayNight: boolean;
  /** 揺れ・点滅・大きな動きをへらす。 */
  calm: boolean;
  /** 文字を大きくする。 */
  bigText: boolean;

  setMasterVolume: (v: number) => void;
  setBgmVolume: (v: number) => void;
  setSeVolume: (v: number) => void;
  setGameSpeed: (v: number) => void;
  setQuality: (v: Quality) => void;
  setRivalPace: (v: RivalPace) => void;
  setDayNight: (v: boolean) => void;
  setCalm: (v: boolean) => void;
  setBigText: (v: boolean) => void;
};

export const GAME_SPEEDS = [1, 1.5, 2, 4] as const;

const DEFAULTS = {
  masterVolume: 0.7,
  bgmVolume: 0.5,
  seVolume: 0.8,
  gameSpeed: 1,
  quality: 'auto' as Quality,
  rivalPace: 'auto' as RivalPace,
  dayNight: true,
  calm: false,
  bigText: false,
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function loadPersisted(): typeof DEFAULTS {
  const saved = storage.getJSON<Partial<typeof DEFAULTS>>(KEY);
  return { ...DEFAULTS, ...(saved ?? {}) };
}

export const useSettingsStore = create<SettingsState>((set, get) => {
  const persist = () => {
    const s = get();
    storage.setJSON(KEY, {
      masterVolume: s.masterVolume,
      bgmVolume: s.bgmVolume,
      seVolume: s.seVolume,
      gameSpeed: s.gameSpeed,
      quality: s.quality,
      rivalPace: s.rivalPace,
      dayNight: s.dayNight,
      calm: s.calm,
      bigText: s.bigText,
    });
  };

  return {
    ...loadPersisted(),

    setMasterVolume: (v) => {
      set({ masterVolume: clamp01(v) });
      persist();
    },
    setBgmVolume: (v) => {
      set({ bgmVolume: clamp01(v) });
      persist();
    },
    setSeVolume: (v) => {
      set({ seVolume: clamp01(v) });
      persist();
    },
    setQuality: (quality) => {
      set({ quality });
      persist();
    },
    setRivalPace: (rivalPace) => {
      set({ rivalPace });
      persist();
    },
    setDayNight: (dayNight) => {
      set({ dayNight });
      persist();
    },
    setCalm: (calm) => {
      set({ calm });
      persist();
    },
    setBigText: (bigText) => {
      set({ bigText });
      persist();
    },
    setGameSpeed: (v) => {
      set({ gameSpeed: v });
      persist();
    },
  };
});
