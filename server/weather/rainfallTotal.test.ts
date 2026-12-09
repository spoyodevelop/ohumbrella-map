import assert from "node:assert/strict";
import { test } from "node:test";
import type { RainfallPeriodKey } from "../../shared/weather.ts";
import {
  assembleRainfallTotalResponse,
  type RainfallTotalRow,
} from "./rainfallTotal.ts";

const ranges = {
  autumn: { since: "2026-09-13 05:00", until: "2026-11-30 23:00" },
  winter: { since: "2026-12-05 00:00", until: "2026-12-07 18:00" },
};

const row = (
  sigunguCode: string,
  period: RainfallPeriodKey,
  totalMm: number,
  extra: Partial<RainfallTotalRow> = {},
): RainfallTotalRow => ({
  sigunguCode,
  sidoCode: sigunguCode.slice(0, 2),
  name: sigunguCode,
  period,
  totalMm,
  wetHours: totalMm > 0 ? 3 : 0,
  snowHours: 0,
  rainAvgTmp: totalMm > 0 ? 10.44 : null,
  rainMaxTmp: totalMm > 0 ? 14.24 : null,
  peakMm: 0,
  peakTime: "2026-12-05 00:00",
  firstTime: period === "autumn" ? "2026-09-13 05:00" : "2026-12-05 00:00",
  lastTime: period === "autumn" ? "2026-11-30 23:00" : "2026-12-07 18:00",
  ...extra,
});

test("누적 강수량 응답은 시군구마다 올가을 전체와 겨울 장마 합계를 따로 담는다", () => {
  const response = assembleRainfallTotalResponse(
    ranges,
    [
      row("11110", "autumn", 120.04, {
        wetHours: 80,
        peakMm: 16,
        peakTime: "2026-10-18 03:00",
      }),
      row("11110", "winter", 85, {
        wetHours: 24,
        snowHours: 0,
        rainAvgTmp: 11.06,
        rainMaxTmp: 22.54,
      }),
    ],
    [{ date: "2026-12-05", avgMm: 41.74, max1hMm: 25 }],
  );

  assert.deepEqual(response.regions["11110"].totals, {
    autumn: {
      totalMm: 120,
      wetHours: 80,
      snowHours: 0,
      rainAvgTmp: 10.4,
      rainMaxTmp: 14.2,
      peakMm: 16,
      peakTime: "2026-10-18 03:00",
    },
    winter: {
      totalMm: 85,
      wetHours: 24,
      snowHours: 0,
      rainAvgTmp: 11.1,
      rainMaxTmp: 22.5,
      peakMm: 0,
      peakTime: null,
    },
  });
  assert.deepEqual(response.periods.autumn, {
    label: "올가을 전체",
    ...ranges.autumn,
    closed: true,
  });
  assert.equal(response.periods.winter.label, "겨울 장마");
  assert.deepEqual(response.daily, [
    { date: "2026-12-05", avgMm: 41.7, max1hMm: 25 },
  ]);
});

test("시도는 기간마다 시군구 평균과 가장 많이 온 곳을 기억한다", () => {
  const response = assembleRainfallTotalResponse(ranges, [
    row("11110", "autumn", 100),
    row("11140", "autumn", 200),
    row("11110", "winter", 80),
    row("11140", "winter", 40),
  ]);

  assert.deepEqual(response.sidos["11"], {
    regionCount: 2,
    avgMm: { autumn: 150, winter: 60 },
    maxMm: { autumn: 200, winter: 80 },
    maxCode: { autumn: "11140", winter: "11110" },
  });
});

test("관측이 없는 기간은 0mm로 남는다", () => {
  const response = assembleRainfallTotalResponse(ranges, [
    row("11110", "autumn", 40),
  ]);

  assert.equal(response.regions["11110"].totals.winter.totalMm, 0);
  assert.equal(response.regions["11110"].totals.winter.rainAvgTmp, null);
});
