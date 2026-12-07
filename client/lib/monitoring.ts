import * as Sentry from "@sentry/react";

// 운영 빌드에서, 로컬이 아닌 곳에서만 Sentry로 보낸다.
// `vite` 개발 서버나 로컬 `vite preview`에서 난 에러가 운영 알림으로 가지 않게 하기 위함.
export function isClientMonitoringEnabled(
  env: { PROD: boolean; VITE_SENTRY_DSN?: string },
  hostname: string,
): boolean {
  if (!env.PROD || !env.VITE_SENTRY_DSN?.trim()) return false;
  return !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostname);
}

export function initClientMonitoring(): void {
  const env = import.meta.env;
  if (!isClientMonitoringEnabled(env, window.location.hostname)) return;

  Sentry.init({
    dsn: env.VITE_SENTRY_DSN!.trim(),
    // Vercel이 Vite 빌드에 넣어 주는 시스템 변수. production 또는 preview.
    environment: env.VITE_VERCEL_ENV ?? "production",
    tracesSampleRate: 0,
  });
}
