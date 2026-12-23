/**
 * 乱数。種・ターン・席・用途から決まるので、同じ種なら同じ出目になる。
 * 状態を持たないため、セーブ直前に戻ってもサイコロは振り直せない。
 * 「きょうの決戦」で全員が同じ条件になるのも、この性質による。
 */
export const rng = {
  /** 0 以上 1 未満。key は用途、i は同じ用途で何回目か。 */
  at(seed: number, turn: number, seat: number, key: string, i = 0): number {
    let h = 2166136261 ^ seed;
    const text = `${turn}/${seat}/${key}/${i}`;
    for (let k = 0; k < text.length; k++)
      h = Math.imul(h ^ text.charCodeAt(k), 16777619);
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  },
};

/** 新しいゲームの種。 */
export const freshSeed = (): number => Math.floor(Math.random() * 2 ** 31);

/** 日付（YYYY-MM-DD）から決まる種。 */
export function dailySeed(date: string): number {
  return Math.floor(rng.at(20260401, 0, 0, `daily:${date}`) * 2 ** 31);
}

/** 端末の日付（YYYY-MM-DD）。 */
export function today(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
