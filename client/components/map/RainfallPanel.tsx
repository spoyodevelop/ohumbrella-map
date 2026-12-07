import { useState } from "react";
import { Link } from "react-router";
import type {
  RainfallPeriodKey,
  RainfallTotalResponse,
} from "../../api/rainfallTotal";
import { daysBetween, formatHour, formatPeriod } from "../../lib/formatTime";
import {
  countRegionsAtRatio,
  formatMm,
  formatPercent,
  formatTmp,
  periodMm,
  rainfallRanking,
  rainfallRatio,
  rainfallValue,
  sidoPeriodStats,
  type RainfallView,
} from "../../lib/rainfallTotal";
import type { MapRegion } from "../../types";

const VIEWS: { value: RainfallView; label: string }[] = [
  { value: "ratio", label: "올가을 대비 비율" },
  { value: "winter", label: "겨울 장마" },
  { value: "autumn", label: "올가을 전체" },
];

const THRESHOLD_PRESETS = [0, 50, 70, 100];

export function RainfallThresholdControl({
  value,
  onChange,
  matched,
  total,
  scopeName,
  winterDays,
  autumnDays,
}: {
  value: number;
  onChange: (next: number) => void;
  matched: number;
  total: number;
  scopeName?: string;
  winterDays: number | null;
  autumnDays: number | null;
}) {
  const scopeLabel = scopeName ?? "전국";
  const winterTerm = winterDays
    ? `겨울 단 ${winterDays}일 만에`
    : "겨울 단 며칠 만에";
  const autumnLabel = autumnDays ? `올가을(${autumnDays}일)` : "올가을";
  return (
    <div className="rainfall-threshold">
      <div className="rainfall-threshold-head">
        <label htmlFor="rainfall-ratio-slider">
          {value > 0 ? (
            <>
              가을 내내 온 강수량의 <strong>{value}%</strong>를 {winterTerm}{" "}
              넘긴 동네
            </>
          ) : (
            <>
              전체 동네 보기 · {autumnLabel} 대비 겨울 장마
              {winterDays ? `(${winterDays}일)` : ""} 비율
            </>
          )}
        </label>
        <span className="rainfall-threshold-count">
          {total > 0
            ? value > 0
              ? `${scopeLabel} ${matched}/${total}`
              : `${scopeLabel} 전체 ${total}개 시군구`
            : "불러오는 중…"}
        </span>
      </div>
      <div className="rainfall-threshold-body">
        <input
          id="rainfall-ratio-slider"
          type="range"
          min={0}
          max={100}
          step={5}
          value={value}
          aria-valuetext={value > 0 ? `${value}% 이상` : "전체 보기"}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <div
          className="rainfall-threshold-presets"
          role="group"
          aria-label="비율 기준선 바로 선택"
        >
          {THRESHOLD_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={value === preset}
              data-track="rainfall_threshold"
              data-track-to={String(preset)}
              onClick={() => onChange(preset)}
            >
              {preset === 0 ? "전체" : `${preset}%+`}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function RainfallViewSwitch({
  view,
  onChange,
}: {
  view: RainfallView;
  onChange: (view: RainfallView) => void;
}) {
  return (
    <div
      className="rainfall-view-switch"
      role="radiogroup"
      aria-label="강수량 지도 보기 기준"
    >
      {VIEWS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={view === value}
          data-track="rainfall_view"
          data-track-to={value}
          onClick={() => onChange(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// 선택한 지역의 올가을 전체 강수량과 겨울 장마 강수량을 나란히 보여준다.
export function RainfallPanel({
  data,
  errorMessage,
  selectedRegion,
  sidoName,
}: {
  data: RainfallTotalResponse | null;
  errorMessage: string;
  selectedRegion: MapRegion;
  sidoName?: string;
}) {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const copied = copiedCode === selectedRegion.code;

  if (!data) {
    return (
      <p className="rainfall-muted">
        {errorMessage
          ? "강수량을 불러오지 못했어요."
          : "강수량을 불러오는 중이에요…"}
      </p>
    );
  }

  const code = selectedRegion.code;
  const region = data.regions[code];
  const sido = data.sidos[code];
  if (!region && !sido) {
    return <p className="rainfall-muted">이 지역의 관측 기록이 없어요.</p>;
  }

  const ratio = rainfallRatio(data, code);
  const winterMm = periodMm(data, code, "winter");
  const autumnMm = periodMm(data, code, "autumn");
  const winterPeriod = data.periods.winter;
  const autumnPeriod = data.periods.autumn;
  const winterDays = winterPeriod.until
    ? daysBetween(winterPeriod.since, winterPeriod.until)
    : null;
  const autumnDays = autumnPeriod.until
    ? daysBetween(autumnPeriod.since, autumnPeriod.until)
    : null;

  const fullName =
    region && sidoName ? `${sidoName} ${region.name}` : selectedRegion.name;

  const gaugeMax = ratio != null ? Math.max(100, ratio) : 100;
  const gaugeFillPct = ratio != null ? (ratio / gaugeMax) * 100 : 0;
  const gaugeTickPct =
    ratio != null && ratio > 100 ? (100 / gaugeMax) * 100 : null;

  async function copySummary() {
    const periodText = winterPeriod.until
      ? formatPeriod(winterPeriod.since, winterPeriod.until)
      : "12월 5일 이후";
    const ratioText =
      ratio != null
        ? `올가을 전체(${formatMm(autumnMm)})의 ${formatPercent(ratio)}`
        : "";
    const winterStats = region
      ? region.totals.winter
      : sidoPeriodStats(data!, code, "winter");
    const snowText = `눈 ${winterStats.snowHours}시간`;
    const parts = [
      `[${fullName} 겨울 장마]`,
      `${periodText} 누적 ${formatMm(winterMm)}`,
      ratioText && `(${ratioText}, ${snowText})`,
      window.location.href,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(parts.join(" "));
      setCopiedCode(code);
      window.setTimeout(() => {
        setCopiedCode((prev) => (prev === code ? null : prev));
      }, 2000);
    } catch {
      setCopiedCode(null);
    }
  }

  const periodRow = (key: RainfallPeriodKey) => {
    const total = region?.totals[key];
    const wettest = sido && data.regions[sido.maxCode[key]];
    const days = key === "winter" ? winterDays : autumnDays;
    const sidoStats = sido ? sidoPeriodStats(data, code, key) : null;

    const metaBits: string[] = [];
    if (total) {
      if (total.wetHours > 0) metaBits.push(`강수 ${total.wetHours}시간`);
      if (key === "winter") {
        metaBits.push(`눈 ${total.snowHours}시간`);
        if (total.rainAvgTmp != null) {
          metaBits.push(`평균 ${formatTmp(total.rainAvgTmp)}`);
        }
      }
    } else if (sidoStats) {
      if (sidoStats.avgWetHours > 0) {
        metaBits.push(`평균 강수 ${sidoStats.avgWetHours}시간`);
      }
      if (key === "winter") {
        metaBits.push(`눈 ${sidoStats.snowHours}시간`);
        if (sidoStats.avgRainTmp != null) {
          metaBits.push(`평균 ${formatTmp(sidoStats.avgRainTmp)}`);
        }
      }
    }

    return (
      <div className={`rainfall-period is-${key}`}>
        <span>
          {data.periods[key].label}
          {days ? ` · ${days}일` : ""}
        </span>
        <strong>{formatMm(periodMm(data, code, key))}</strong>
        {metaBits.length > 0 && <small>{metaBits.join(" · ")}</small>}
        {total?.peakTime ? (
          <small>
            최다 1시간 {formatMm(total.peakMm)} · {formatHour(total.peakTime)}
          </small>
        ) : wettest && sido.maxMm[key] > 0 ? (
          <small>
            가장 많이 온 곳 {wettest.name} {formatMm(sido.maxMm[key])}
          </small>
        ) : null}
      </div>
    );
  };

  return (
    <div className="rainfall-detail">
      <span>
        {region
          ? "올가을 전체 대비 겨울 장마"
          : "구/군 평균 · 올가을 전체 대비"}
      </span>
      <p
        className={`rainfall-diff ${ratio != null && ratio >= 100 ? "is-over" : ""}`}
      >
        {ratio != null
          ? `올가을 강수량의 ${formatPercent(ratio)}`
          : "가을 관측 기록이 없어요"}
      </p>
      {ratio != null && (
        <div
          className="rainfall-gauge"
          aria-label={`올가을 전체 대비 ${formatPercent(ratio)}`}
        >
          <div className="rainfall-gauge-track">
            <span
              className="rainfall-gauge-bar"
              style={{ width: `${gaugeFillPct}%` }}
            />
            {gaugeTickPct != null && (
              <span
                className="rainfall-gauge-tick"
                style={{ left: `${gaugeTickPct}%` }}
                title="올가을 전체 100%"
              />
            )}
          </div>
          <div className="rainfall-gauge-scale">
            <span>0%</span>
            <span>
              {ratio > 100
                ? `100% 기준 · 현재 ${formatPercent(ratio)}`
                : "100%"}
            </span>
          </div>
        </div>
      )}
      {periodRow("winter")}
      {periodRow("autumn")}
      <div className="rainfall-actions">
        <button
          type="button"
          className="rainfall-copy"
          data-track="winter_rain_copy"
          onClick={() => void copySummary()}
        >
          {copied ? "기록을 복사했어요" : "이 동네 기록 복사"}
        </button>
        <Link
          className="rainfall-commute-link"
          to="/commute"
          data-track="winter_rain_commute"
        >
          출퇴근길 강수확률 보기 <span aria-hidden="true">→</span>
        </Link>
      </div>
    </div>
  );
}

// 전국 시군구 순위
export function RainfallRanking({
  data,
  view,
  minRatio = 0,
  errorMessage,
  sidos,
  onSelect,
  selectedCode,
}: {
  data: RainfallTotalResponse | null;
  view: RainfallView;
  minRatio?: number;
  errorMessage: string;
  sidos: { code: string; name: string }[];
  onSelect: (code: string) => void;
  selectedCode?: string;
}) {
  const activeMin = view === "ratio" ? minRatio : 0;
  const ranking = rainfallRanking(data, view, 10, activeMin);
  const ratioCounts =
    view === "ratio" && activeMin > 0
      ? countRegionsAtRatio(data, activeMin)
      : null;
  const winterDays =
    data?.periods.winter.until != null
      ? daysBetween(data.periods.winter.since, data.periods.winter.until)
      : null;
  const autumnDays =
    data?.periods.autumn.until != null
      ? daysBetween(data.periods.autumn.since, data.periods.autumn.until)
      : null;
  const winterTerm = winterDays
    ? `겨울 단 ${winterDays}일 만에`
    : "겨울 단 며칠 만에";
  const autumnLabel = autumnDays ? `올가을(${autumnDays}일)` : "올가을";
  return (
    <aside className="rain-stories" aria-label="강수량 순위">
      <h3>
        {view === "ratio"
          ? activeMin > 0
            ? `가을 내내 온 강수량의 ${activeMin}%를 ${winterTerm} 넘긴 동네`
            : "올가을 대비 비율이 높은 동네"
          : view === "winter"
            ? "겨울 장마에 비가 가장 많이 온 동네"
            : "올가을에 비가 가장 많이 온 동네"}
      </h3>
      {data && ratioCounts && ratioCounts.total > 0 && (
        <p
          className="rainfall-ranking-count"
          aria-label={`전국 ${ratioCounts.total}개 시군구 중 ${ratioCounts.matched}곳`}
        >
          <strong>{ratioCounts.matched}</strong>
          <span>/{ratioCounts.total}</span>
        </p>
      )}
      <p className="stories-intro">
        {view === "ratio"
          ? activeMin > 0
            ? ratioCounts && ratioCounts.matched > ranking.length
              ? `그중 비율이 높은 상위 ${ranking.length}곳이에요.`
              : `해당하는 동네 전부예요.`
            : `${autumnLabel} 강수량과 비교해 겨울 장마 비율이 높은 순서예요.`
          : "그 기간에 관측된 1시간 강수량을 모두 더한 순서예요."}{" "}
        동네를 누르면 지도로 이동해요.
      </p>
      {data && ranking.length ? (
        <ol className="rainfall-ranking">
          {ranking.map((code, index) => {
            const region = data.regions[code];
            const sidoName = sidos.find(
              (sido) => sido.code === region.sidoCode,
            )?.name;
            const value = rainfallValue(data, code, view);
            return (
              <li key={code}>
                <button
                  data-track="region_select"
                  data-track-source="rainfall_ranking"
                  aria-pressed={selectedCode === code}
                  onClick={() => onSelect(code)}
                >
                  <span className="rainfall-rank">{index + 1}</span>
                  <span className="rainfall-name">
                    {[sidoName, region.name].filter(Boolean).join(" ")}
                  </span>
                  <strong>
                    {view === "ratio" ? formatPercent(value) : formatMm(value)}
                  </strong>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p role="status" className="empty-record">
          {errorMessage
            ? "강수량을 불러오지 못했어요. 잠시 후 새로고침해 주세요."
            : data
              ? "아직 해당하는 곳이 없어요."
              : "강수량을 불러오고 있어요…"}
        </p>
      )}
    </aside>
  );
}
