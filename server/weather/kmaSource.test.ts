import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { assertKmaSourceReady, kmaRequestUrl } from "./kmaSource.ts";

const query = {
  baseDate: "20261227",
  baseTime: "1300",
  nx: 60,
  ny: 127,
  numOfRows: 10,
};

beforeEach(() => {
  process.env.KMA_SERVICE_KEY = "hub-key";
  process.env.DATA_GO_KR_SERVICE_KEY = "a+b/c==";
  delete process.env.KMA_SOURCE;
});

test("설정이 없으면 공공데이터포털을 쓴다", () => {
  assert.equal(assertKmaSourceReady(), "portal");
});

test("KMA_SOURCE=hub이면 API 허브를 쓴다", () => {
  process.env.KMA_SOURCE = "hub";
  const url = new URL(kmaRequestUrl("getUltraSrtNcst", query));
  assert.equal(url.hostname, "apihub.kma.go.kr");
  assert.equal(url.searchParams.get("authKey"), "hub-key");
  assert.equal(url.searchParams.get("base_time"), "1300");
});

test("포털은 인코딩된 키와 디코딩된 키를 똑같이 보낸다", () => {
  process.env.KMA_SOURCE = "portal";
  const decoded = kmaRequestUrl("getVilageFcst", query);
  process.env.DATA_GO_KR_SERVICE_KEY = "a%2Bb%2Fc%3D%3D";
  assert.equal(kmaRequestUrl("getVilageFcst", query), decoded);
  const url = new URL(decoded);
  assert.equal(url.hostname, "apis.data.go.kr");
  assert.equal(url.searchParams.get("serviceKey"), "a+b/c==");
  assert.equal(url.searchParams.has("authKey"), false);
});

test("고른 곳의 키가 없거나 설정이 잘못되면 시작하지 않는다", () => {
  process.env.KMA_SOURCE = "portal";
  process.env.DATA_GO_KR_SERVICE_KEY = "";
  assert.throws(() => assertKmaSourceReady(), /DATA_GO_KR_SERVICE_KEY/);
  process.env.KMA_SOURCE = "potal";
  assert.throws(() => assertKmaSourceReady(), /hub 또는 portal/);
});

test("출퇴근 예보가 쓰는 초단기예보와 쪽 번호도 같은 곳으로 보낸다", () => {
  process.env.KMA_SOURCE = "portal";
  process.env.DATA_GO_KR_SERVICE_KEY = "a+b/c==";
  const url = new URL(
    kmaRequestUrl("getUltraSrtFcst", {
      baseDate: "20261227",
      baseTime: "2130",
      nx: 60,
      ny: 127,
      numOfRows: 1000,
      pageNo: 2,
    }),
  );
  assert.equal(url.hostname, "apis.data.go.kr");
  assert.match(url.pathname, /\/getUltraSrtFcst$/);
  assert.equal(url.searchParams.get("pageNo"), "2");
});
