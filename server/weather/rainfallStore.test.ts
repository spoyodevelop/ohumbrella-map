import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient, type Client } from "@libsql/client";
import {
  createRainfallTables,
  readWinterDailyAvg,
  readWinterRainfallRows,
  rebuildWinterRainfall,
  refreshWinterRainfall,
} from "./rainfallStore.ts";
import { WINTER_RAIN_SINCE } from "./rainfallTotal.ts";

async function setup(): Promise<Client> {
  const client = createClient({ url: "file::memory:" });
  await client.execute(`
    CREATE TABLE hourly_weather (
      time TEXT NOT NULL, sido_code TEXT NOT NULL, sigungu_code TEXT NOT NULL,
      name TEXT NOT NULL, pop INTEGER, pty INTEGER DEFAULT 0, rn1 REAL DEFAULT 0,
      tmp REAL, sky INTEGER DEFAULT 1, updated_at TEXT NOT NULL,
      PRIMARY KEY (time, sigungu_code)
    )
  `);
  await createRainfallTables(client);
  return client;
}

type Hour = [
  time: string,
  code: string,
  rn1: number,
  pty: number,
  tmp: number | null,
];

async function insertHours(client: Client, hours: readonly Hour[]) {
  await client.batch(
    hours.map(([time, code, rn1, pty, tmp]) => ({
      sql: `
        INSERT INTO hourly_weather (time, sido_code, sigungu_code, name, pty, rn1, tmp, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 't')
        ON CONFLICT(time, sigungu_code) DO UPDATE SET
          pty = excluded.pty, rn1 = excluded.rn1, tmp = excluded.tmp
      `,
      args: [time, code.slice(0, 2), code, `지역 ${code}`, pty, rn1, tmp],
    })),
    "write",
  );
}

// 바뀌기 전 API가 hourly_weather를 직접 훑던 쿼리. 누적 표는 이 결과와 같아야 한다.
async function directWinterRows(client: Client) {
  const res = await client.execute({
    sql: `
      WITH ranked AS (
        SELECT time, sigungu_code, sido_code, name, rn1, pty, tmp,
          ROW_NUMBER() OVER (PARTITION BY sigungu_code ORDER BY rn1 DESC, time ASC) AS peak_rank
        FROM hourly_weather WHERE time >= ?
      )
      SELECT
        sigungu_code as sigunguCode, 'winter' as period,
        MAX(sido_code) as sidoCode, MAX(name) as name,
        COALESCE(SUM(rn1), 0) as totalMm,
        SUM(CASE WHEN rn1 > 0 OR pty > 0 THEN 1 ELSE 0 END) as wetHours,
        SUM(CASE WHEN pty IN (2, 3, 6, 7) THEN 1 ELSE 0 END) as snowHours,
        AVG(CASE WHEN rn1 > 0 OR pty > 0 THEN tmp END) as rainAvgTmp,
        MAX(CASE WHEN rn1 > 0 OR pty > 0 THEN tmp END) as rainMaxTmp,
        COALESCE(MAX(rn1), 0) as peakMm,
        MAX(CASE WHEN peak_rank = 1 THEN time END) as peakTime,
        MIN(time) as firstTime, MAX(time) as lastTime
      FROM ranked GROUP BY sigungu_code ORDER BY sigungu_code
    `,
    args: [WINTER_RAIN_SINCE],
  });
  return res.rows.map((row) => ({ ...row }));
}

async function storedWinterRows(client: Client) {
  const rows = await readWinterRainfallRows(client);
  return rows
    .map((row) => ({ ...row }))
    .sort((a, b) => a.sigunguCode.localeCompare(b.sigunguCode));
}

const sample: Hour[] = [
  // 겨울 장마 이전 관측은 더하지 않는다.
  ["2026-12-04 23:00", "11010", 50, 1, 5],
  ["2026-12-05 00:00", "11010", 2.5, 1, 6.2],
  ["2026-12-05 01:00", "11010", 8, 1, 7],
  ["2026-12-05 02:00", "11010", 0, 0, 3],
  ["2026-12-06 09:00", "11010", 8, 3, -1],
  ["2026-12-06 10:00", "11010", 0, 2, null],
  ["2026-12-05 00:00", "26010", 0, 0, 10],
  ["2026-12-06 00:00", "26010", 0, 0, 11],
  ["2026-12-07 13:00", "26010", 12.4, 1, 9.5],
];

test("날짜별로 갱신한 겨울 누적은 시간별 관측을 바로 더한 값과 같다", async () => {
  const client = await setup();
  try {
    await insertHours(client, sample);
    for (const [time] of sample) {
      await refreshWinterRainfall(client, [time]);
    }

    assert.deepEqual(
      await storedWinterRows(client),
      await directWinterRows(client),
    );
    const rows = await storedWinterRows(client);
    // 1시간 최대가 같은 날이 둘이면 이른 시각을 고른다.
    assert.equal(rows[0].peakTime, "2026-12-05 01:00");
    assert.equal(rows[0].totalMm, 18.5);
    assert.equal(rows[0].snowHours, 2);
    assert.equal(rows[0].firstTime, "2026-12-05 00:00");
  } finally {
    client.close();
  }
});

