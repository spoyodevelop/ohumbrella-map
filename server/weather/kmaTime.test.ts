import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateLeadHours,
  getNcstBaseDateTime,
  isLastForecastRetryOfRound,
  getVilageBaseDateTime,
  isLastNcstCheckOfRound,
} from "./kmaTime.ts";

test("실황 발표 시각은 한국 시간 40분에 다음 회차로 바뀐다", () => {
  assert.deepEqual(getNcstBaseDateTime(new Date("2026-09-20T15:39:00Z")), {
    baseDate: "20260920",
    baseTime: "2300",
  });
  assert.deepEqual(getNcstBaseDateTime(new Date("2026-09-20T15:40:00Z")), {
    baseDate: "20260921",
    baseTime: "0000",
  });
  assert.deepEqual(getNcstBaseDateTime(new Date("2026-12-31T15:39:00Z")), {
    baseDate: "20261231",
    baseTime: "2300",
  });
});

test("단기예보 발표 시각은 한국 시간 15분에 다음 회차로 바뀐다", () => {
  assert.deepEqual(getVilageBaseDateTime(new Date("2026-09-20T17:14:00Z")), {
    baseDate: "20260920",
    baseTime: "2300",
  });
  assert.deepEqual(getVilageBaseDateTime(new Date("2026-09-20T17:15:00Z")), {
    baseDate: "20260921",
    baseTime: "0200",
  });
  assert.deepEqual(getVilageBaseDateTime(new Date("2026-09-20T20:14:00Z")), {
    baseDate: "20260921",
    baseTime: "0200",
  });
  assert.deepEqual(getVilageBaseDateTime(new Date("2026-09-20T20:15:00Z")), {
    baseDate: "20260921",
    baseTime: "0500",
  });
});

test("예보 선행 시간은 날짜가 바뀌어도 계산한다", () => {
  assert.equal(calculateLeadHours("2026-12-31 23:00", "2027-01-01 02:00"), 3);
  assert.equal(calculateLeadHours("2026-09-21 05:00", "2026-09-21 04:00"), 0);
});

test("실황 마지막 확인은 한국 시간 58분부터다", () => {
  assert.equal(isLastNcstCheckOfRound(new Date("2026-11-22T02:56:00Z")), false);
  assert.equal(isLastNcstCheckOfRound(new Date("2026-11-22T02:58:00Z")), true);
});

test("다음 발표 05분 재시도가 이 회차의 마지막 재시도다", () => {
  // KST = UTC+9
  const kst = (h: number, m: number) =>
    new Date(Date.UTC(2026, 10, 28, h - 9, m));
  assert.equal(isLastForecastRetryOfRound(kst(14, 5)), true);
  assert.equal(isLastForecastRetryOfRound(kst(13, 55)), false);
  assert.equal(isLastForecastRetryOfRound(kst(11, 25)), false);
  assert.equal(isLastForecastRetryOfRound(kst(2, 5)), true);
});
