import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "@libsql/client";
import {
  createKmaBudget,
  createKmaBudgetTable,
  KMA_DAILY_LIMITS,
  KmaBudgetError,
} from "./kmaBudget.ts";

const limits = { regular: 30, retry: 14, commute: 5 };

async function setup() {
  const client = createClient({ url: "file::memory:" });
  await createKmaBudgetTable(client);
  let now = new Date("2026-12-27T14:59:00Z"); // KST 23:59
  const create = () =>
    createKmaBudget(
      async () => client,
      limits,
      () => now,
    );
  return { create, setNow: (value: string) => (now = new Date(value)) };
}

const granted = (results: PromiseSettledResult<void>[]) =>
  results.filter((r) => r.status === "fulfilled").length;

test("하루 상한의 합은 13,000번이다", () => {
  const total = Object.values(KMA_DAILY_LIMITS).reduce((a, b) => a + b, 0);
  assert.equal(total, 13_000);
});

test("동시에 불러도 상한까지만 허락하고 다른 용도의 몫은 남긴다", async () => {
  const { create } = await setup();
  const budget = create();
  const retries = await Promise.allSettled(
    Array.from({ length: 50 }, () => budget.take("retry")),
  );
  assert.equal(granted(retries), limits.retry);
  await budget.take("regular");
});

test("재시작하거나 여러 프로세스가 써도 합계가 상한을 넘지 않는다", async () => {
  const { create } = await setup();
  let total = 0;
  for (let restart = 0; restart < 5; restart++) {
    const [a, b] = [create(), create()];
    total += granted(
      await Promise.allSettled([
        ...Array.from({ length: 5 }, () => a.take("regular")),
        ...Array.from({ length: 5 }, () => b.take("regular")),
      ]),
    );
  }
  assert.ok(total > 0 && total <= limits.regular, `${total}`);
});

test("KST 자정에 새 예산으로 시작한다", async () => {
  const { create, setNow } = await setup();
  const budget = create();
  const take = () =>
    Promise.allSettled(
      Array.from({ length: 20 }, () => budget.take("commute")),
    );
  assert.equal(granted(await take()), limits.commute);
  setNow("2026-12-27T15:00:00Z");
  assert.equal(granted(await take()), limits.commute);
});

test("DB를 확인하지 못하면 허락하지 않는다", async () => {
  const budget = createKmaBudget(async () => {
    throw new Error("DB down");
  });
  await assert.rejects(budget.take("regular"), KmaBudgetError);
});