test("같은 시각을 다시 수집하면 그 날짜만 다시 계산하고 두 번 더하지 않는다", async () => {
  const client = await setup();
  try {
    await insertHours(client, sample);
    await rebuildWinterRainfall(client);
    await insertHours(client, [["2026-12-07 13:00", "26010", 3, 1, 9.5]]);
    await refreshWinterRainfall(client, ["2026-12-07 13:00"]);
    await refreshWinterRainfall(client, ["2026-12-07 13:00"]);

    assert.deepEqual(
      await storedWinterRows(client),
      await directWinterRows(client),
    );
    const busan = (await storedWinterRows(client))[1];
    assert.equal(busan.totalMm, 3);
  } finally {
    client.close();
  }
});

test("날짜별 전국 요약은 그날 관측된 시군구 평균과 최대 1시간 강수량이다", async () => {
  const client = await setup();
  try {
    await insertHours(client, sample);
    const days = await rebuildWinterRainfall(client);

    assert.equal(days, 3);
    assert.deepEqual(
      (await readWinterDailyAvg(client)).map((day) => ({ ...day })),
      [
        { date: "2026-12-05", avgMm: 5.3, max1hMm: 8 },
        { date: "2026-12-06", avgMm: 4, max1hMm: 8 },
        { date: "2026-12-07", avgMm: 12.4, max1hMm: 12.4 },
      ],
    );
  } finally {
    client.close();
  }
});

test("겨울 장마 이전 시각만 수집하면 누적을 건드리지 않는다", async () => {
  const client = await setup();
  try {
    await insertHours(client, sample);
    await refreshWinterRainfall(client, ["2026-12-04 23:00"]);
    assert.deepEqual(await readWinterRainfallRows(client), []);
  } finally {
    client.close();
  }
});

const OPEN: { since: string; until: string | null } = {
  since: WINTER_RAIN_SINCE,
  until: null,
};
const CLOSED_AT_MIDNIGHT = {
  since: WINTER_RAIN_SINCE,
  until: "2026-12-10 00:00",
};

const aroundCutoff: Hour[] = [
  ["2026-12-09 22:00", "11010", 4, 1, 3],
  ["2026-12-09 23:00", "11010", 2, 1, 2],
  // 마감 뒤 눈
  ["2026-12-10 00:00", "11010", 5, 3, -1],
  ["2026-12-10 07:00", "11010", 3, 3, -2],
];

test("자정으로 마감하면 그날부터의 관측은 누적과 날짜별 요약에서 빠진다", async () => {
  const client = await setup();
  try {
    await insertHours(client, aroundCutoff);
    // 마감 전 코드가 이미 12월 10일 집계를 써 둔 상황
    await refreshWinterRainfall(
      client,
      aroundCutoff.map(([time]) => time),
      OPEN,
    );
    await rebuildWinterRainfall(client, CLOSED_AT_MIDNIGHT);

    const [row] = await readWinterRainfallRows(client);
    assert.equal(row.totalMm, 6);
    assert.equal(row.snowHours, 0);
    assert.equal(row.lastTime, "2026-12-09 23:00");
    assert.deepEqual(
      (await readWinterDailyAvg(client, CLOSED_AT_MIDNIGHT)).map(
        (day) => day.date,
      ),
      ["2026-12-09"],
    );
  } finally {
    client.close();
  }
});

test("마감 뒤 시각을 수집해도 누적을 다시 계산하지 않는다", async () => {
  const client = await setup();
  try {
    await insertHours(client, aroundCutoff);
    await rebuildWinterRainfall(client, CLOSED_AT_MIDNIGHT);
    await insertHours(client, [["2026-12-10 08:00", "11010", 9, 3, -3]]);
    await refreshWinterRainfall(
      client,
      ["2026-12-10 08:00"],
      CLOSED_AT_MIDNIGHT,
    );

    const [row] = await readWinterRainfallRows(client);
    assert.equal(row.totalMm, 6);
  } finally {
    client.close();
  }
});

test("하루 중간으로 마감하면 그날 상한 전까지만 더한다", async () => {
  const client = await setup();
  try {
    const range = { since: WINTER_RAIN_SINCE, until: "2026-12-10 06:00" };
    await insertHours(client, aroundCutoff);
    await rebuildWinterRainfall(client, range);

    const [row] = await readWinterRainfallRows(client);
    assert.equal(row.totalMm, 11);
    assert.equal(row.snowHours, 1);
    assert.deepEqual(
      (await readWinterDailyAvg(client, range)).map((day) => day.date),
      ["2026-12-09", "2026-12-10"],
    );
  } finally {
    client.close();
  }
});
