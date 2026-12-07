import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import type { MapRegion } from "./types";
import { MapSvg } from "./components/map/MapSvg";
import { MapToolbar } from "./components/map/MapToolbar";
import { NeighborhoodFinder } from "./components/map/NeighborhoodFinder";
import {
  RainfallPanel,
  RainfallRanking,
  RainfallThresholdControl,
  RainfallViewSwitch,
} from "./components/map/RainfallPanel";
import { useKoreaMap } from "./hooks/useKoreaMap";
import { useRainfallTotal } from "./hooks/useRainfallTotal";
import { daysBetween, formatDay, formatHour } from "./lib/formatTime";
import {
  countRegionsAtRatio,
  formatMm,
  formatPercent,
  formatTmp,
  rainfallColor,
  rainfallRatio,
  rainfallScale,
  rainfallValue,
  sidoMaxRatio,
  winterSummary,
  type RainfallView,
} from "./lib/rainfallTotal";
import "./lib/region.css";
import "./rain-page.css";

function koreanDaysLabel(days: number): string {
  if (days === 2) return "이틀";
  if (days === 3) return "사흘";
  if (days === 4) return "나흘";
  if (days === 5) return "닷새";
  return `${days}일`;
}

// 겨울 장마 특집: 12월 5일 이후 누적 강수량을 올가을 전체(9월 13일~11월 30일)와 비교한다.
export function WinterRainPage() {
  const mapState = useKoreaMap();
  const rainfall = useRainfallTotal(true);
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState<RainfallView>("ratio");
  const [minRatio, setMinRatio] = useState(50);
  const [searchMapError, setSearchMapError] = useState("");
  const initialRegionStarted = useRef(false);
  const initialRegionApplied = useRef(false);

  const data = rainfall.data;
  const summary = winterSummary(data);
  const topRegion = summary.topRatioRegion;
  const topSidoName = topRegion
    ? mapState.sidos.find((sido) => sido.code === topRegion.sidoCode)?.name
    : undefined;
  const topRegionFullName = topRegion
    ? [topSidoName, topRegion.name].filter(Boolean).join(" ")
    : "";
  const winter = data?.periods.winter;
  const autumn = data?.periods.autumn;
  const winterDays =
    winter?.until != null ? daysBetween(winter.since, winter.until) : null;
  const autumnDays =
    autumn?.until != null ? daysBetween(autumn.since, autumn.until) : null;

  // URL 쿼리(?region=11240)로 들어오면 시도 목록이 준비된 뒤 해당 시군구로 바로 이동한다.
  useEffect(() => {
    if (initialRegionStarted.current || mapState.sidos.length === 0) return;
    initialRegionStarted.current = true;
    const regionCode = searchParams.get("region");
    if (!regionCode || !/^\d{5}$/.test(regionCode)) {
      initialRegionApplied.current = true;
      return;
    }
    void mapState
      .focusRegionByCode(regionCode)
      .catch(() => {
        setSearchMapError("지도를 불러오지 못했어요. 다시 선택해 주세요.");
      })
      .finally(() => {
        initialRegionApplied.current = true;
      });
  }, [mapState, searchParams]);

  // 선택한 시군구가 바뀌면 공유할 수 있도록 URL 쿼리를 맞춘다.
  const activeRegionCode = mapState.sigunguCode ?? null;
  useEffect(() => {
    if (!initialRegionApplied.current) return;
    const currentParam = searchParams.get("region");
    if (activeRegionCode && currentParam !== activeRegionCode) {
      setSearchParams({ region: activeRegionCode }, { replace: true });
    } else if (!activeRegionCode && currentParam !== null) {
      setSearchParams({}, { replace: true });
    }
  }, [activeRegionCode, searchParams, setSearchParams]);

  function scrollToMap() {
    document.querySelector(".record-sidebar")?.scrollTo({ top: 0 });
    document.getElementById("winter-map")?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "start",
    });
  }

  function showRegion(code: string) {
    setSearchMapError("");
    scrollToMap();
    void mapState.focusRegionByCode(code).catch(() => {
      setSearchMapError("지도를 불러오지 못했어요. 다시 선택해 주세요.");
    });
  }

  const scale = rainfallScale(
    data,
    mapState.regions.map((region) => region.code),
    view,
  );
  const thresholdCounts = countRegionsAtRatio(
    data,
    minRatio,
    mapState.sidoCode,
  );
  const fillOf = (region: MapRegion) => {
    if (view === "ratio" && minRatio > 0) {
      const value =
        region.code.length === 5
          ? (rainfallRatio(data, region.code) ?? 0)
          : sidoMaxRatio(data, region.code);
      if (value < minRatio) return "var(--rainfall-map-empty)";
      return rainfallColor(value, scale);
    }
    return rainfallColor(rainfallValue(data, region.code, view), scale);
  };

  const daily = data?.daily ?? [];
  const dailyMaxMm = daily.reduce((max, day) => Math.max(max, day.avgMm), 0);

  return (
    <main className="rain-page winter-page">
      <header className="rain-hero">
        <div className="hero-copy">
          <h1>
            겨울 <span>장마?</span>
          </h1>
          <p className="hero-description">
            12월에 눈 대신 비가 며칠째 이어졌어요.
            {data && autumnDays && winterDays ? (
              <>
                <br />단 {winterDays}일 만에 올가을({autumnDays}일) 강수량의
                절반을 넘긴 동네가
                <br />
                전국 {summary.total}곳 중 {summary.overHalf}곳이에요.
              </>
            ) : (
              <>
                <br />
                올가을 강수량과 이번 12월 강수량을 시군구별로 비교했어요.
              </>
            )}
          </p>
          <a className="explore-link" href="#winter-map">
            지도에서 보기 <span aria-hidden="true">↓</span>
          </a>
        </div>
        <section
          className="featured-story winter-featured"
          aria-label="대표 관측 지역"
        >
          <div className="featured-top">
            <span className="record-stamp">
              {autumnDays && winterDays
                ? `올가을 ${autumnDays}일 vs 겨울 장마 ${winterDays}일`
                : "올가을 전체와 비교"}
            </span>
            <span className="rain-mark" aria-hidden="true">
              ☔
            </span>
          </div>
          {data && topRegion ? (
            <>
              <p className="featured-place">{topRegionFullName}</p>
              <p className="winter-featured-sub">
                {winterDays ? `단 ${winterDays}일 만에 ` : ""}올가을 강수량의{" "}
                {formatPercent(topRegion.ratio)}
              </p>
              <div className="story-numbers">
                <div>
                  <span>올가을{autumnDays ? ` ${autumnDays}일` : ""}</span>
                  <strong>
                    {topRegion.autumnMm}
                    <small>mm</small>
                  </strong>
                </div>
                <span className="story-arrow" aria-label="겨울에는">
                  →
                </span>
                <div>
                  <span>겨울 장마{winterDays ? ` ${winterDays}일` : ""}</span>
                  <strong className="winter-number">
                    {topRegion.winterMm}
                    <small>mm</small>
                  </strong>
                </div>
              </div>
              <button
                className="featured-link"
                data-track="region_select"
                data-track-source="winter_featured"
                onClick={() => showRegion(topRegion.code)}
              >
                이 동네 기록 보기 <span aria-hidden="true">↗</span>
              </button>
              <p className="featured-caption">
                전국 {summary.total}곳 중 올가을 대비 비율이 가장 높은 곳이에요.
              </p>
            </>
          ) : (
            <p className="featured-caption" role="status">
              {rainfall.errorMessage
                ? "강수량을 불러오지 못했어요. 잠시 후 새로고침해 주세요."
                : "강수량을 불러오는 중이에요…"}
            </p>
          )}
        </section>
      </header>

      <section
        id="winter-map"
        className="rain-explorer"
        aria-labelledby="winter-map-heading"
      >
        <div className="explorer-heading">
          <h2 id="winter-map-heading">우리 동네도 겨울에 폭우가 내렸을까?</h2>
        </div>
        <p className="map-description">
          올가을(
          {autumn?.until
            ? `${formatDay(autumn.since)}~${formatDay(autumn.until)}`
            : "9월 13일~11월 30일"}
          )에 내린 비와 올겨울(12월 5일 이후)에 내린 비를 동네별로 비교했어요.
          올가을 강수량과 비교해 이번 겨울 비가 많이 온 동네일수록 진하게
          보여요.
        </p>
        <p className="record-period">
          {winter?.until
            ? `겨울 장마 관측: ${formatHour(winter.since)}~${formatHour(winter.until)} · 기상청 초단기실황`
            : rainfall.errorMessage
              ? "기록 기간을 불러오지 못했어요."
              : data
                ? "아직 기록된 기간이 없어요."
                : "기록 기간을 불러오는 중이에요."}
        </p>
        <div className="rainfall-controls">
          <RainfallViewSwitch view={view} onChange={setView} />
          {view === "ratio" && (
            <RainfallThresholdControl
              value={minRatio}
              onChange={setMinRatio}
              matched={thresholdCounts.matched}
              total={thresholdCounts.total}
              scopeName={mapState.currentSido?.name}
              winterDays={winterDays}
              autumnDays={autumnDays}
            />
          )}
        </div>

        <div className="rain-workspace">
          <section
            className="map-stage"
            aria-label="겨울 장마와 올가을 강수량 비교 지도"
          >
            <MapToolbar
              onZoomIn={mapState.zoomIn}
              onZoomOut={mapState.zoomOut}
              onShowNational={mapState.showNationalMap}
            />

            {mapState.loading && <p className="map-state">지도 불러오는 중…</p>}
            {!data && (
              <p className="map-state" role="status">
                {rainfall.errorMessage
                  ? "강수량을 불러오지 못했어요. 잠시 후 새로고침해 주세요."
                  : "강수량을 불러오는 중…"}
              </p>
            )}
            {(mapState.error || searchMapError) && (
              <p className="map-state map-error" role="status">
                {searchMapError ||
                  `데이터를 읽지 못했습니다. (${mapState.error})`}
              </p>
            )}

            <MapSvg
              svgRef={mapState.svgRef}
              regions={mapState.regions}
              isDragging={mapState.isDragging}
              isWheelZooming={mapState.isWheelZooming}
              sidoCode={mapState.sidoCode}
              sigunguCode={mapState.sigunguCode}
              currentSidoName={mapState.currentSido?.name}
              onPointerDown={mapState.handlePointerDown}
              onPointerMove={mapState.handlePointerMove}
              onPointerUp={mapState.handlePointerUp}
              onBackgroundClick={() => {
                if (mapState.sigunguCode !== undefined) {
                  mapState.clearSelection();
                } else if (mapState.sidoCode !== undefined) {
                  mapState.showNationalMap();
                }
              }}
              fillOf={fillOf}
              layer="rainfall"
              onRegionSelect={(region) => {
                setSearchMapError("");
                mapState.selectRegion(region);
              }}
            />

            {data &&
              (view === "ratio" ? (
                <div className="map-record-legend">
                  <span>{minRatio > 0 ? `${minRatio}% 미만` : "0%"}</span>
                  <span className="map-color-scale is-rainfall" />
                  <span>100% 이상</span>
                </div>
              ) : (
                <div className="map-record-legend">
                  <span>0mm</span>
                  <span className="map-color-scale is-rainfall" />
                  <span>{scale > 0 ? formatMm(scale) : "많음"}</span>
                </div>
              ))}
            <p className="map-hint">
              {mapState.currentSido
                ? `${mapState.currentSido.name} · 구/군을 선택해 보세요`
                : "지역을 눌러 그 동네의 강수량을 살펴보세요"}
            </p>
          </section>
          <div className="record-sidebar">
            {mapState.selectedRegion ? (
              <section className="selected-record" aria-live="polite">
                <div className="selected-heading">
                  <h3>{mapState.selectedRegion.name}</h3>
                  <button
                    onClick={mapState.clearSelection}
                    aria-label="지역 선택 해제"
                  >
                    닫기 ×
                  </button>
                </div>
                <RainfallPanel
                  data={data}
                  errorMessage={rainfall.errorMessage}
                  selectedRegion={mapState.selectedRegion}
                  sidoName={mapState.currentSido?.name}
                />
                <button
                  className="all-records"
                  onClick={mapState.showNationalMap}
                >
                  전국으로 돌아가기 ↗
                </button>
              </section>
            ) : (
              <NeighborhoodFinder
                onSelect={showRegion}
                onLocate={() => {
                  setSearchMapError("");
                  scrollToMap();
                  void mapState.locateUser();
                }}
                isLocating={mapState.isLocating}
              />
            )}
            <RainfallRanking
              data={data}
              view={view}
              minRatio={minRatio}
              errorMessage={rainfall.errorMessage}
              sidos={mapState.sidos}
              onSelect={showRegion}
              selectedCode={mapState.sigunguCode}
            />
          </div>
        </div>
      </section>

      <footer className="rain-footer">
        {data && daily.length > 0 && (
          <section
            className="winter-daily"
            aria-labelledby="winter-daily-heading"
          >
            <div className="daily-copy">
              <h2 id="winter-daily-heading">
                {winterDays
                  ? `${koreanDaysLabel(winterDays)} 내내 눈 대신 비가 왔어요`
                  : "12월 5일부터 눈 대신 비가 왔어요"}
              </h2>
              <p>
                12월 5일부터 동네마다 평균 <b>{summary.avgWetHours}시간</b> 비가
                내렸어요.
                {summary.avgRainTmp != null && (
                  <>
                    {" "}
                    비 올 때 전국 평균 기온은{" "}
                    <b>{formatTmp(summary.avgRainTmp)}</b>
                    {summary.warmestRain ? (
                      <>
                        였고, {summary.warmestRain.name}에서는{" "}
                        <b>{formatTmp(summary.warmestRain.tmp)}</b>까지
                        올라갔어요.
                      </>
                    ) : (
                      <>였어요.</>
                    )}
                  </>
                )}{" "}
                {summary.totalSnowHours === 0 ? (
                  <>
                    이렇게 포근해서 전국 어디에서도 눈은 한 시간도 관측되지
                    않았어요.
                  </>
                ) : (
                  <>
                    눈이나 진눈깨비가 관측된 시간은 전국을 합쳐{" "}
                    <b>{summary.totalSnowHours}시간</b>이었어요.
                  </>
                )}
              </p>
              <p>
                올가을 기록은 시군구 수집을 시작한 9월 13일부터 11월
                30일까지예요.
              </p>
            </div>
            <div className="daily-chart">
              <p className="daily-caption">날짜별 전국 시군구 평균 강수량</p>
              <ol aria-label="12월 5일 이후 날짜별 전국 평균 강수량">
                {daily.map((day) => (
                  <li key={day.date}>
                    <span className="daily-date">{formatDay(day.date)}</span>
                    <span className="daily-track" aria-hidden="true">
                      <span
                        className="daily-bar"
                        style={{
                          width: `${dailyMaxMm > 0 ? (day.avgMm / dailyMaxMm) * 100 : 0}%`,
                        }}
                      />
                    </span>
                    <span className="daily-mm">{formatMm(day.avgMm)}</span>
                  </li>
                ))}
              </ol>
              <small>
                기상청 초단기실황 기준이에요. 252개 시군구에서 매시간 관측된
                강수량을 하루 단위로 더한 뒤 평균을 냈어요.
              </small>
            </div>
          </section>
        )}
        <p>
          자료제공 및 출처: 기상청 초단기실황. 시군구마다 매시간 관측된 1시간
          강수량을 더했어요. 시도 값은 소속 시군구의 평균이에요.
        </p>
      </footer>
    </main>
  );
}
