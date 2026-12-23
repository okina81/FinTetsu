/** 円を「万」「億」単位で表示。 */
export function formatMan(yen: number): string {
  const man = Math.round(yen / 10000);
  const sign = man < 0 ? '−' : '';
  const abs = Math.abs(man);
  if (abs >= 10000) {
    const oku = Math.floor(abs / 10000);
    const rest = abs % 10000;
    return `${sign}${oku}億${rest > 0 ? `${rest.toLocaleString('ja-JP')}万` : ''}円`;
  }
  return `${sign}${abs.toLocaleString('ja-JP')}万円`;
}
