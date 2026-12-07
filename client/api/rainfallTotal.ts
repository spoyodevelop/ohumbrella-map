import type { RainfallTotalResponse } from "../../shared/weather.ts";
import { fetchJson } from "../lib/http";

export type {
  RainfallPeriodKey,
  RainfallTotalRegion,
  RainfallTotalResponse,
} from "../../shared/weather.ts";

export function loadRainfallTotal(): Promise<RainfallTotalResponse> {
  return fetchJson<RainfallTotalResponse>("/api/weather/rainfall-total");
}
