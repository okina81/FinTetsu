import { describe, it, expect } from 'vitest';
import { seGain } from './sfx';
import {
  bgmGain,
  sectionIndexAt,
  localStepAt,
  isFillBar,
  moodFor,
  applyMoodToNote,
} from './bgm';

describe('audio gain', () => {
  it('seGain = master × se（0–1 にクランプ）', () => {
    expect(seGain(0.5, 0.8)).toBeCloseTo(0.4);
    expect(seGain(1.5, 1)).toBe(1); // master クランプ
    expect(seGain(-1, 0.5)).toBe(0);
  });

  it('bgmGain は控えめ（×0.16 係数）', () => {
    expect(bgmGain(1, 1)).toBeCloseTo(0.16);
    expect(bgmGain(0.5, 0.5)).toBeCloseTo(0.04);
    expect(bgmGain(0, 1)).toBe(0);
  });
});

describe('bgm セクション進行', () => {
  it("16 小節（128 ステップ）を A → A' → B → A の 4 セクションで巡回する", () => {
    // 各セクション 4 小節 = 32 ステップ。境界と巡回を確認する。
    expect(sectionIndexAt(0)).toBe(0); // A
    expect(sectionIndexAt(31)).toBe(0); // A の最終ステップ
    expect(sectionIndexAt(32)).toBe(1); // A'
    expect(sectionIndexAt(63)).toBe(1);
    expect(sectionIndexAt(64)).toBe(2); // B
    expect(sectionIndexAt(95)).toBe(2);
    expect(sectionIndexAt(96)).toBe(3); // A（2 周目の A）
    expect(sectionIndexAt(127)).toBe(3);
    expect(sectionIndexAt(128)).toBe(0); // 次の周へ巡回
  });

  it('localStepAt はセクション内の相対位置（0〜31）を返す', () => {
    expect(localStepAt(0)).toBe(0);
    expect(localStepAt(32)).toBe(0);
    expect(localStepAt(45)).toBe(13);
    expect(localStepAt(128)).toBe(0);
  });

  it('isFillBar はセクション最終小節（24〜31）でのみ true', () => {
    expect(isFillBar(0)).toBe(false);
    expect(isFillBar(23)).toBe(false);
    expect(isFillBar(24)).toBe(true);
    expect(isFillBar(31)).toBe(true);
  });
});

describe('景気ムード連動', () => {
  it('moodFor は不況 ≤2 / 好況 ≥4 / それ以外は通常', () => {
    expect(moodFor(1)).toBe('gloomy');
    expect(moodFor(2)).toBe('gloomy');
    expect(moodFor(3)).toBe('normal');
    expect(moodFor(4)).toBe('bright');
    expect(moodFor(5)).toBe('bright');
  });

  it('applyMoodToNote は gloomy のとき長3/6/7度を短くする', () => {
    expect(applyMoodToNote(4, 'gloomy')).toBe(3); // 長3度→短3度
    expect(applyMoodToNote(9, 'gloomy')).toBe(8); // 長6度→短6度
    expect(applyMoodToNote(11, 'gloomy')).toBe(10); // 長7度→短7度
    expect(applyMoodToNote(0, 'gloomy')).toBe(0); // ルートはそのまま
    expect(applyMoodToNote(null, 'gloomy')).toBeNull(); // 休符は休符のまま
  });

  it('applyMoodToNote は normal/bright のとき音を変えない', () => {
    expect(applyMoodToNote(4, 'normal')).toBe(4);
    expect(applyMoodToNote(9, 'bright')).toBe(9);
  });
});
