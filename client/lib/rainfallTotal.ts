import type {
  RainfallPeriodKey,
  RainfallTotalResponse,
} from "../api/rainfallTotal";

// 비율: 겨울 장마 ÷ 올가을 전체 (%). 기간: 그 기간의 누적 강수량(mm).
export type RainfallView = "ratio" | RainfallPeriodKey;

const round1 = (value: number) => Math.round(value * 10) / 10;

// 시군구는 그 지역 값, 시도는 소속 시군구 평균으로 본다.
export function periodMm(
  data: RainfallTotalResponse | null,
  code: string,
  key: RainfallPeriodKey,
): number {
  if (!data) return 0;
  return code.length === 5
    ? (data.regions[code]?.totals[key].totalMm ?? 0)
    : (data.sidos[code]?.avgMm[key] ?? 0);
}

// 올가을 전체 강수량 대비 겨울 장마 비율(%). 가을 강수가 없으면 null.
export function rainfallRatio(
  data: RainfallTotalResponse | null,
  code: string,
): number | null {
  if (!data) return null;
  const autumn = periodMm(data, code, "autumn");
  if (autumn <= 0) return null;
  return round1((periodMm(data, code, "winter") / autumn) * 100);
}

export function rainfallValue(
  data: RainfallTotalResponse | null,
  code: string,
  view: RainfallView,
): number {
  if (!data) return 0;
  if (view === "ratio") return rainfallRatio(data, code) ?? 0;
  return periodMm(data, code, view);
}

// 지도 색의 기준값: 비율 뷰는 100%를 기준 상한으로 두고,
// 기간 뷰는 현재 단계에서 가장 많이 온 지역을 기준으로 삼는다.
export function rainfallScale(
  data: RainfallTotalResponse | null,
  codes: readonly string[],
  view: RainfallView,
): number {
  if (view === "ratio") return 100;
  return codes.reduce(
    (max, code) => Math.max(max, rainfallValue(data, code, view)),
    0,
  );
}

// 단계 색은 rain-page.css의 --rainfall-map-* 토큰에 둔다.
export function rainfallColor(value: number, scale: number): string {
  if (value <= 0 || scale <= 0) return "var(--rainfall-map-empty)";
  const t = Math.min(value / scale, 1);
  if (t <= 0.5) {
    return `color-mix(in oklab, var(--rainfall-map-mid) ${Math.round(t * 200)}%, var(--rainfall-map-low))`;
  }
  return `color-mix(in oklab, var(--rainfall-map-high) ${Math.round((t - 0.5) * 200)}%, var(--rainfall-map-mid))`;
}

// 비율 순위는 올가을 대비 비율 순, 기간 순위는 누적 강수량 순.
export function rainfallRanking(
  data: RainfallTotalResponse | null,
  view: RainfallView,
  limit = 10,
  minValue = 0,
): string[] {
  if (!data) return [];
  return Object.keys(data.regions)
    .map((code) => ({ code, value: rainfallValue(data, code, view) }))
    .filter(({ value }) => (minValue > 0 ? value >= minValue : value > 0))
    .sort((a, b) => b.value - a.value || a.code.localeCompare(b.code))
    .slice(0, limit)
    .map(({ code }) => code);
}

// 해당 시도 소속 시군구 중 올가을 대비 비율의 최댓값.
// 전국 지도에서 기준선 필터를 걸 때, 조건을 넘는 시군구가 하나라도 있는 시도를 살린다.
export function sidoMaxRatio(
  data: RainfallTotalResponse | null,
  sidoCode: string,
): number {
  if (!data) return 0;
  let max = 0;
  for (const [code, region] of Object.entries(data.regions)) {
    if (region.sidoCode !== sidoCode) continue;
    const ratio = rainfallRatio(data, code);
    if (ratio != null && ratio > max) max = ratio;
  }
  return max;
}

// 올가을 대비 minRatio(%) 이상인 시군구 수. sidoCode를 주면 그 시도 안에서만 센다.
export function countRegionsAtRatio(
  data: RainfallTotalResponse | null,
  minRatio: number,
  sidoCode?: string,
): { matched: number; total: number } {
  if (!data) return { matched: 0, total: 0 };
  let matched = 0;
  let total = 0;
  for (const [code, region] of Object.entries(data.regions)) {
    if (sidoCode && region.sidoCode !== sidoCode) continue;
    total += 1;
    const ratio = rainfallRatio(data, code);
    if (minRatio <= 0 || (ratio != null && ratio >= minRatio)) {
      matched += 1;
    }
  }
  return { matched, total };
}

