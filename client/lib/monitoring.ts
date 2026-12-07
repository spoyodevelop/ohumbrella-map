import * as Sentry from "@sentry/react";
import { useEffect } from "react";
import {
  Routes,
  createRoutesFromChildren,
  matchRoutes,
  useLocation,
  useNavigationType,
} from "react-router";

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

  // Vercel이 Vite 빌드에 넣어 주는 시스템 변수. production 또는 preview.
  const environment = env.VITE_VERCEL_ENV ?? "production";

  Sentry.init({
    dsn: env.VITE_SENTRY_DSN!.trim(),
    environment,
    integrations: [
      // 페이지 로드·이동을 /commute 같은 라우트 이름으로 기록한다.
      Sentry.reactRouterBrowserTracingIntegration({
        useEffect,
        useLocation,
        useNavigationType,
        createRoutesFromChildren,
        matchRoutes,
      }),
    ],
    // 운영은 10%만, preview 배포는 확인하기 쉽게 전부 기록한다.
    tracesSampleRate: environment === "production" ? 0.1 : 1.0,
  });
}

// Sentry가 꺼져 있으면 일반 <Routes>처럼 동작한다.
export const SentryRoutes = Sentry.wrapReactRouterRouting(Routes);
