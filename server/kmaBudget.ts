import type { Client } from "@libsql/client";
import { reportServerError } from "./monitoring.ts";

// 기상청 API 하루 호출 상한. KST 자정에 새로 시작하고 합계는 13,000번이다.
// 공공데이터포털 한도는 기능별 10,000번이다. 실황에 재시도가 전부 몰려도 9,952번이다.
// 정규 수집은 최대 7,856번(실황 238×24, 예보 238×8, 새 실황 확인 10×24)을 쓴다.
export const KMA_DAILY_LIMITS = {
  regular: 8_000, // 회차마다 격자별 첫 요청
  retry: 4_000, // 모든 재시도와 장애 복구 확인
  commute: 1_000, // Vercel에서 부르는 출퇴근 예보
} as const;

export type KmaBucket = keyof typeof KMA_DAILY_LIMITS;

// 묶음 단위로 차감해 DB 쓰기를 줄인다. 받아 두고 못 쓴 몫은 버려지므로
// 실제보다 많이 셀 수는 있어도 적게 세지는 않는다.
const LEASE_SIZE: Record<KmaBucket, number> = {
  regular: 12,
  retry: 12,
  commute: 4,
};

// 예산이 없거나 확인하지 못해 요청을 보내지 않았다는 뜻이다.
export class KmaBudgetError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "KmaBudgetError";
  }
}

export interface KmaBudget {
  // 요청을 보내기 직전에 부른다. 예산이 없으면 KmaBudgetError를 던진다.
  take(bucket: KmaBucket): Promise<void>;
}

export async function createKmaBudgetTable(client: Client): Promise<void> {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS kma_call_budget (
      day    TEXT NOT NULL,
      bucket TEXT NOT NULL,
      used   INTEGER NOT NULL,
      PRIMARY KEY (day, bucket)
    )
  `);
}

// 상한을 넘지 않을 때만 한 문장으로 차감한다. 여러 프로세스가 동시에 불러도 안전하다.
async function reserve(
  client: Client,
  day: string,
  bucket: KmaBucket,
  count: number,
  limit: number,
): Promise<boolean> {
  if (count > limit) return false;
  const result = await client.execute({
    sql: `
      INSERT INTO kma_call_budget (day, bucket, used) VALUES (?, ?, ?)
      ON CONFLICT(day, bucket) DO UPDATE SET used = used + excluded.used
        WHERE used + excluded.used <= ?
      RETURNING used
    `,
    args: [day, bucket, count, limit],
  });
  return result.rows.length > 0;
}

function kstDay(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

export function createKmaBudget(
  getClient: () => Promise<Client>,
  limits: Record<KmaBucket, number> = KMA_DAILY_LIMITS,
  now: () => Date = () => new Date(),
): KmaBudget {
  const leases = new Map<KmaBucket, { day: string; left: number }>();
  const reportedDay = new Map<KmaBucket, string>();
  let queue: Promise<unknown> = Promise.resolve();

  async function takeOne(bucket: KmaBucket): Promise<void> {
    const day = kstDay(now());
    const lease = leases.get(bucket);
    if (lease?.day === day && lease.left > 0) {
      lease.left--;
      return;
    }

    let granted = 0;
    try {
      const client = await getClient();
      for (const count of [LEASE_SIZE[bucket], 1]) {
        if (await reserve(client, day, bucket, count, limits[bucket])) {
          granted = count;
          break;
        }
      }
    } catch (error) {
      throw new KmaBudgetError("기상청 호출 예산을 확인하지 못해 요청 안 함", {
        cause: error,
      });
    }
    if (!granted) {
      const error = new KmaBudgetError(
        `기상청 하루 호출 상한 도달: ${bucket} ${limits[bucket]}회`,
      );
      if (reportedDay.get(bucket) !== day) {
        reportedDay.set(bucket, day);
        console.error(`[기상청 예산] ${error.message}`);
        reportServerError(error, "kma.budget");
      }
      throw error;
    }
    leases.set(bucket, { day, left: granted - 1 });
  }

  return {
    take(bucket) {
      const taken = queue.then(() => takeOne(bucket));
      queue = taken.catch(() => {});
      return taken;
    },
  };
}

// DB 모듈은 불러오는 순간 연결 설정을 요구하므로 실제로 호출할 때 불러온다.
export const kmaBudget = createKmaBudget(
  async () => (await import("./db.ts")).db,
);
