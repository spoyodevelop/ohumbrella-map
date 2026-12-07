import { getCommuteForecast, isCommuteSettings } from "./commute/service.ts";
import express from "express";
import cors from "cors";
import {
  getLatestWeather,
  getRainfallTotal,
  getSidoStats,
  getSurpriseRain,
} from "./weather/read.ts";
import { loadServerEnv } from "./env.ts";
import { initMonitoring, reportServerError } from "./monitoring.ts";

loadServerEnv();
initMonitoring();

export const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3001;
const INTERNAL_ERROR = { error: "서버 내부 오류가 발생했습니다." };

app.use(cors());
app.use(express.json({ limit: "8kb" }));
app.post("/api/weather/commute", async (req, res) => {
  if (!isCommuteSettings(req.body)) {
    res.status(400).json({ error: "지역과 시간을 확인해주세요." });
    return;
  }
  try {
    res.json(await getCommuteForecast(req.body));
  } catch {
    res.status(500).json(INTERNAL_ERROR);
  }
});

// --- 0. 위치 기반 역지오코딩 API (네이버 클라우드 프록시) ---
app.get("/api/gc", async (req, res) => {
  try {
    const clientId =
      process.env.NAVER_CLIENT_ID || process.env.VITE_NAVER_CLIENT_ID;
    const clientSecret = process.env.NAVER_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      reportServerError(
        new Error("네이버 지도 API 키가 서버에 설정되어 있지 않습니다."),
        "api.gc",
      );
      res.status(500).json(INTERNAL_ERROR);
      return;
    }

    const { coords, output = "json", orders = "admcode" } = req.query;
    if (!coords) {
      res.status(400).json({ error: "coords 파라미터가 필요합니다." });
      return;
    }

    const targetUrl = new URL(
      "https://naveropenapi.apigw.ntruss.com/map-reversegeocode/v2/gc",
    );
    targetUrl.searchParams.set("coords", String(coords));
    targetUrl.searchParams.set("output", String(output));
    targetUrl.searchParams.set("orders", String(orders));

    const response = await fetch(targetUrl.toString(), {
      headers: {
        "X-NCP-APIGW-API-KEY-ID": clientId,
        "X-NCP-APIGW-API-KEY": clientSecret,
      },
    });

    if (response.status >= 500) {
      throw new Error(`네이버 역지오코딩 요청 실패: HTTP ${response.status}`);
    }
    const data = await response.json();
    res.status(response.status).json(data);
  } catch (err) {
    reportServerError(err, "api.gc");
    res.status(500).json(INTERNAL_ERROR);
  }
});

app.get("/api/weather/current", async (_req, res) => {
  try {
    const data = await getLatestWeather();
    res.json(data);
  } catch (err) {
    reportServerError(err, "api.weather.current");
    res.status(500).json(INTERNAL_ERROR);
  }
});

app.get("/api/weather/sido-stats", async (_req, res) => {
  try {
    const data = await getSidoStats();
    res.json(data);
  } catch (err) {
    reportServerError(err, "api.weather.sido-stats");
    res.status(500).json(INTERNAL_ERROR);
  }
});

// 지난 기록이라 매시간 한 번만 바뀐다. CDN 캐시로 DB 조회를 줄인다.
app.get("/api/weather/surprise-rain", async (_req, res) => {
  try {
    const data = await getSurpriseRain();
    res.set(
      "Cache-Control",
      "public, max-age=300, s-maxage=600, stale-while-revalidate=3000",
    );
    res.json(data);
  } catch (err) {
    reportServerError(err, "api.weather.surprise-rain");
    res.status(500).json(INTERNAL_ERROR);
  }
});

// 관측이 매시간 한 번 더해진다. 아니 땐 비와 같은 CDN 캐시를 쓴다.
app.get("/api/weather/rainfall-total", async (_req, res) => {
  try {
    const data = await getRainfallTotal();
    res.set(
      "Cache-Control",
      "public, max-age=300, s-maxage=600, stale-while-revalidate=3000",
    );
    res.json(data);
  } catch (err) {
    reportServerError(err, "api.weather.rainfall-total");
    res.status(500).json(INTERNAL_ERROR);
  }
});

if (process.argv[1]?.endsWith("api.ts")) {
  app.listen(PORT, () => {
    console.log(`=============================================`);
    console.log(`🌐 [API Server] 날씨 API 서버 시작! http://localhost:${PORT}`);
    console.log(`=============================================`);
  });
}
