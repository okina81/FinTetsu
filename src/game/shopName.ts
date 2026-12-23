const SUFFIX = {
  1: 'の屋台',
  2: 'の店',
  3: 'の本店',
  4: '工場',
  5: '本社ビル',
} as const;

/** 名産とレベルから決まる店名（例：みそラーメンの屋台 → みそラーメン本社ビル）。 */
export const shopName = (product: string, level: 1 | 2 | 3 | 4 | 5): string =>
  product + SUFFIX[level];
