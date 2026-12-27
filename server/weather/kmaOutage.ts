import { KmaBudgetError } from "../kmaBudget.ts";

// 기상청이 응답하지 않을 때 수집을 멈추고, 격자 1개 요청으로만 복구를 확인한다.
// 확인이 실패할 때마다 간격을 10분부터 두 배씩, 최대 3시간까지 늘린다.
// 2026-12-27: 이 장치가 없어 응답이 끊긴 6시간 동안 약 18,000번을 재시도했다.
const MINUTE = 60_000;
const FIRST_PROBE_DELAY_MS = 10 * MINUTE;
const MAX_PROBE_DELAY_MS = 180 * MINUTE;

export class KmaOutageGate {
  private delayMs = 0;
  private nextProbeAt = 0;

  trip(now = new Date()): void {
    this.delayMs = this.delayMs
      ? Math.min(this.delayMs * 2, MAX_PROBE_DELAY_MS)
      : FIRST_PROBE_DELAY_MS;
    this.nextProbeAt = now.getTime() + this.delayMs;
    console.warn(
      `[기상청 장애] 수집 중단, ${this.delayMs / MINUTE}분 뒤 격자 1개로 확인`,
    );
  }

  async canCollect(
    probe: () => Promise<unknown>,
    now: () => Date = () => new Date(),
  ): Promise<boolean> {
    if (!this.delayMs) return true;
    if (now().getTime() < this.nextProbeAt) return false;
    try {
      await probe();
    } catch (error) {
      // 예산이 없어 확인을 못 했으면 간격을 늘리지 않는다. 자정에 바로 다시 확인한다.
      if (!(error instanceof KmaBudgetError)) this.trip(now());
      return false;
    }
    this.delayMs = 0;
    console.log("[기상청 복구] 수집 재개");
    return true;
  }
}

export const kmaOutage = new KmaOutageGate();
