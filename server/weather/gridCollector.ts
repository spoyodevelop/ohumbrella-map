// 기상청은 가끔 1~3분 동안 모든 요청에 응답하지 않는다.
// 묶음 하나가 통째로 실패하면 그 구간으로 보고, 다음 묶음으로 넘어가지 않고
// 잠시 쉰 뒤 같은 묶음을 다시 보낸다. 쉴 횟수를 다 써도 실패하면 장애로 보고
// 남은 격자는 요청하지 않고 끝낸다. 호출 예산이 떨어졌을 때는 쉬지 않고 바로 끝낸다. 일부만 실패한 격자는 회차 끝에 한 번 더 받는다.

import { KmaBudgetError } from "../kmaBudget.ts";

export interface GridCollectOptions<G> {
  chunkSize?: number;
  chunkGapMs?: number;
  outagePauseMs?: number;
  maxOutagePauses?: number;
  finalRetryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onChunkDone?: (done: number, total: number, chunk: G[]) => void;
  onOutage?: (pause: number, maxPauses: number, chunk: G[]) => void;
}

export interface GridCollectResult<G, R> {
  results: { grid: G; value: R }[];
  failed: { grid: G; error: unknown }[];
  outagePauses: number;
  // 묶음이 전부 실패해 중간에 멈췄는지. 이때 failed에는 요청하지 않은 격자도 들어 있다.
  aborted: boolean;
}

// 짧은 시간에 요청이 몰리면 기상청 방화벽이 IP를 막을 수 있어 천천히 보낸다.
// 238개 격자를 3개씩 1초 간격으로 보내면 80초 남짓과 응답 시간이 걸린다.
const CHUNK_SIZE = 3;
const CHUNK_GAP_MS = 1_000;

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function fetchAll<G, R>(grids: G[], fetchOne: (grid: G) => Promise<R>) {
  const settled = await Promise.allSettled(grids.map((grid) => fetchOne(grid)));
  const ok: { grid: G; value: R }[] = [];
  const failed: { grid: G; error: unknown }[] = [];
  settled.forEach((s, i) => {
    if (s.status === "fulfilled") ok.push({ grid: grids[i], value: s.value });
    else failed.push({ grid: grids[i], error: s.reason });
  });
  return { ok, failed };
}

export async function collectGrids<G, R>(
  grids: G[],
  fetchOne: (grid: G) => Promise<R>,
  {
    chunkSize = CHUNK_SIZE,
    chunkGapMs = CHUNK_GAP_MS,
    outagePauseMs = 40_000,
    maxOutagePauses = 4,
    finalRetryDelayMs = 30_000,
    sleep = defaultSleep,
    onChunkDone,
    onOutage,
  }: GridCollectOptions<G> = {},
): Promise<GridCollectResult<G, R>> {
  const results: { grid: G; value: R }[] = [];
  let failed: { grid: G; error: unknown }[] = [];
  let outagePauses = 0;

  for (let i = 0; i < grids.length; i += chunkSize) {
    const chunk = grids.slice(i, i + chunkSize);
    let pending = chunk;
    while (true) {
      const { ok, failed: chunkFailed } = await fetchAll(pending, fetchOne);
      results.push(...ok);
      const wholeChunkFailed =
        pending.length > 0 && chunkFailed.length === pending.length;
      const noBudget = chunkFailed.every(
        (f) => f.error instanceof KmaBudgetError,
      );
      if (wholeChunkFailed && !noBudget && outagePauses < maxOutagePauses) {
        outagePauses++;
        onOutage?.(outagePauses, maxOutagePauses, pending);
        await sleep(outagePauseMs);
        pending = chunkFailed.map((f) => f.grid);
        continue;
      }
      failed.push(...chunkFailed);
      if (wholeChunkFailed) {
        const error = new Error("앞 묶음이 전부 실패해 요청하지 않음");
        failed.push(
          ...grids.slice(i + chunkSize).map((grid) => ({ grid, error })),
        );
        return { results, failed, outagePauses, aborted: true };
      }
      break;
    }
    onChunkDone?.(Math.min(i + chunkSize, grids.length), grids.length, chunk);
    await sleep(chunkGapMs);
  }

  if (failed.length > 0) {
    await sleep(finalRetryDelayMs);
    const retryGrids = failed.map((f) => f.grid);
    failed = [];
    for (let i = 0; i < retryGrids.length; i += chunkSize) {
      const { ok, failed: chunkFailed } = await fetchAll(
        retryGrids.slice(i, i + chunkSize),
        fetchOne,
      );
      results.push(...ok);
      failed.push(...chunkFailed);
      await sleep(chunkGapMs);
    }
  }

  return { results, failed, outagePauses, aborted: false };
}
