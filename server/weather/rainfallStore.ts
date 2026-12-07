import type { Client } from "@libsql/client";
import type { RainfallDailyAvg } from "../../shared/weather.ts";
import {
  WINTER_RAIN_SINCE,
  WINTER_RAIN_UNTIL,
  type RainfallTotalRow,
} from "./rainfallTotal.ts";

// 겨울 장마 누적값은 수집 때 미리 더해 둔다.
// API가 hourly_weather 기간 전체를 요청마다 훑으면 Turso 읽기 행 수가 빠르게 늘어난다.
//  - rainfall_daily_totals: 하루 × 시군구 집계. 수집한 날짜만 다시 계산한다.
//  - rainfall_daily_summary: 날짜별 전국 평균과 최대 1시간 강수량
//  - rainfall_period_totals: 기간 × 시군구 누적. API는 이 표의 시군구 252행만 읽는다.
export async function createRainfallTables(client: Client): Promise<void> {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS rainfall_daily_totals (
      date          TEXT NOT NULL,
      sigungu_code  TEXT NOT NULL,
      sido_code     TEXT NOT NULL,
      name          TEXT NOT NULL,
      total_mm      REAL NOT NULL,
      wet_hours     INTEGER NOT NULL,
      snow_hours    INTEGER NOT NULL,
      wet_tmp_sum   REAL,
      wet_tmp_count INTEGER NOT NULL,
      wet_tmp_max   REAL,
      peak_mm       REAL NOT NULL,
      peak_time     TEXT,
      first_time    TEXT NOT NULL,
      last_time     TEXT NOT NULL,
      PRIMARY KEY (date, sigungu_code)
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS rainfall_daily_summary (
      date      TEXT PRIMARY KEY,
      avg_mm    REAL NOT NULL,
      max1h_mm  REAL NOT NULL
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS rainfall_period_totals (
      period        TEXT NOT NULL,
      sigungu_code  TEXT NOT NULL,
      sido_code     TEXT NOT NULL,
      name          TEXT NOT NULL,
      total_mm      REAL NOT NULL,
      wet_hours     INTEGER NOT NULL,
      snow_hours    INTEGER NOT NULL,
      rain_avg_tmp  REAL,
      rain_max_tmp  REAL,
      peak_mm       REAL NOT NULL,
      peak_time     TEXT,
      first_time    TEXT NOT NULL,
      last_time     TEXT NOT NULL,
      PRIMARY KEY (period, sigungu_code)
    )
  `);
}

// 날짜 상한도 이 값과 바로 비교한다. "2026-12-20"은 "2026-12-20 06:00"보다 작으므로
// 상한 시각이 걸친 날은 남고, 자정 상한이면 그날 관측이 없어 행도 생기지 않는다.
const WINTER_UPPER_BOUND = WINTER_RAIN_UNTIL ?? "9999";

function nextDate(date: string): string {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

function isWinterTime(time: string): boolean {
  return time >= WINTER_RAIN_SINCE && time < WINTER_UPPER_BOUND;
}

// 하루치 시군구 집계와 전국 요약을 다시 계산한다. 같은 시각을 다시 수집해도 결과는 같다.
function dailyStatements(date: string) {
  const dayStart = `${date} 00:00`;
  const dayEnd = `${nextDate(date)} 00:00`;
  const since = dayStart > WINTER_RAIN_SINCE ? dayStart : WINTER_RAIN_SINCE;
  const until = dayEnd < WINTER_UPPER_BOUND ? dayEnd : WINTER_UPPER_BOUND;
  return [
    {
      sql: `
        INSERT INTO rainfall_daily_totals (
          date, sigungu_code, sido_code, name, total_mm, wet_hours, snow_hours,
          wet_tmp_sum, wet_tmp_count, wet_tmp_max, peak_mm, peak_time,
          first_time, last_time
        )
        WITH ranked AS (
          SELECT
            time, sigungu_code, sido_code, name, rn1, pty, tmp,
            ROW_NUMBER() OVER (
              PARTITION BY sigungu_code ORDER BY rn1 DESC, time ASC
            ) AS peak_rank
          FROM hourly_weather
          WHERE time >= ? AND time < ?
        )
        SELECT
          ?,
          sigungu_code,
          MAX(sido_code),
          MAX(name),
          COALESCE(SUM(rn1), 0),
          SUM(CASE WHEN rn1 > 0 OR pty > 0 THEN 1 ELSE 0 END),
          SUM(CASE WHEN pty IN (2, 3, 6, 7) THEN 1 ELSE 0 END),
          SUM(CASE WHEN rn1 > 0 OR pty > 0 THEN tmp END),
          COUNT(CASE WHEN rn1 > 0 OR pty > 0 THEN tmp END),
          MAX(CASE WHEN rn1 > 0 OR pty > 0 THEN tmp END),
          COALESCE(MAX(rn1), 0),
          MAX(CASE WHEN peak_rank = 1 THEN time END),
          MIN(time),
          MAX(time)
        FROM ranked
        GROUP BY sigungu_code
        ON CONFLICT(date, sigungu_code) DO UPDATE SET
          sido_code = excluded.sido_code,
          name = excluded.name,
          total_mm = excluded.total_mm,
          wet_hours = excluded.wet_hours,
          snow_hours = excluded.snow_hours,
          wet_tmp_sum = excluded.wet_tmp_sum,
          wet_tmp_count = excluded.wet_tmp_count,
          wet_tmp_max = excluded.wet_tmp_max,
          peak_mm = excluded.peak_mm,
          peak_time = excluded.peak_time,
          first_time = excluded.first_time,
          last_time = excluded.last_time
      `,
      args: [since, until, date],
    },
    {
      // 전국 평균은 그날 관측된 시군구 수로 나눈다.
      sql: `
        INSERT INTO rainfall_daily_summary (date, avg_mm, max1h_mm)
        SELECT
          date,
          ROUND(SUM(total_mm) / COUNT(*), 1),
          ROUND(MAX(peak_mm), 1)
        FROM rainfall_daily_totals
        WHERE date = ?
        GROUP BY date
        ON CONFLICT(date) DO UPDATE SET
          avg_mm = excluded.avg_mm,
          max1h_mm = excluded.max1h_mm
      `,
      args: [date],
    },
  ];
}

// 날짜별 집계를 더해 겨울 장마 누적을 시군구마다 한 행으로 다시 쓴다.
// 가장 많이 온 한 시간은 강수량이 같으면 이른 시각을 고른다.
const periodStatement = {
  sql: `
    INSERT INTO rainfall_period_totals (
      period, sigungu_code, sido_code, name, total_mm, wet_hours, snow_hours,
      rain_avg_tmp, rain_max_tmp, peak_mm, peak_time, first_time, last_time
    )
    WITH ranked AS (
      SELECT
        *,
        ROW_NUMBER() OVER (
          PARTITION BY sigungu_code ORDER BY peak_mm DESC, peak_time ASC
        ) AS peak_rank
      FROM rainfall_daily_totals
      WHERE date >= ? AND date < ?
    )
    SELECT
      'winter',
      sigungu_code,
      MAX(sido_code),
      MAX(name),
      SUM(total_mm),
      SUM(wet_hours),
      SUM(snow_hours),
      CASE WHEN SUM(wet_tmp_count) > 0
        THEN SUM(wet_tmp_sum) / SUM(wet_tmp_count) END,
      MAX(wet_tmp_max),
      MAX(peak_mm),
      MAX(CASE WHEN peak_rank = 1 THEN peak_time END),
      MIN(first_time),
      MAX(last_time)
    FROM ranked
    GROUP BY sigungu_code
    ON CONFLICT(period, sigungu_code) DO UPDATE SET
      sido_code = excluded.sido_code,
      name = excluded.name,
      total_mm = excluded.total_mm,
      wet_hours = excluded.wet_hours,
      snow_hours = excluded.snow_hours,
      rain_avg_tmp = excluded.rain_avg_tmp,
      rain_max_tmp = excluded.rain_max_tmp,
      peak_mm = excluded.peak_mm,
      peak_time = excluded.peak_time,
      first_time = excluded.first_time,
      last_time = excluded.last_time
  `,
  args: [WINTER_RAIN_SINCE.slice(0, 10), WINTER_UPPER_BOUND],
};

// 수집한 관측 시각이 속한 날짜만 다시 계산하고 겨울 누적을 갱신한다.
// 한 번에 읽는 행은 하루치 시간별 관측과 기간 동안의 날짜별 집계뿐이다.
export async function refreshWinterRainfall(
  client: Client,
  times: readonly string[],
): Promise<void> {
  const dates = [
    ...new Set(times.filter(isWinterTime).map((time) => time.slice(0, 10))),
  ];
  if (dates.length === 0) return;
  await client.batch(
    [...dates.flatMap(dailyStatements), periodStatement],
    "write",
  );
}

// 겨울 장마 시작일부터 지금까지 모든 날짜를 다시 계산한다. 마이그레이션에서만 쓴다.
export async function rebuildWinterRainfall(client: Client): Promise<number> {
  const result = await client.execute({
    sql: `
      SELECT MAX(time) AS last FROM hourly_weather
      WHERE time >= ? AND time < ?
    `,
    args: [WINTER_RAIN_SINCE, WINTER_UPPER_BOUND],
  });
  const last = result.rows[0]?.last as string | null | undefined;
  if (!last) return 0;

  const times: string[] = [];
  for (
    let date = WINTER_RAIN_SINCE.slice(0, 10);
    date <= last.slice(0, 10);
    date = nextDate(date)
  ) {
    times.push(`${date} 00:00`);
  }
  await refreshWinterRainfall(client, times);
  return times.length;
}

export async function readWinterRainfallRows(
  client: Client,
): Promise<RainfallTotalRow[]> {
  const res = await client.execute(`
    SELECT
      sigungu_code as sigunguCode,
      period,
      sido_code as sidoCode,
      name,
      total_mm as totalMm,
      wet_hours as wetHours,
      snow_hours as snowHours,
      rain_avg_tmp as rainAvgTmp,
      rain_max_tmp as rainMaxTmp,
      peak_mm as peakMm,
      peak_time as peakTime,
      first_time as firstTime,
      last_time as lastTime
    FROM rainfall_period_totals
    WHERE period = 'winter'
  `);
  return res.rows as unknown as RainfallTotalRow[];
}

export async function readWinterDailyAvg(
  client: Client,
): Promise<RainfallDailyAvg[]> {
  const res = await client.execute({
    sql: `
      SELECT date, avg_mm as avgMm, max1h_mm as max1hMm
      FROM rainfall_daily_summary
      WHERE date >= ? AND date < ?
      ORDER BY date ASC
    `,
    args: [WINTER_RAIN_SINCE.slice(0, 10), WINTER_UPPER_BOUND],
  });
  return res.rows as unknown as RainfallDailyAvg[];
}
