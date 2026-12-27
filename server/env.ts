import dotenv from "dotenv";
import { resolve } from "node:path";

let loaded = false;

export function loadServerEnv(root = process.cwd()): void {
  if (loaded) return;

  // 기존 프로세스 환경 변수 > .env.local > .env 순서로 우선한다.
  dotenv.config({ path: resolve(root, ".env.local"), quiet: true });
  dotenv.config({ path: resolve(root, ".env"), quiet: true });
  loaded = true;
}

export function requireKmaServiceKey(): string {
  const key = process.env.KMA_SERVICE_KEY?.trim();
  if (!key) throw new Error("KMA_SERVICE_KEY 환경 변수가 필요합니다.");
  return key;
}

// 공공데이터포털은 키를 인코딩된 형태로도 준다. 요청할 때 다시 인코딩하므로 풀어서 돌려준다.
export function requireDataGoKrServiceKey(): string {
  const key = process.env.DATA_GO_KR_SERVICE_KEY?.trim();
  if (!key) throw new Error("DATA_GO_KR_SERVICE_KEY 환경 변수가 필요합니다.");
  return key.includes("%") ? decodeURIComponent(key) : key;
}

export function requireTursoDatabaseUrl(): string {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  if (!url) throw new Error("TURSO_DATABASE_URL 환경 변수가 필요합니다.");
  return url;
}

export function requireTursoAuthToken(url: string): string | undefined {
  if (url.startsWith("file:")) return undefined;
  const token = process.env.TURSO_AUTH_TOKEN?.trim();
  if (!token)
    throw new Error("원격 DB에는 TURSO_AUTH_TOKEN 환경 변수가 필요합니다.");
  return token;
}
