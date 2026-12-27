import assert from "node:assert/strict";
import { test } from "node:test";

// 2026-12-27 장애 재현: 모든 요청이 8초 뒤 타임아웃되는 상태로 워커를 24시간 돌린다.
test("하루 종일 응답이 없어도 호출이 불어나지 않는다", async (t) => {
  Object.assign(process.env, {
    TURSO_DATABASE_URL: "file::memory:",
    KMA_SERVICE_KEY: "test-key",
    KMA_SOURCE: "hub",
    HEALTHCHECK_NCST_URL: "",
    HEALTHCHECK_FCST_URL: "",
    SENTRY_DSN: "",
  });
  const { db } = await import("./db.ts");
  const { createKmaBudgetTable } = await import("./kmaBudget.ts");
  const { startWorker } = await import("./worker.ts");
  await createKmaBudgetTable(db);
  for (const method of ["log", "warn", "error"] as const)
    t.mock.method(console, method, () => {});

  const tasks: (() => Promise<void>)[] = [];
  startWorker((_expression, task) => tasks.push(task));
  const [observation, forecast, forecastRetry] = tasks;

  t.mock.timers.enable({
    apis: ["setTimeout", "Date"],
    now: new Date("2026-12-27T05:19:00Z"), // KST 14:19, 예보 수집 직전
  });
  let calls = 0;
  t.mock.method(globalThis, "fetch", () => {
    calls++;
    return new Promise((_resolve, reject) =>
      setTimeout(() => reject(new Error("timeout")), 8000),
    );
  });

  const settle = async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
  };
  for (let minute = 14 * 60 + 19; minute < 38 * 60 + 19; minute++) {
    const m = minute % 60;
    const h = Math.floor(minute / 60) % 24;
    if (m === 40 || m === 50 || m === 58) void observation();
    if (m === 20 && h % 3 === 2) void forecast();
    if (m % 10 === 5) void forecastRetry();
    for (let step = 0; step < 15; step++) {
      await settle();
      t.mock.timers.tick(4000);
    }
  }
  await settle();

  const used = await db.execute("SELECT sum(used) AS n FROM kma_call_budget");
  t.diagnostic(`24시간 호출 ${calls}번, 예산 차감 ${used.rows[0].n}번`);
  assert.ok(calls >= 30 && calls <= 100, `호출 ${calls}번`);
  assert.ok(Number(used.rows[0].n) >= calls);
});
