const NAVER_MARKET_BASE = "https://m.stock.naver.com/api/stocks/marketValue";
const PAGE_SIZE = 100;
const MARKETS = ["KOSPI", "KOSDAQ"];
const CACHE_TTL_MS = 10 * 60 * 1000;
const SOURCE = "네이버 증권 상장 종목 목록";

let cache = {
  expiresAt: 0,
  items: [],
};

function normalizeSearchText(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[()]/g, "");
}

function createStockMeta(item, market) {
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

async function fetchMarketPage(market, page) {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  const upstream = await fetch(`${NAVER_MARKET_BASE}/${market}?${params.toString()}`, {
    headers: {
      Referer: "https://m.stock.naver.com/",
      "User-Agent": "Stock Event Lens educational app",
    },
  });

  if (!upstream.ok) {
    throw new Error(`${market} 종목 목록 응답 오류: ${upstream.status}`);
  }

  return upstream.json();
}

async function loadMarketStocks(market) {
  const firstPage = await fetchMarketPage(market, 1);
  const totalPages = Math.max(1, Math.ceil((firstPage.totalCount ?? 0) / PAGE_SIZE));
  const restPages = Array.from({ length: totalPages - 1 }, (_, index) => index + 2);
  const restPayloads = await Promise.all(restPages.map((page) => fetchMarketPage(market, page)));

  return [firstPage, ...restPayloads]
    .flatMap((payload) => payload.stocks ?? [])
    .map((item) => createStockMeta(item, market))
    .filter(Boolean);
}

async function loadStockUniverse() {
  if (cache.expiresAt > Date.now() && cache.items.length > 0) {
    return cache.items;
  }

  const groups = await Promise.all(MARKETS.map(loadMarketStocks));
  const seen = new Set();
  const items = groups.flat().filter((stock) => {
    if (seen.has(stock.ticker)) return false;
    seen.add(stock.ticker);
    return true;
  });

  cache = {
    expiresAt: Date.now() + CACHE_TTL_MS,
    items,
  };

  return items;
}

function rankStock(stock, keyword, normalizedKeyword) {
  const normalizedName = normalizeSearchText(stock.name);

  if (stock.ticker === keyword) return 0;
  if (normalizedName === normalizedKeyword) return 1;
  if (stock.ticker.startsWith(keyword)) return 2;
  if (normalizedName.startsWith(normalizedKeyword)) return 3;
  return 4;
}

function filterStocks(stocks, keyword) {
  const normalizedKeyword = normalizeSearchText(keyword);
  return stocks
    .filter((stock) => normalizeSearchText(stock.name).includes(normalizedKeyword) || stock.ticker.includes(keyword))
    .sort((a, b) => {
      const rankDiff = rankStock(a, keyword, normalizedKeyword) - rankStock(b, keyword, normalizedKeyword);
      if (rankDiff !== 0) return rankDiff;
      return a.name.localeCompare(b.name, "ko-KR");
    });
}

export default async function handler(request, response) {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const query = url.searchParams.get("query")?.trim() ?? "";

  if (!query) {
    response.status(200).json({
      items: [],
      totalMatches: 0,
      source: SOURCE,
    });
    return;
  }

  try {
    const stocks = await loadStockUniverse();
    const matches = filterStocks(stocks, query);

    response.status(200).json({
      items: matches.slice(0, 60),
      totalMatches: matches.length,
      source: SOURCE,
    });
  } catch (error) {
    response.status(500).json({ error: String(error) });
  }
}
