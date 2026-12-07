import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { sentryVitePlugin } from "@sentry/bundler-plugins/vite";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    plugins: [
      react(),
      babel({
        presets: [reactCompilerPreset()],
      }),
      // 프론트 소스맵을 Sentry에 올려 운영 스택트레이스를 원래 코드로 보이게 한다.
      // SENTRY_AUTH_TOKEN이 있을 때(Vercel 빌드)만 올리고, 올린 소스맵은 배포물에서 지운다.
      // 플러그인 순서상 마지막에 둔다.
      sentryVitePlugin({
        org: "spoyodevelop",
        project: "ohumrella-v2-frontend",
        authToken: env.SENTRY_AUTH_TOKEN,
        telemetry: false,
      }),
    ],
    build: {
      target: "baseline-widely-available",
    },
    server: {
      proxy: {
        "/api/gc": {
          target: "https://naveropenapi.apigw.ntruss.com",
          changeOrigin: true,
          rewrite: (path) =>
            path.replace(/^\/api\/gc/, "/map-reversegeocode/v2/gc"),
          configure: (proxy) => {
            proxy.on("proxyReq", (proxyReq) => {
              proxyReq.setHeader(
                "X-NCP-APIGW-API-KEY-ID",
                env.VITE_NAVER_CLIENT_ID ?? "",
              );
              proxyReq.setHeader(
                "X-NCP-APIGW-API-KEY",
                env.NAVER_CLIENT_SECRET ?? "",
              );
            });
          },
        },
        "/api/weather": {
          target: "http://localhost:3001",
          changeOrigin: true,
        },
      },
    },
  };
});
