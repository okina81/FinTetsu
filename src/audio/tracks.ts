import type { SongId } from './songs';

/** 録音の曲（public/audio/bgm）。出どころは public/audio/CREDITS.md。 */
export type TrackId =
  | 'title'
  | 'spring1'
  | 'spring2'
  | 'summer'
  | 'autumn'
  | 'winter1'
  | 'winter2'
  | 'akajin'
  | 'boss'
  | 'settle'
  | 'victory';

/** 場面ごとの曲順。最後まで行くと loop 番目へ戻る。 */
type List = { tracks: TrackId[]; loop: number };
const LISTS: Record<SongId, List> = {
  title: { tracks: ['title'], loop: 0 },
  spring: { tracks: ['spring1', 'spring2'], loop: 0 },
  summer: { tracks: ['summer'], loop: 0 },
  autumn: { tracks: ['autumn'], loop: 0 },
  winter: { tracks: ['winter1', 'winter2'], loop: 0 },
  akajin: { tracks: ['akajin'], loop: 0 },
  settle: { tracks: ['settle'], loop: 0 },
  result: { tracks: ['victory', 'title'], loop: 1 },
};

/** その場面の i 曲目（純粋関数）。大アカジンのときだけ、専用の曲。 */
export function trackAt(song: SongId, i: number, big = false): TrackId {
  if (song === 'akajin' && big) return 'boss';
  const { tracks, loop } = LISTS[song];
  return tracks[
    i < tracks.length
      ? i
      : loop + ((i - tracks.length) % (tracks.length - loop))
  ];
}

export async function loadTrack(
  c: BaseAudioContext,
  id: TrackId,
): Promise<AudioBuffer> {
  const r = await fetch(`/audio/bgm/${id}.ogg`);
  if (!r.ok) throw new Error(`bgm ${id}: ${r.status}`);
  return c.decodeAudioData(await r.arrayBuffer());
}