export interface TopRatioRegion {
  code: string;
  sidoCode: string;
  name: string;
  autumnMm: number;
  winterMm: number;
  ratio: number;
}

export interface WarmestRainRecord {
  code: string;
  sidoCode: string;
  name: string;
  tmp: number;
}

export interface WinterNationalSummary {
  total: number;
  overHalf: number;
  overFull: number;
  avgAutumnMm: number;
  avgWinterMm: number;
  totalSnowHours: number;
  avgWetHours: number;
  avgRainTmp: number | null;
  topRatioRegion: TopRatioRegion | null;
  warmestRain: WarmestRainRecord | null;
}

export function winterSummary(
  data: RainfallTotalResponse | null,
): WinterNationalSummary {
  const entries = data ? Object.entries(data.regions) : [];
  if (entries.length === 0) {
    return {
      total: 0,
      overHalf: 0,
      overFull: 0,
      avgAutumnMm: 0,
      avgWinterMm: 0,
      totalSnowHours: 0,
      avgWetHours: 0,
      avgRainTmp: null,
      topRatioRegion: null,
      warmestRain: null,
    };
  }

  let overHalf = 0;
  let overFull = 0;
  let autumnSum = 0;
  let winterSum = 0;
  let wetHoursSum = 0;
  let snowHoursSum = 0;
  let tmpSum = 0;
  let tmpCount = 0;
  let topRatioRegion: TopRatioRegion | null = null;
  let warmestRain: WarmestRainRecord | null = null;

  for (const [code, region] of entries) {
    const autumn = region.totals.autumn.totalMm;
    const winter = region.totals.winter;
    autumnSum += autumn;
    winterSum += winter.totalMm;
    wetHoursSum += winter.wetHours;
    snowHoursSum += winter.snowHours;
    if (winter.rainAvgTmp != null) {
      tmpSum += winter.rainAvgTmp;
      tmpCount += 1;
    }
    if (
      winter.rainMaxTmp != null &&
      (!warmestRain ||
        winter.rainMaxTmp > warmestRain.tmp ||
        (winter.rainMaxTmp === warmestRain.tmp && code < warmestRain.code))
    ) {
      warmestRain = {
        code,
        sidoCode: region.sidoCode,
        name: region.name,
        tmp: winter.rainMaxTmp,
      };
    }
    if (autumn > 0) {
      const ratio = round1((winter.totalMm / autumn) * 100);
      if (ratio >= 50) overHalf += 1;
      if (ratio >= 100) overFull += 1;
      if (
        !topRatioRegion ||
        ratio > topRatioRegion.ratio ||
        (ratio === topRatioRegion.ratio && code < topRatioRegion.code)
      ) {
        topRatioRegion = {
          code,
          sidoCode: region.sidoCode,
          name: region.name,
          autumnMm: autumn,
          winterMm: winter.totalMm,
          ratio,
        };
      }
    }
  }

  return {
    total: entries.length,
    overHalf,
    overFull,
    avgAutumnMm: round1(autumnSum / entries.length),
    avgWinterMm: round1(winterSum / entries.length),
    totalSnowHours: snowHoursSum,
    avgWetHours: round1(wetHoursSum / entries.length),
    avgRainTmp: tmpCount > 0 ? round1(tmpSum / tmpCount) : null,
    topRatioRegion,
    warmestRain,
  };
}

export function sidoPeriodStats(
  data: RainfallTotalResponse,
  sidoCode: string,
  key: RainfallPeriodKey,
): { avgWetHours: number; snowHours: number; avgRainTmp: number | null } {
  const members = Object.values(data.regions).filter(
    (region) => region.sidoCode === sidoCode,
  );
  if (members.length === 0) {
    return { avgWetHours: 0, snowHours: 0, avgRainTmp: null };
  }
  let wetSum = 0;
  let snowSum = 0;
  let tmpSum = 0;
  let tmpCount = 0;
  for (const region of members) {
    const total = region.totals[key];
    wetSum += total.wetHours;
    snowSum += total.snowHours;
    if (total.rainAvgTmp != null) {
      tmpSum += total.rainAvgTmp;
      tmpCount += 1;
    }
  }
  return {
    avgWetHours: Math.round(wetSum / members.length),
    snowHours: snowSum,
    avgRainTmp: tmpCount > 0 ? round1(tmpSum / tmpCount) : null,
  };
}

export function formatMm(mm: number): string {
  return `${round1(mm)}mm`;
}

export function formatPercent(pct: number): string {
  return `${Math.round(pct)}%`;
}

export function formatTmp(tmp: number): string {
  return `${round1(tmp)}℃`;
}
