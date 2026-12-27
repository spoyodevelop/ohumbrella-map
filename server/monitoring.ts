import * as Sentry from "@sentry/node";

let initialized = false;
let enabled = false;

// 운영(PM2·Vercel은 NODE_ENV=production)에서만 Sentry로 보낸다.
// 로컬에서 tsx로 띄운 서버의 에러가 운영 알림으로 가지 않게 하기 위함.
export function isMonitoringEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(env.SENTRY_DSN?.trim()) && env.NODE_ENV === "production";
}

export function initMonitoring(): void {
  if (initialized) return;
  initialized = true;

  enabled = isMonitoringEnabled();
  if (!enabled) return;

  Sentry.init({
    dsn: process.env.SENTRY_DSN!.trim(),
    environment: process.env.VERCEL_ENV ?? "production",
    tracesSampleRate: 0,
    // 공공데이터포털은 Sentry가 붙이는 baggage 헤더가 있으면 400으로 거절한다.
    tracePropagationTargets: [],
  });
}

export function reportServerError(error: unknown, source: string): void {
  if (!enabled) return;
  Sentry.captureException(error, { tags: { source } });
}

export function reportServerWarning(
  message: string,
  source: string,
  details: Record<string, string | number>,
): void {
  if (!enabled) return;
  Sentry.captureMessage(message, {
    level: "warning",
    tags: { source },
    extra: details,
  });
}

export async function flushMonitoring(): Promise<void> {
  if (!enabled) return;
  await Sentry.flush(2000);
}
