import { CITY_TYPE_LABEL, CITY_TYPE_CSS } from '@/game/theme';
import { CITY_TYPE_INFO } from '@/game/cityType';
import type { CityType } from '@/game/types';

/** 凡例：マスの色と効果（収益倍率・出店費）の対応表。 */
const LEGEND_ORDER: CityType[] = ['urban', 'agriculture', 'rural'];

export function Legend() {
  return (
    <section>
      <h2 className="mb-2 font-display text-sm text-candy-teal">
        🎨 マスの色と効果
      </h2>
      <ul className="flex flex-col gap-1.5">
        {LEGEND_ORDER.map((type) => {
          const info = CITY_TYPE_INFO[type];
          const pct = Math.round((info.revenueMult - 1) * 100);
          const tag = pct === 0 ? '±0%' : `${pct > 0 ? '+' : ''}${pct}%`;
          const tagColor =
            pct > 0 ? '#5fd97a' : pct < 0 ? '#ff5d7a' : '#9aa0c8';
          return (
            <li
              key={type}
              className="rounded-pop bg-blueberry-600 px-2.5 py-1.5 text-xs shadow-pop"
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-bold">
                  <span
                    className="inline-block h-3 w-3 rounded-full"
                    style={{
                      backgroundColor: CITY_TYPE_CSS[type],
                      boxShadow: `0 0 6px ${CITY_TYPE_CSS[type]}99`,
                    }}
                  />
                  {CITY_TYPE_LABEL[type]}
                </span>
                <span className="flex items-center gap-1.5 font-data">
                  <span style={{ color: tagColor }}>収益 {tag}</span>
                  {info.buildMult < 1 && (
                    <span className="text-candy-teal">出店費安</span>
                  )}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-smoke-gray">
                {info.effect}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
