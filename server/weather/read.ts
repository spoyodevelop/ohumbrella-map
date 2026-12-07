import { db } from "../db.ts";
import type {
  CurrentWeatherResponse,
  RainfallTotalResponse,
  SidoStatsResponse,
  SurpriseRainResponse,
} from "../../shared/weather.ts";
import {
  assembleCurrentWeatherResponse,
  type CurrentWeatherRow,
  type VerifiedPopBucketRow,
} from "./currentResponse.ts";
import {
  assembleSidoStatsResponse,
  type SidoPopBucketRow,
  type SidoStatRow,
} from "./sidoResponse.ts";
import {
  assembleSurpriseRainResponse,
  SURPRISE_MAX_POP,
  type SurpriseRainRow,
} from "./surpriseRain.ts";
import {
  assembleRainfallTotalResponse,
  AUTUMN_RANGE,
  WINTER_RAIN_SINCE,
} from "./rainfallTotal.ts";
import { AUTUMN_RAINFALL_ROWS } from "./autumnRainfall.ts";
import { readWinterDailyAvg, readWinterRainfallRows } from "./rainfallStore.ts";

// 전국 252개 시군구 최신 날씨 + 실측 확률 일괄 반환
export async function getLatestWeather(): Promise<CurrentWeatherResponse> {
  // 시군구별 최신 상태는 수집 시점에 계산해 둔다.
  const [rowsRes, localStatsRes] = await Promise.all([
    db.execute(`
      SELECT
        h.time,
        h.sido_code as sidoCode,
        h.sigungu_code as sigunguCode,
        h.name,
        h.pop as kmaPop,
        h.pop_source_time as kmaPopSourceTime,
        h.pty,
        h.rn1,
        h.tmp,
        h.sky,
        h.sky_source_time as skySourceTime,
        h.updated_at as updatedAt
      FROM current_weather h
    `),

    db.execute(`
      SELECT
        f.sigungu_code,
        h.sido_code,
        f.predicted_pop,
        f.rain_count,
        f.total_count AS samples,
        ROUND(100.0 * f.rain_count / f.total_count, 1) AS rate
      FROM verified_accuracy_stats f
      JOIN current_weather h ON f.sigungu_code = h.sigungu_code
      WHERE f.total_count > 0
    `),
  ]);

  const rows = rowsRes.rows as unknown as CurrentWeatherRow[];
  if (rows.length === 0) {
    return { time: null, isStale: true, count: 0, data: {} };
  }

  const maxTime = rows.reduce(
    (latest, row) => (row.time > latest ? row.time : latest),
    rows[0].time,
  );
  const localStats = localStatsRes.rows as unknown as VerifiedPopBucketRow[];
  return assembleCurrentWeatherResponse(maxTime, rows, localStats);
}

// 17개 광역시도별 최신 집계 통계
export async function getSidoStats(): Promise<SidoStatsResponse> {
  const [res, bucketsRes] = await Promise.all([
    db.execute(`
      SELECT
        sido_code as sidoCode,
        MAX(time) as latestTime,
        ROUND(AVG(pop), 1) as avgPop,
        MAX(pop) as maxPop,
        ROUND(SUM(COALESCE(rn1, 0)), 1) as totalRain,
        SUM(CASE WHEN pty > 0 OR rn1 > 0 THEN 1 ELSE 0 END) as rainingCount,
        COUNT(*) as totalCount
      FROM current_weather
      GROUP BY sido_code
      ORDER BY sido_code ASC
    `),
    db.execute(`
      SELECT
        h.sido_code as sidoCode,
        f.predicted_pop as predictedPop,
        SUM(f.rain_count) as rainCount,
        SUM(f.total_count) as samples
      FROM verified_accuracy_stats f
      JOIN current_weather h ON f.sigungu_code = h.sigungu_code
      WHERE f.total_count > 0
      GROUP BY h.sido_code, f.predicted_pop
    `),
  ]);

  const stats = res.rows as unknown as (SidoStatRow & { latestTime: string })[];
  if (stats.length === 0) {
    return { time: null, stats: [] };
  }

  const maxTime = stats.reduce(
    (latest, row) => (row.latestTime > latest ? row.latestTime : latest),
    stats[0].latestTime,
  );
  const buckets = bucketsRes.rows as unknown as SidoPopBucketRow[];
  return assembleSidoStatsResponse(maxTime, stats, buckets);
}

// 예보 강수확률이 낮았는데 비가 관측된 시간을 시군구별로 모은다.
// 조건은 idx_verifications_surprise 부분 인덱스와 같아야 인덱스를 탄다.
export async function getSurpriseRain(): Promise<SurpriseRainResponse> {
  const [rowsRes, rangeRes] = await Promise.all([
    db.execute(`
      SELECT
        target_time as time,
        sigungu_code as sigunguCode,
        sido_code as sidoCode,
        name,
        predicted_pop as pop,
        actual_rn1 as rn1
      FROM forecast_verifications
      WHERE actual_rain = 1 AND predicted_pop <= ${SURPRISE_MAX_POP}
      ORDER BY target_time DESC, sigungu_code ASC
    `),
    // MIN과 MAX를 한 SELECT에 두면 SQLite가 인덱스 끝만 보는 최적화를 못 쓰고
    // 표 전체를 훑는다. 하위 쿼리로 나누면 기본키 인덱스에서 각각 한 행만 읽는다.
    db.execute(`
      SELECT
        (SELECT MIN(target_time) FROM forecast_verifications) as since,
        (SELECT MAX(target_time) FROM forecast_verifications) as until
    `),
  ]);

  const range = rangeRes.rows[0] as unknown as
    { since: string | null; until: string | null } | undefined;
  return assembleSurpriseRainResponse(
    { since: range?.since ?? null, until: range?.until ?? null },
    rowsRes.rows as unknown as SurpriseRainRow[],
  );
}

// 올가을은 끝난 기간이라 코드에 고정한 집계를 쓰고(scripts/build-autumn-rainfall.ts),
// 겨울 장마는 수집 때 갱신한 누적 표에서 시군구 252행과 날짜별 요약만 읽는다.
export async function getRainfallTotal(): Promise<RainfallTotalResponse> {
  const [winterRows, daily] = await Promise.all([
    readWinterRainfallRows(db),
    readWinterDailyAvg(db),
  ]);

  const autumnSince = AUTUMN_RAINFALL_ROWS.reduce<string | null>(
    (earliest, row) =>
      !earliest || row.firstTime < earliest ? row.firstTime : earliest,
    null,
  );
  const autumnUntil = AUTUMN_RAINFALL_ROWS.reduce<string | null>(
    (latest, row) => (!latest || row.lastTime > latest ? row.lastTime : latest),
    null,
  );
  const winterUntil = winterRows.reduce<string | null>(
    (latest, row) => (!latest || row.lastTime > latest ? row.lastTime : latest),
    null,
  );

  return assembleRainfallTotalResponse(
    {
      autumn: {
        since: autumnSince ?? AUTUMN_RANGE.since,
        until: autumnUntil,
      },
      winter: { since: WINTER_RAIN_SINCE, until: winterUntil },
    },
    [...AUTUMN_RAINFALL_ROWS, ...winterRows],
    daily,
  );
}
