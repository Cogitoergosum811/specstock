import type { ChartRow, RealtimeQuote } from "../types";

const sourceName = "네이버 금융";

function numeric(value: unknown) {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return 0;
  return Number(value.replace(/,/g, "")) || 0;
}

function formatDateForApi(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

function formatDateLabel(rawDate: string) {
  if (rawDate.length !== 8) return rawDate;
  return `${rawDate.slice(4, 6)}/${rawDate.slice(6, 8)}`;
}

function formatIsoDate(rawDate: string) {
  if (rawDate.length !== 8) return rawDate;
  return `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
}

function createEndpoint(path: string, params?: Record<string, string>) {
  const query = params ? `?${new URLSearchParams(params).toString()}` : "";

  if (import.meta.env.DEV) {
    if (path.startsWith("chart")) {
      return `/naver-chart/siseJson.naver${query}`;
    }

    if (path.startsWith("index")) {
      const symbol = path.split("/")[1];
      return `/naver-realtime/domestic/index/${symbol}`;
    }

    const symbols = path.split("/")[1];
    return `/naver-realtime/domestic/stock/${symbols}`;
  }

  return `/api/naver-finance?kind=${path}${query ? `&${query.slice(1)}` : ""}`;
}

export function getChartDateRange() {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - 45);

  return {
    startTime: formatDateForApi(start),
    endTime: formatDateForApi(end),
  };
}

export async function fetchRealtimeQuotes(symbols: string[]): Promise<RealtimeQuote[]> {
  const response = await fetch(createEndpoint(`realtime/${symbols.join(",")}`));
  if (!response.ok) {
    throw new Error(`시세 응답 오류: ${response.status}`);
  }

  const payload = await response.json();
  return (payload.datas ?? []).map((item: Record<string, unknown>) => ({
    symbol: String(item.itemCode ?? item.symbolCode ?? ""),
    name: String(item.stockName ?? ""),
    closePrice: numeric(item.closePriceRaw ?? item.closePrice),
    changePrice: numeric(item.compareToPreviousClosePriceRaw ?? item.compareToPreviousClosePrice),
    changeRate: numeric(item.fluctuationsRatioRaw ?? item.fluctuationsRatio),
    volume: numeric(item.accumulatedTradingVolumeRaw ?? item.accumulatedTradingVolume),
    marketCap: String(item.marketValueFull ?? ""),
    marketStatus: String(item.marketStatus ?? ""),
    tradedAt: String(item.localTradedAt ?? payload.time ?? ""),
  }));
}

export async function fetchMarketIndex(symbol = "KOSPI") {
  const response = await fetch(createEndpoint(`index/${symbol}`));
  if (!response.ok) {
    throw new Error(`시장 지수 응답 오류: ${response.status}`);
  }

  const payload = await response.json();
  const item = payload.datas?.[0] ?? {};

  return {
    name: String(item.stockName ?? "코스피"),
    changeRate: numeric(item.fluctuationsRatioRaw ?? item.fluctuationsRatio),
  };
}

export async function fetchDailyChart(symbol: string): Promise<ChartRow[]> {
  const range = getChartDateRange();
  const response = await fetch(
    createEndpoint("chart", {
      symbol,
      requestType: "1",
      startTime: range.startTime,
      endTime: range.endTime,
      timeframe: "day",
    }),
  );

  if (!response.ok) {
    throw new Error(`차트 응답 오류: ${response.status}`);
  }

  const text = await response.text();
  const rows = [...text.matchAll(/\["(\d{8})",\s*[-\d.]+,\s*[-\d.]+,\s*[-\d.]+,\s*([-\d.]+),\s*(\d+)/g)];

  return rows.slice(-30).map((match) => ({
    date: formatDateLabel(match[1]),
    rawDate: match[1],
    isoDate: formatIsoDate(match[1]),
    close: Number(match[2]),
    volume: Number(match[3]),
  }));
}

export { sourceName };
