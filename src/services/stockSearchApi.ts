import type { StockMeta } from "../types";

type MarketCategory = "KOSPI" | "KOSDAQ";

interface MarketStockPayload {
  stocks?: MarketStockItem[];
  totalCount?: number;
}

interface MarketStockItem {
  itemCode?: string;
  stockName?: string;
  stockEndType?: string;
  marketValueHangeul?: string;
  stockExchangeType?: {
    nameKor?: string;
    nameEng?: string;
  };
}

export interface StockSearchResult {
  items: StockMeta[];
  totalMatches: number;
  source: string;
}

const searchPageSize = 100;
const markets: MarketCategory[] = ["KOSPI", "KOSDAQ"];
const source = "네이버 증권 상장 종목 목록";

let stockUniverseCache: Promise<StockMeta[]> | null = null;

function normalizeSearchText(value: string) {
  return value.toLowerCase().replace(/\s+/g, "").replace(/[()]/g, "");
}

function createMarketEndpoint(market: MarketCategory, page: number) {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(searchPageSize),
  });

  return `/naver-market/api/stocks/marketValue/${market}?${params.toString()}`;
}

function createStockMeta(item: MarketStockItem, market: MarketCategory): StockMeta | null {
  const ticker = String(item.itemCode ?? "");
  const name = String(item.stockName ?? "").trim();
  const exchangeName = item.stockExchangeType?.nameKor ?? (market === "KOSPI" ? "코스피" : "코스닥");

  if (!name || !/^\d{6}$/.test(ticker) || item.stockEndType !== "stock") {
    return null;
  }

  return {
    id: `domestic-${ticker}`,
    name,
    ticker,
    sector: `${exchangeName} 상장 종목`,
    marketCap: item.marketValueHangeul,
    competitors: [],
    description: `${exchangeName}에 상장된 ${name}입니다. 시세, 차트, 이벤트 후보는 실제 네이버 금융 응답으로 조회합니다.`,
  };
}

async function fetchMarketPage(market: MarketCategory, page: number): Promise<MarketStockPayload> {
  const response = await fetch(createMarketEndpoint(market, page));
  if (!response.ok) {
    throw new Error(`${market} 종목 목록 응답 오류: ${response.status}`);
  }

  return response.json();
}

async function loadMarketStocks(market: MarketCategory) {
  const firstPage = await fetchMarketPage(market, 1);
  const totalPages = Math.max(1, Math.ceil((firstPage.totalCount ?? 0) / searchPageSize));
  const restPages = Array.from({ length: totalPages - 1 }, (_, index) => index + 2);
  const restPayloads = await Promise.all(restPages.map((page) => fetchMarketPage(market, page)));

  return [firstPage, ...restPayloads]
    .flatMap((payload) => payload.stocks ?? [])
    .map((item) => createStockMeta(item, market))
    .filter(Boolean) as StockMeta[];
}

async function loadStockUniverse() {
  if (!stockUniverseCache) {
    stockUniverseCache = Promise.all(markets.map(loadMarketStocks)).then((groups) => {
      const seen = new Set<string>();
      return groups.flat().filter((stock) => {
        if (seen.has(stock.ticker)) return false;
        seen.add(stock.ticker);
        return true;
      });
    });
  }

  return stockUniverseCache;
}

function rankStock(stock: StockMeta, keyword: string, normalizedKeyword: string) {
  const normalizedName = normalizeSearchText(stock.name);
  const ticker = stock.ticker;

  if (ticker === keyword) return 0;
  if (normalizedName === normalizedKeyword) return 1;
  if (ticker.startsWith(keyword)) return 2;
  if (normalizedName.startsWith(normalizedKeyword)) return 3;
  return 4;
}

function filterStocks(stocks: StockMeta[], keyword: string): StockSearchResult {
  const normalizedKeyword = normalizeSearchText(keyword);
  const matches = stocks
    .filter((stock) => {
      const normalizedName = normalizeSearchText(stock.name);
      return normalizedName.includes(normalizedKeyword) || stock.ticker.includes(keyword);
    })
    .sort((a, b) => {
      const rankDiff = rankStock(a, keyword, normalizedKeyword) - rankStock(b, keyword, normalizedKeyword);
      if (rankDiff !== 0) return rankDiff;
      return a.name.localeCompare(b.name, "ko-KR");
    });

  return {
    items: matches.slice(0, 60),
    totalMatches: matches.length,
    source,
  };
}

export async function searchStocks(keyword: string): Promise<StockSearchResult> {
  const trimmedKeyword = keyword.trim();
  if (!trimmedKeyword) {
    return {
      items: [],
      totalMatches: 0,
      source,
    };
  }

  if (!import.meta.env.DEV) {
    const response = await fetch(`/api/stock-search?query=${encodeURIComponent(trimmedKeyword)}`);
    if (!response.ok) {
      throw new Error(`종목 검색 응답 오류: ${response.status}`);
    }

    return response.json();
  }

  const stocks = await loadStockUniverse();
  return filterStocks(stocks, trimmedKeyword);
}
