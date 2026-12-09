export interface ProbabilityBucket {
  rate: number;
  samples: number;
}

export interface RegionWeatherInfo {
  time: string;
  isStale: boolean;
  sidoCode: string;
  sigunguCode: string;
  name: string;
  kmaPop: number | null;
  kmaPopSourceTime: string | null;
  pty: number;
  rn1: number;
  tmp: number | null;
  sky: number | null;
  skySourceTime: string | null;
  updatedAt: string;
  isRaining: boolean;
  empiricalRate: number | null;
  sampleCount: number;
  sidoEmpiricalRate: number | null;
  sidoSampleCount: number;
  stats: Record<number, ProbabilityBucket>;
  sidoStats: Record<number, ProbabilityBucket>;
}

export interface CurrentWeatherResponse {
  time: string | null;
  isStale: boolean;
  count: number;
  data: Record<string, RegionWeatherInfo>;
}

export interface SidoStat {
  sidoCode: string;
  avgPop: number | null;
  maxPop: number | null;
  totalRain: number;
  rainingCount: number;
  totalCount: number;
  stats: Record<number, ProbabilityBucket>;
}

export interface SidoStatsResponse {
  time: string | null;
  stats: SidoStat[];
}

export interface SurpriseRainEvent {
  time: string;
  pop: number;
  rn1: number;
}

export interface SurpriseRainRegion {
  sidoCode: string;
  name: string;
  count: number;
  heavyCount: number;
  events: SurpriseRainEvent[];
}

export interface SurpriseRainSido {
  count: number;
  heavyCount: number;
  regionCount: number;
}

export interface SurpriseRainResponse {
  maxPop: number;
  heavyMm: number;
  since: string | null;
  until: string | null;
  count: number;
  heavyCount: number;
  regions: Record<string, SurpriseRainRegion>;
  sidos: Record<string, SurpriseRainSido>;
}

export type RainfallPeriodKey = "autumn" | "winter";

export interface RainfallPeriodTotal {
  totalMm: number;
  wetHours: number;
  snowHours: number;
  rainAvgTmp: number | null;
  rainMaxTmp: number | null;
  peakMm: number;
  peakTime: string | null;
}

export interface RainfallDailyAvg {
  date: string;
  avgMm: number;
  max1hMm: number;
}

export interface RainfallTotalRegion {
  sidoCode: string;
  name: string;
  totals: Record<RainfallPeriodKey, RainfallPeriodTotal>;
}

// 시도 값은 소속 시군구 평균. 가장 많이 온 시군구도 기간마다 기억한다.
export interface RainfallTotalSido {
  regionCount: number;
  avgMm: Record<RainfallPeriodKey, number>;
  maxMm: Record<RainfallPeriodKey, number>;
  maxCode: Record<RainfallPeriodKey, string>;
}

export interface RainfallPeriod {
  label: string;
  since: string;
  // 이 기간에 마지막으로 더한 관측 시각
  until: string | null;
  // 기록을 마감해 더는 늘지 않는 기간인지
  closed: boolean;
}

export interface RainfallTotalResponse {
  periods: Record<RainfallPeriodKey, RainfallPeriod>;
  daily: RainfallDailyAvg[];
  regions: Record<string, RainfallTotalRegion>;
  sidos: Record<string, RainfallTotalSido>;
}
