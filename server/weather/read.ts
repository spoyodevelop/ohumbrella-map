import { db } from "../db.ts";
import type {
  CurrentWeatherResponse,
  RainfallDailyAvg,
  RainfallPeriodKey,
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
  WINTER_RAIN_UNTIL,
  type RainfallTotalRow,
} from "./rainfallTotal.ts";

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
    db.execute(`
      SELECT MIN(target_time) as since, MAX(target_time) as until
      FROM forecast_verifications
    `),
  ]);

  const range = rangeRes.rows[0] as unknown as
    { since: string | null; until: string | null } | undefined;
  return assembleSurpriseRainResponse(
    { since: range?.since ?? null, until: range?.until ?? null },
    rowsRes.rows as unknown as SurpriseRainRow[],
  );
}

// 한 기간(since 포함, until 제외) 동안 시군구별로 관측된 강수량과 강수 시간·기온을 모은다.
// 가장 많이 온 한 시간은 같은 시군구에서 강수량이 같으면 이른 시각을 고른다.
async function queryRainfallPeriod(
  period: RainfallPeriodKey,
  since: string,
  until: string,
): Promise<RainfallTotalRow[]> {
  const res = await db.execute({
    sql: `
      WITH ranked AS (
        SELECT
          time,
          sigungu_code,
          sido_code,
          name,
          rn1,
          pty,
          tmp,
          ROW_NUMBER() OVER (
            PARTITION BY sigungu_code ORDER BY rn1 DESC, time ASC
          ) AS peak_rank
        FROM hourly_weather
        WHERE time >= ? AND time < ?
      )
      SELECT
        sigungu_code as sigunguCode,
        ? as period,
        MAX(sido_code) as sidoCode,
        MAX(name) as name,
        COALESCE(SUM(rn1), 0) as totalMm,
        SUM(CASE WHEN rn1 > 0 OR pty > 0 THEN 1 ELSE 0 END) as wetHours,
        SUM(CASE WHEN pty IN (2, 3, 6, 7) THEN 1 ELSE 0 END) as snowHours,
        AVG(CASE WHEN rn1 > 0 OR pty > 0 THEN tmp END) as rainAvgTmp,
        MAX(CASE WHEN rn1 > 0 OR pty > 0 THEN tmp END) as rainMaxTmp,
        COALESCE(MAX(rn1), 0) as peakMm,
        MAX(CASE WHEN peak_rank = 1 THEN time END) as peakTime,
        MIN(time) as firstTime,
        MAX(time) as lastTime
      FROM ranked
      GROUP BY sigungu_code
    `,
    args: [since, until, period],
  });
  return res.rows as unknown as RainfallTotalRow[];
}

async function queryWinterDaily(
  since: string,
  until: string,
): Promise<RainfallDailyAvg[]> {
  const res = await db.execute({
    sql: `
      SELECT
        substr(time, 1, 10) as date,
        ROUND(COALESCE(SUM(rn1), 0) / COUNT(DISTINCT sigungu_code), 1) as avgMm,
        ROUND(COALESCE(MAX(rn1), 0), 1) as max1hMm
      FROM hourly_weather
      WHERE time >= ? AND time < ?
      GROUP BY date
      ORDER BY date ASC
    `,
    args: [since, until],
  });
  return res.rows as unknown as RainfallDailyAvg[];
}

// 가을 전체 기록은 다시 바뀌지 않으므로 프로세스마다 한 번만 읽는다.
let autumnRowsCache: Promise<RainfallTotalRow[]> | null = null;

function autumnRows(): Promise<RainfallTotalRow[]> {
  if (!autumnRowsCache) {
    autumnRowsCache = queryRainfallPeriod(
      "autumn",
      AUTUMN_RANGE.since,
      AUTUMN_RANGE.until,
    );
    autumnRowsCache.catch(() => {
      autumnRowsCache = null;
    });
  }
  return autumnRowsCache;
}

// 올가을 전체(9/13~11/30)와 12월 5일 이후 겨울 장마 누적 강수량을 시군구별로 비교한다.
export async function getRainfallTotal(): Promise<RainfallTotalResponse> {
  const winterUpperBound = WINTER_RAIN_UNTIL ?? "9999";
  const [winterRows, cachedAutumnRows, daily] = await Promise.all([
    queryRainfallPeriod("winter", WINTER_RAIN_SINCE, winterUpperBound),
    autumnRows(),
    queryWinterDaily(WINTER_RAIN_SINCE, winterUpperBound),
  ]);

  const autumnSince = cachedAutumnRows.reduce<string | null>(
    (earliest, row) =>
      !earliest || row.firstTime < earliest ? row.firstTime : earliest,
    null,
  );
  const autumnUntil = cachedAutumnRows.reduce<string | null>(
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
    [...cachedAutumnRows, ...winterRows],
    daily,
  );
}
