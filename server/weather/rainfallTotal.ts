import type {
  RainfallDailyAvg,
  RainfallPeriodKey,
  RainfallPeriodTotal,
  RainfallTotalResponse,
} from "../../shared/weather.ts";

export const RAINFALL_PERIOD_KEYS = [
  "autumn",
  "winter",
] as const satisfies readonly RainfallPeriodKey[];

// 겨울 장마: 12월 5일부터 12월 9일까지 관측된 강수를 더한다.
// 12월 10일부터 눈이 예보되어 그 전날 자정으로 기록을 마감했다.
// WINTER_RAIN_UNTIL은 포함하지 않는 상한이고, null이면 지금까지 더한다.
export const WINTER_RAIN_SINCE = "2026-12-05 00:00";
export const WINTER_RAIN_UNTIL: string | null = "2026-12-10 00:00";

// 올가을 전체: V2 수집 시작(9월 13일)부터 11월 말까지. until은 포함하지 않는다.
export const AUTUMN_RANGE = {
  since: "2026-09-13 00:00",
  until: "2026-12-01 00:00",
} as const;

export const RAINFALL_LABELS: Record<RainfallPeriodKey, string> = {
  autumn: "올가을 전체",
  winter: "겨울 장마",
};

export interface RainfallTotalRow {
  sigunguCode: string;
  sidoCode: string;
  name: string;
  period: RainfallPeriodKey;
  totalMm: number;
  wetHours: number;
  snowHours: number;
  rainAvgTmp: number | null;
  rainMaxTmp: number | null;
  peakMm: number;
  peakTime: string | null;
  firstTime: string;
  lastTime: string;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

const emptyTotal = (): RainfallPeriodTotal => ({
  totalMm: 0,
  wetHours: 0,
  snowHours: 0,
  rainAvgTmp: null,
  rainMaxTmp: null,
  peakMm: 0,
  peakTime: null,
});

const byPeriod = <T>(make: () => T): Record<RainfallPeriodKey, T> => ({
  autumn: make(),
  winter: make(),
});

export function assembleRainfallTotalResponse(
  ranges: Record<RainfallPeriodKey, { since: string; until: string | null }>,
  rows: readonly RainfallTotalRow[],
  daily: readonly RainfallDailyAvg[] = [],
): RainfallTotalResponse {
  const response: RainfallTotalResponse = {
    periods: {
      autumn: { label: RAINFALL_LABELS.autumn, ...ranges.autumn, closed: true },
      winter: {
        label: RAINFALL_LABELS.winter,
        ...ranges.winter,
        closed: WINTER_RAIN_UNTIL !== null,
      },
    },
    daily: daily.map((day) => ({
      date: day.date,
      avgMm: round1(day.avgMm),
      max1hMm: round1(day.max1hMm),
    })),
    regions: {},
    sidos: {},
  };

  const sidoSums: Record<string, Record<RainfallPeriodKey, number>> = {};
  for (const row of rows) {
    let region = response.regions[row.sigunguCode];
    if (!region) {
      region = {
        sidoCode: row.sidoCode,
        name: row.name,
        totals: byPeriod(emptyTotal),
      };
      response.regions[row.sigunguCode] = region;
      const sido = (response.sidos[row.sidoCode] ??= {
        regionCount: 0,
        avgMm: byPeriod(() => 0),
        maxMm: byPeriod(() => 0),
        maxCode: byPeriod(() => row.sigunguCode),
      });
      sido.regionCount += 1;
    }

    const totalMm = round1(row.totalMm);
    region.totals[row.period] = {
      totalMm,
      wetHours: Number(row.wetHours) || 0,
      snowHours: Number(row.snowHours) || 0,
      rainAvgTmp:
        row.rainAvgTmp != null && Number.isFinite(Number(row.rainAvgTmp))
          ? round1(Number(row.rainAvgTmp))
          : null,
      rainMaxTmp:
        row.rainMaxTmp != null && Number.isFinite(Number(row.rainMaxTmp))
          ? round1(Number(row.rainMaxTmp))
          : null,
      peakMm: round1(row.peakMm),
      peakTime: row.peakMm > 0 ? row.peakTime : null,
    };

    const sido = response.sidos[row.sidoCode];
    const sums = (sidoSums[row.sidoCode] ??= byPeriod(() => 0));
    sums[row.period] += row.totalMm;
    if (totalMm > sido.maxMm[row.period]) {
      sido.maxMm[row.period] = totalMm;
      sido.maxCode[row.period] = row.sigunguCode;
    }
  }

  // 시도 값은 시군구 평균이다. 합계는 시군구가 많은 시도일수록 커진다.
  for (const [code, sido] of Object.entries(response.sidos)) {
    for (const key of RAINFALL_PERIOD_KEYS) {
      sido.avgMm[key] = round1(sidoSums[code][key] / sido.regionCount);
    }
  }

  return response;
}
