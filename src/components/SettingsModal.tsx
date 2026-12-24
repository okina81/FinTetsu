import { useGameStore } from '@/store/gameStore';
import {
  GAME_SPEEDS,
  useSettingsStore,
  type Quality,
  type RivalPace,
} from '@/store/settingsStore';
import { useViewStore } from '@/store/viewStore';
import { useState } from 'react';
import { resetTips } from './Tip';
import { Backdrop, Cmd, Win, Z } from './Window';

/** ゲーム中の「そのほか」メニュー。 */
export function MoreMenu({ onClose }: { onClose: () => void }) {
  const setPanel = useViewStore((s) => s.setPanel);
  const saveGame = useGameStore((s) => s.saveGame);
  const [saved, setSaved] = useState(false);
  return (
    <Backdrop>
      <Win
        z={Z.panel}
        title={<span className="text-lg">メニュー</span>}
        onCancel={onClose}
        className="w-72 animate-pop-in"
        bodyClass="p-1.5"
      >
        <Cmd
          first
          icon="map"
          label="マップを見る"
          onSelect={() => {
            onClose();
            useViewStore.getState().setMode('map');
          }}
        />
        <Cmd
          icon="company"
          label="会社情報"
          onSelect={() => setPanel('company')}
        />
        <Cmd
          icon="save"
          label="セーブ"
          note={saved ? 'しました' : undefined}
          onSelect={() => {
            saveGame();
            setSaved(true);
          }}
        />
        <Cmd icon="book" label="遊び方" onSelect={() => setPanel('guide')} />
        <Cmd icon="gear" label="設定" onSelect={() => setPanel('settings')} />
        <Cmd
          icon="home"
          label="タイトルへ"
          onSelect={() => {
            onClose();
            useGameStore.setState({ started: false });
          }}
        />
        <Cmd icon="train" label="ゲームにもどる" onSelect={onClose} />
      </Win>
    </Backdrop>
  );
}

const QUALITIES: [Quality, string][] = [
  ['auto', '自動'],
  ['high', '高い'],
  ['normal', 'ふつう'],
  ['light', '軽い'],
];

const PACES: [RivalPace, string, string][] = [
  ['click', 'じっくり', '1つずつ、クリックで進みます'],
  ['auto', 'ふつう', '読める速さで進み、クリックで早送りできます'],
  ['digest', 'まとめだけ', '飛ばして、自分に関わることだけ知らせます'],
];

/** 音量・速度・画質・全画面。 */
export function SettingsModal({ onClose }: { onClose: () => void }) {
  const s = useSettingsStore();
  const vol: [string, number, (v: number) => void][] = [
    ['全体の音量', s.masterVolume, s.setMasterVolume],
    ['音楽', s.bgmVolume, s.setBgmVolume],
    ['効果音', s.seVolume, s.setSeVolume],
  ];
  return (
    <Backdrop>
      <Win
        z={Z.modal}
        title={<span className="text-lg">設定</span>}
        onCancel={onClose}
        className="max-h-full w-full max-w-[400px] animate-pop-in"
        bodyClass="flex flex-col gap-3 p-4"
      >
        {vol.map(([label, v, set]) => (
          <label key={label} className="block text-sm">
            <span className="flex justify-between">
              <span>{label}</span>
              <span className="tabular-nums">{Math.round(v * 100)}</span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={v}
              onChange={(e) => set(Number(e.target.value))}
              className="w-full accent-frame-dark"
            />
          </label>
        ))}
        <div>
          <p className="mb-1 text-sm">ゲームの速さ</p>
          <div className="flex gap-2">
            {GAME_SPEEDS.map((sp) => (
              <button
                key={sp}
                type="button"
                aria-pressed={s.gameSpeed === sp}
                onClick={() => s.setGameSpeed(sp)}
                className={`btn flex-1 px-1 ${s.gameSpeed === sp ? 'btn-on' : ''}`}
              >
                ×{sp}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 text-sm">ライバルの番</p>
          <div className="flex gap-2">
            {PACES.map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={s.rivalPace === v}
                onClick={() => s.setRivalPace(v)}
                className={`btn flex-1 px-1 ${s.rivalPace === v ? 'btn-on' : ''}`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-ink-soft">
            {PACES.find(([v]) => v === s.rivalPace)?.[2]}
          </p>
        </div>
        <div>
          <p className="mb-1 text-sm">画質</p>
          <div className="flex gap-2">
            {QUALITIES.map(([q, label]) => (
              <button
                key={q}
                type="button"
                aria-pressed={s.quality === q}
                onClick={() => s.setQuality(q)}
                className={`btn flex-1 px-1 ${s.quality === q ? 'btn-on' : ''}`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-ink-soft">
            「自動」は、動きが重いときに画質を下げます
          </p>
        </div>
        <button
          type="button"
          aria-pressed={s.dayNight}
          className={`btn ${s.dayNight ? 'btn-on' : ''}`}
          onClick={() => s.setDayNight(!s.dayNight)}
        >
          昼と夜の移り変わり：{s.dayNight ? 'あり' : 'なし（いつも昼）'}
        </button>
        <button
          type="button"
          aria-pressed={s.calm}
          className={`btn ${s.calm ? 'btn-on' : ''}`}
          onClick={() => s.setCalm(!s.calm)}
        >
          揺れと点滅：{s.calm ? 'へらす' : 'ふつう'}
        </button>
        <button
          type="button"
          aria-pressed={s.bigText}
          className={`btn ${s.bigText ? 'btn-on' : ''}`}
          onClick={() => s.setBigText(!s.bigText)}
        >
          文字の大きさ：{s.bigText ? '大きい' : 'ふつう'}
        </button>
        <button type="button" className="btn" onClick={resetTips}>
          ふくろうのヒントをもう一度出す
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen?.();
            else void document.documentElement.requestFullscreen?.();
          }}
        >
          全画面の切り替え
        </button>
        <p className="text-xs text-ink-soft">
          音楽：CleytonKauffman、tomcat、Fupi、skrjablin、Zane Little
          Music、Kistol、fluffclipse、yd、Spring Spring、RandomMind
          <br />
          効果音：Kenney、rubberduck、bart、qubodup、AntumDeluge
          <br />
          （OpenGameArt で CC0 として公開されている作品）
        </p>
      </Win>
    </Backdrop>
  );
}
