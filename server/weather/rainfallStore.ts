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

// 겨울 장마 기간. until은 포함하지 않는 시각 상한이고 null이면 끝이 없다.
// 테스트는 다른 기간을 넘겨 마감 동작을 확인한다.
export interface WinterRange {
  since: string;
  until: string | null;
}

const WINTER_RANGE: WinterRange = {
  since: WINTER_RAIN_SINCE,
  until: WINTER_RAIN_UNTIL,
};

function nextDate(date: string): string {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

// 시각 열("YYYY-MM-DD HH:MM")과 날짜 열("YYYY-MM-DD")에 쓸 상한.
// 날짜 문자열은 그날 자정 시각 문자열보다 작아서("2026-12-10" < "2026-12-10 00:00")
// 시각 상한을 날짜 열에 그대로 쓰면 자정 상한인 날이 남는다. 그래서 날짜 상한은 따로 둔다:
// 자정 상한이면 그날을 빼고, 하루 중간 상한이면 걸친 날까지 넣는다.
function winterBounds(range: WinterRange) {
  const timeUntil = range.until ?? "9999";
  const dateUntil =
    range.until == null
      ? "9999"
      : range.until.endsWith(" 00:00")
        ? range.until.slice(0, 10)
        : nextDate(range.until.slice(0, 10));
  return {
    since: range.since,
    timeUntil,
    dateSince: range.since.slice(0, 10),
    dateUntil,
  };
}

type WinterBounds = ReturnType<typeof winterBounds>;

function isWinterTime(time: string, bounds: WinterBounds): boolean {
  return time >= bounds.since && time < bounds.timeUntil;
}

// 하루치 시군구 집계와 전국 요약을 다시 계산한다. 같은 시각을 다시 수집해도 결과는 같다.
function dailyStatements(date: string, bounds: WinterBounds) {
  const dayStart = `${date} 00:00`;
  const dayEnd = `${nextDate(date)} 00:00`;
  const since = dayStart > bounds.since ? dayStart : bounds.since;
  const until = dayEnd < bounds.timeUntil ? dayEnd : bounds.timeUntil;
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
// 마감 뒤 날짜의 집계가 남아 있어도 날짜 상한으로 걸러 더하지 않는다.
const periodStatement = (bounds: WinterBounds) => ({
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
  args: [bounds.dateSince, bounds.dateUntil],
});

// 수집한 관측 시각이 속한 날짜만 다시 계산하고 겨울 누적을 갱신한다.
// 한 번에 읽는 행은 하루치 시간별 관측과 기간 동안의 날짜별 집계뿐이다.
export async function refreshWinterRainfall(
  client: Client,
  times: readonly string[],
  range: WinterRange = WINTER_RANGE,
): Promise<void> {
  const bounds = winterBounds(range);
  const dates = [
    ...new Set(
      times
        .filter((time) => isWinterTime(time, bounds))
        .map((time) => time.slice(0, 10)),
    ),
  ];
  if (dates.length === 0) return;
  await client.batch(
    [
      ...dates.flatMap((date) => dailyStatements(date, bounds)),
      periodStatement(bounds),
    ],
    "write",
  );
}

// 겨울 장마 시작일부터 마지막 관측(마감했다면 마감 전)까지 모든 날짜를 다시 계산한다.
// 마이그레이션에서만 쓴다. 마감 뒤에 쌓인 누적도 이 계산으로 바로잡힌다.
export async function rebuildWinterRainfall(
  client: Client,
  range: WinterRange = WINTER_RANGE,
): Promise<number> {
  const bounds = winterBounds(range);
  const result = await client.execute({
    sql: `
      SELECT MAX(time) AS last FROM hourly_weather
      WHERE time >= ? AND time < ?
    `,
    args: [bounds.since, bounds.timeUntil],
  });
  const last = result.rows[0]?.last as string | null | undefined;
  if (!last) return 0;

  const times: string[] = [];
  for (
    let date = bounds.dateSince;
    date <= last.slice(0, 10);
    date = nextDate(date)
  ) {
    times.push(`${date} 00:00`);
  }
  await refreshWinterRainfall(client, times, range);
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
  range: WinterRange = WINTER_RANGE,
): Promise<RainfallDailyAvg[]> {
  const bounds = winterBounds(range);
  const res = await client.execute({
    sql: `
      SELECT date, avg_mm as avgMm, max1h_mm as max1hMm
      FROM rainfall_daily_summary
      WHERE date >= ? AND date < ?
      ORDER BY date ASC
    `,
    args: [bounds.dateSince, bounds.dateUntil],
  });
  return res.rows as unknown as RainfallDailyAvg[];
}
