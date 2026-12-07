import assert from "node:assert/strict";
import { test } from "node:test";
import { isMonitoringEnabled } from "./monitoring.ts";

test("Sentry는 운영에서 DSN이 있을 때만 켜진다", () => {
  const dsn = "https://key@example.ingest.sentry.io/1";
  assert.equal(
    isMonitoringEnabled({ SENTRY_DSN: dsn, NODE_ENV: "production" }),
    true,
  );
  assert.equal(isMonitoringEnabled({ SENTRY_DSN: dsn }), false);
  assert.equal(
    isMonitoringEnabled({ SENTRY_DSN: dsn, NODE_ENV: "development" }),
    false,
  );
  assert.equal(isMonitoringEnabled({ NODE_ENV: "production" }), false);
});
