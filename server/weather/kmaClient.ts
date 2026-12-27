import {
  KmaBudgetError,
  kmaBudget,
  type KmaBucket,
  type KmaBudget,
} from "../kmaBudget.ts";

interface KmaApiResponse<T> {
  // 공공데이터포털이 키·한도 문제로 거절할 때의 형식
  OpenAPI_ServiceResponse?: {
    cmmMsgHeader?: { errMsg?: string; returnReasonCode?: string };
  };
  response?: {
    header?: {
      resultCode: string;
      resultMsg: string;
    };
    body?: {
      items?: {
        item?: T[];
      };
    };
  };
}

export type KmaFetchResult<T> =
  { kind: "items"; items: T[] } | { kind: "no-data" };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// 첫 요청은 bucket에서, 두 번째부터는 항상 재시도 예산에서 차감한다.
export async function fetchKmaWithRetry<T>(
  url: string,
  maxTries = 3,
  initialDelay = 400,
  bucket: KmaBucket = "retry",
  fetchImpl: typeof fetch = fetch,
  budget: KmaBudget = kmaBudget,
): Promise<KmaFetchResult<T>> {
  let delay = initialDelay;
  let lastError: unknown;

  for (let tries = 1; tries <= maxTries; tries++) {
    try {
      await budget.take(tries === 1 ? bucket : "retry");
      const response = await fetchImpl(url, {
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        const reason = /errMsg"?\s*[:>]\s*"?([^"<]+)/.exec(body)?.[1];
        throw new Error(
          `HTTP Error ${response.status}${reason ? ` ${reason}` : ""}`,
        );
      }
      const data = (await response.json()) as KmaApiResponse<T>;
      const rejected = data?.OpenAPI_ServiceResponse?.cmmMsgHeader;
      if (rejected) {
        throw new Error(`[${rejected.returnReasonCode}] ${rejected.errMsg}`);
      }
      const header = data?.response?.header;
      if (!header) {
        throw new Error("응답 헤더 없음");
      }

      if (header.resultCode === "03") {
        return { kind: "no-data" };
      }
      if (header.resultCode !== "00") {
        throw new Error(`[${header.resultCode}] ${header.resultMsg}`);
      }

      const items = data.response?.body?.items?.item;
      if (!Array.isArray(items) || items.length === 0) {
        throw new Error("정상 응답에 항목 없음");
      }
      return { kind: "items", items };
    } catch (error) {
      if (error instanceof KmaBudgetError) {
        if (tries === 1) throw error;
        break;
      }
      lastError = error;
      if (tries < maxTries) {
        await sleep(delay);
        delay *= 2;
      }
    }
  }

  throw new Error(`KMA 요청 ${maxTries}회 실패`, { cause: lastError });
}
