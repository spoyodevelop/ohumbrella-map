import { useState } from "react";
import { Link } from "react-router";
import type {
  RainfallPeriodKey,
  RainfallTotalResponse,
} from "../../api/rainfallTotal";
import { daysBetween, formatHour, koreanDays } from "../../lib/formatTime";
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

const THRESHOLD_PRESETS = [0, 50, 70, 100];

export function RainfallViewSwitch({
  view,
  onChange,
  winterDays,
  autumnDays,
}: {
  view: RainfallView;
  onChange: (view: RainfallView) => void;
  winterDays: number | null;
  autumnDays: number | null;
}) {
  const views: { value: RainfallView; label: string }[] = [
    { value: "ratio", label: "가을 대비 비율" },
    {
      value: "winter",
      label: winterDays ? `겨울 장마 (${winterDays}일)` : "겨울 장마",
    },
    {
      value: "autumn",
      label: autumnDays ? `올가을 (${autumnDays}일)` : "올가을",
    },
  ];
  return (
    <div
      className="rainfall-view-switch"
      role="radiogroup"
      aria-label="강수량 지도 보기 기준"
    >
      {views.map(({ value, label }) => (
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
  const winterSpan = winterDays ? koreanDays(winterDays) : "며칠";
  return (
    <div className="rainfall-threshold">
      <div className="rainfall-threshold-head">
        <label htmlFor="rainfall-ratio-slider">
          {value > 0 ? (
            <>
              기준선: 가을비의 <strong>{value}% 이상</strong>이 {winterSpan}{" "}
              만에 내린 동네
            </>
          ) : (
            <>
              전체 동네 보기 · 가을{autumnDays ? `(${autumnDays}일)` : ""} 대비
              겨울{winterDays ? `(${winterDays}일)` : ""} 강수 비율
            </>
          )}
        </label>
        <span className="rainfall-threshold-count">
          {total > 0
            ? value > 0
              ? `${scopeLabel} ${matched}/${total}곳`
              : `${scopeLabel} ${total}곳`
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
    const winterSpan = winterDays ? koreanDays(winterDays) : "며칠";
    const autumnSpan = autumnDays ? `올가을(${autumnDays}일)` : "올가을";
    const ratioPart = ratio != null ? `(${formatPercent(ratio)})` : "";
    const text = [
      `[12월의 겨울 장마] ${fullName} 기록`,
      `${autumnSpan} 동안 ${formatMm(autumnMm)} 내린 비가, 이번 겨울엔 단 ${winterSpan} 만에 ${formatMm(winterMm)}${ratioPart} 쏟아졌어요.`,
      "우리 동네에는 얼마나 내렸는지 확인해 보세요",
      window.location.href,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(code);
      window.setTimeout(() => {
        setCopiedCode((prev) => (prev === code ? null : prev));
      }, 2400);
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
                ? `100% 기준 · 겨울 장마 ${formatPercent(ratio)}`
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
          {copied
            ? "복사 완료! 대화창에 붙여넣어 보세요"
            : "이 동네 기록 공유하기"}
        </button>
        <Link
          className="rainfall-commute-link"
          to="/commute"
          data-track="winter_rain_commute"
        >
          오늘 출퇴근길에도 우산 필요할까? <span aria-hidden="true">→</span>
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
  const winterSpan = winterDays ? koreanDays(winterDays) : "며칠";

  const heading =
    view === "ratio"
      ? activeMin >= 100
        ? `${winterSpan} 만에 올가을 비를 추월한 동네`
        : activeMin > 0
          ? `${winterSpan} 만에 가을비의 ${activeMin}%를 넘긴 동네`
          : "가을보다 겨울비가 유독 거셌던 동네"
      : view === "winter"
        ? `${winterSpan} 동안 비가 가장 많이 쏟아진 동네`
        : "올가을 비가 가장 많이 내린 동네";

  let intro: string;
  if (view === "ratio") {
    if (activeMin >= 100 && ratioCounts) {
      intro =
        ratioCounts.matched > ranking.length
          ? `가을 전체 강수량을 뛰어넘은 ${ratioCounts.matched}곳 중 상위 ${ranking.length}곳이에요. 동네를 누르면 지도가 이동해요.`
          : `가을 전체 강수량을 뛰어넘은 ${ratioCounts.matched}곳 전부예요. 동네를 누르면 지도가 이동해요.`;
    } else if (activeMin > 0 && ratioCounts) {
      intro =
        ratioCounts.matched > ranking.length
          ? `해당하는 ${ratioCounts.matched}곳 중 비율이 가장 높은 ${ranking.length}곳이에요. 동네를 누르면 지도가 이동해요.`
          : `해당하는 ${ratioCounts.matched}곳 전부예요. 동네를 누르면 지도가 이동해요.`;
    } else {
      intro = `가을${autumnDays ? `(${autumnDays}일)` : ""} 대비 겨울${winterDays ? `(${winterDays}일)` : ""} 강수량 비율이 높은 10곳이에요. 동네를 누르면 지도가 이동해요.`;
    }
  } else if (view === "winter") {
    intro = `12월 5일부터 ${winterSpan}간 누적 강수량이 가장 많은 10곳이에요.`;
  } else {
    intro = "9월 13일부터 11월 30일까지 누적 강수량이 가장 많은 10곳이에요.";
  }

  return (
    <aside className="rain-stories" aria-label="강수량 순위">
      <h3>{heading}</h3>
      {data && ratioCounts && ratioCounts.total > 0 && (
        <p
          className="rainfall-ranking-count"
          aria-label={`전국 ${ratioCounts.total}개 시군구 중 ${ratioCounts.matched}곳`}
        >
          <strong>{ratioCounts.matched}</strong>
          <span>/{ratioCounts.total}</span>
        </p>
      )}
      <p className="stories-intro">{intro}</p>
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
