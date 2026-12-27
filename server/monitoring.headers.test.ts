import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { initMonitoring } from "./monitoring.ts";

test("Sentry를 켜도 외부 요청에 추적 헤더를 붙이지 않는다", async () => {
  process.env.NODE_ENV = "production";
  process.env.SENTRY_DSN = "https://key@localhost/1";
  initMonitoring();

  let headers: IncomingHttpHeaders = {};
  const server = createServer((req, res) => {
    headers = req.headers;
    res.end("ok");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const { port } = server.address() as AddressInfo;
    await (await fetch(`http://127.0.0.1:${port}/`)).text();
  } finally {
    server.close();
  }

  // 공공데이터포털은 baggage 헤더가 있으면 400으로 거절한다.
  assert.equal(headers.baggage, undefined);
  assert.equal(headers["sentry-trace"], undefined);
});
