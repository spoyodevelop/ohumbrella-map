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
import {
  daysBetween,
  formatDay,
  formatDotDateRange,
  formatHour,
  koreanDays,
} from "./lib/formatTime";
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

  useEffect(() => {
    const prevTitle = document.title;
    document.title = "12월의 겨울 장마 — 아 맞다 우산";
    return () => {
      document.title = prevTitle;
    };
  }, []);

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
  const winterSpan = winterDays ? koreanDays(winterDays) : "며칠";
  const heroDateRange =
    winter?.until != null ? formatDotDateRange(winter.since, winter.until) : "";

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
  const isOverHalfNation =
    summary.total > 0 && summary.overHalf > summary.total / 2;

  return (
    <main className="rain-page winter-page">
      <header className="rain-hero">
        <div className="hero-copy">
          {heroDateRange && (
            <p className="section-kicker">{heroDateRange} 기상 기록</p>
          )}
          <h1>
            겨울 <span>장마?</span>
          </h1>
          <p className="hero-description">
            패딩 위에 우산을 펼친 12월의 {winterSpan}이 이어졌어요.
            {data && autumnDays && winterDays ? (
              <>
                <br />
                올가을 내내({autumnDays}일) 내린 비의 절반 이상을
                <br />단 {winterDays}일 만에 채운 동네가{" "}
                {isOverHalfNation
                  ? `전국의 절반(${summary.overHalf}곳)을 넘겼어요.`
                  : `전국 ${summary.total}곳 중 ${summary.overHalf}곳이에요.`}
              </>
            ) : (
              <>
                <br />
                올가을 강수량과 이번 12월 강수량을 동네별로 살펴봐요.
              </>
            )}
          </p>
          <a className="explore-link" href="#winter-map">
            우리 동네 기록 찾아보기 <span aria-hidden="true">↓</span>
          </a>
        </div>
        <section
          className="featured-story winter-featured"
          aria-label="대표 관측 지역"
        >
          <div className="featured-top">
            <span className="record-stamp">
              {autumnDays && winterDays
                ? `가을 ${autumnDays}일 vs 겨울 ${winterDays}일`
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
                올가을 내내 온 비를 {winterSpan} 만에 넘어선{" "}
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
                {topRegion.name} 기록 자세히 보기{" "}
                <span aria-hidden="true">↓</span>
              </button>
              <p className="featured-caption">
                전국 {summary.total}개 시군구 중 가을 대비 겨울비가 가장 매섭게
                쏟아진 곳이에요.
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
          <h2 id="winter-map-heading">
            지도 위에서 보는 {winterSpan}간의 겨울비
          </h2>
        </div>
        <p className="map-description">
          올가을(
          {autumn?.until
            ? `${formatDay(autumn.since)}~${formatDay(autumn.until)}`
            : "9월 13일~11월 30일"}
          )과 이번 겨울 {winterSpan}(
          {winter?.until
            ? `${formatDay(winter.since)}~${formatDay(winter.until)}`
            : "12월 5일 이후"}
          )의 강수량을 동네별로 나란히 놓아봤어요. 지도의 색이 짙을수록 가을에
          비해 유독 많은 겨울비가 내린 곳이에요.
        </p>
        <p className="record-period">
          {winter?.until
            ? `관측 기간: ${formatHour(winter.since)}~${formatHour(winter.until)} · 기상청 초단기실황`
            : rainfall.errorMessage
              ? "기록 기간을 불러오지 못했어요."
              : data
                ? "아직 기록된 기간이 없어요."
                : "기록 기간을 불러오는 중이에요."}
        </p>
        <div className="rainfall-controls">
          <RainfallViewSwitch
            view={view}
            onChange={setView}
            winterDays={winterDays}
            autumnDays={autumnDays}
          />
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
                ? `${mapState.currentSido.name} · 구·군을 눌러 상세 기록을 확인해 보세요`
                : "지도를 눌러 동네별 비 기록을 열어보세요"}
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
                  전국 지도로 돌아가기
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
                title="우리 동네는 어땠을까?"
                intro={`시·군·구 이름으로 ${winterSpan}간의 기록을 찾아보세요.`}
                placeholder="예: 마포구, 양양군, 해운대구"
                locateLabel="현재 위치로 바로 찾기"
                emptyMessage="찾으시는 동네가 없어요. 시·군·구 이름으로 입력해 보세요."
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
                {summary.totalSnowHours === 0
                  ? summary.warmestRain
                    ? `12월인데 최고 ${formatTmp(summary.warmestRain.tmp)}, 눈은 단 한 시간도 내리지 않았어요`
                    : "12월인데 눈은 단 한 시간도 내리지 않았어요"
                  : `${winterSpan} 동안 눈 대신 비가 이어졌어요`}
              </h2>
              <p>
                12월 5일부터 {winterSpan} 동안 동네마다 평균{" "}
                <b>{summary.avgWetHours}시간</b> 비가 이어졌어요.
                {summary.avgRainTmp != null && (
                  <>
                    {" "}
                    비가 내리는 동안 전국 평균 기온은{" "}
                    <b>{formatTmp(summary.avgRainTmp)}</b>
                    {summary.warmestRain ? (
                      <>
                        , {summary.warmestRain.name}는 봄날 같은{" "}
                        <b>{formatTmp(summary.warmestRain.tmp)}</b>까지 올랐죠.
                      </>
                    ) : (
                      <>였죠.</>
                    )}
                  </>
                )}{" "}
                {summary.totalSnowHours === 0 ? (
                  <>
                    이례적으로 포근했던 공기 탓에 전국 {summary.total}곳
                    어디에서도 눈은 단 한 시간조차 관측되지 않았어요.
                  </>
                ) : (
                  <>
                    눈이나 진눈깨비가 관측된 시간은 전국을 합쳐{" "}
                    <b>{summary.totalSnowHours}시간</b>에 그쳤어요.
                  </>
                )}
              </p>
              <p>
                올가을 강수량은 시군구별 수집을 시작한 9월 13일부터 11월
                30일까지의 기록이에요.
              </p>
            </div>
            <div className="daily-chart">
              <p className="daily-caption">
                {winterSpan} 중 언제 가장 많이 내렸을까?
              </p>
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
                날짜별 전국 시군구 평균 강수량(기상청 초단기실황 기준).{" "}
                {summary.total}개 시군구의 시간당 강수량을 하루 단위로 합산해
                평균을 냈어요.
              </small>
            </div>
          </section>
        )}
        <p>
          데이터 출처: 기상청 초단기실황 · 전국 252개 시군구의 매시간 강수량을
          합산했으며, 시·도 수치는 소속 시군구의 평균값이에요.
        </p>
      </footer>
    </main>
  );
}
