import { requireDataGoKrServiceKey, requireKmaServiceKey } from "../env.ts";

// 워커와 출퇴근 예보가 기상청 단기예보를 받는 곳. 두 곳은 같은 서비스라 응답과 격자가 같다.
// 기본은 공공데이터포털이고, KMA_SOURCE=hub로 API 허브를 고를 수 있다.
// 장애 때 호출이 양쪽으로 번지지 않도록 자동으로 바꾸지는 않는다.
const SOURCES = {
  hub: {
    baseUrl:
      "https://apihub.kma.go.kr/api/typ02/openApi/VilageFcstInfoService_2.0",
    keyParam: "authKey",
    requireKey: requireKmaServiceKey,
  },
  portal: {
    baseUrl: "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0",
    keyParam: "serviceKey",
    requireKey: requireDataGoKrServiceKey,
  },
} as const;

type KmaSource = keyof typeof SOURCES;

export function currentKmaSource(): KmaSource {
  const source = process.env.KMA_SOURCE?.trim() || "portal";
  if (source !== "hub" && source !== "portal") {
    throw new Error(`KMA_SOURCE는 hub 또는 portal이어야 합니다: ${source}`);
  }
  return source;
}

// 서버를 시작할 때 고른 곳의 키가 있는지 확인한다.
export function assertKmaSourceReady(): KmaSource {
  const source = currentKmaSource();
  SOURCES[source].requireKey();
  return source;
}

export function kmaRequestUrl(
  operation: "getUltraSrtNcst" | "getUltraSrtFcst" | "getVilageFcst",
  query: {
    baseDate: string;
    baseTime: string;
    nx: number;
    ny: number;
    numOfRows: number;
    pageNo?: number;
  },
): string {
  const source = SOURCES[currentKmaSource()];
  const params = new URLSearchParams({
    pageNo: String(query.pageNo ?? 1),
    numOfRows: String(query.numOfRows),
    dataType: "JSON",
    base_date: query.baseDate,
    base_time: query.baseTime,
    nx: String(query.nx),
    ny: String(query.ny),
    [source.keyParam]: source.requireKey(),
  });
  return `${source.baseUrl}/${operation}?${params}`;
}
