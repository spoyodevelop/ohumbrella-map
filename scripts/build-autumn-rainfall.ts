// 끝난 올가을 기간(9/13~11/30)의 시군구별 강수 집계를 한 번 읽어 코드로 고정한다.
// API가 요청마다 hourly_weather 수십만 행을 다시 읽지 않도록 한다.
// 실행: npx tsx scripts/build-autumn-rainfall.ts
import { writeFile } from "node:fs/promises";
import { db } from "../server/db.ts";
import {
  AUTUMN_RANGE,
  type RainfallTotalRow,
} from "../server/weather/rainfallTotal.ts";

const OUTPUT = new URL("../server/weather/autumnRainfall.ts", import.meta.url);

const res = await db.execute({
  sql: `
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
      sigungu_code as sigunguCode,
      'autumn' as period,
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
    ORDER BY sigungu_code
  `,
  args: [AUTUMN_RANGE.since, AUTUMN_RANGE.until],
});

const rows: RainfallTotalRow[] = res.rows.map((row) => ({
  sigunguCode: String(row.sigunguCode),
  sidoCode: String(row.sidoCode),
  name: String(row.name),
  period: "autumn",
  totalMm: Number(row.totalMm),
  wetHours: Number(row.wetHours),
  snowHours: Number(row.snowHours),
  rainAvgTmp: row.rainAvgTmp == null ? null : Number(row.rainAvgTmp),
  rainMaxTmp: row.rainMaxTmp == null ? null : Number(row.rainMaxTmp),
  peakMm: Number(row.peakMm),
  peakTime: row.peakTime == null ? null : String(row.peakTime),
  firstTime: String(row.firstTime),
  lastTime: String(row.lastTime),
}));

if (rows.length === 0) {
  throw new Error("올가을 기간의 관측이 없습니다.");
}

await writeFile(
  OUTPUT,
  `// scripts/build-autumn-rainfall.ts가 만든 파일이다. 직접 고치지 않는다.
// ${AUTUMN_RANGE.since} 이상 ${AUTUMN_RANGE.until} 미만 hourly_weather 집계
import type { RainfallTotalRow } from "./rainfallTotal.ts";

export const AUTUMN_RAINFALL_ROWS: readonly RainfallTotalRow[] = ${JSON.stringify(rows, null, 2)};
`,
);
console.log(`올가을 시군구 ${rows.length}곳 집계를 저장했습니다.`);
