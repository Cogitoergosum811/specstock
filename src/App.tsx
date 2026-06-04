import { useEffect, useMemo, useState } from "react";
import { stockUniverse } from "./data/stockUniverse";
import {
  fetchDailyChart,
  fetchMarketIndex,
  fetchRealtimeQuotes,
  sourceName,
} from "./services/financeApi";
import { extractNewsKeywords, fetchRelatedNews } from "./services/newsApi";
import { searchStocks } from "./services/stockSearchApi";
import type {
  AlertItem,
  ChartRow,
  CompetitorMovement,
  DailyReport,
  FactorCandidate,
  MarketIndex,
  PriceEvent,
  PricePoint,
  RealtimeQuote,
  StockMeta,
  StockRecord,
  StockSnapshot,
} from "./types";

const refreshSeconds = 30;

function formatWon(value: number) {
  return `${value.toLocaleString("ko-KR")}원`;
}

function formatNumber(value: number) {
  return value.toLocaleString("ko-KR");
}

function formatPercent(value: number, signed = true) {
  const prefix = signed && value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(2)}%`;
}

function formatVolumeChange(value: number) {
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(0)}%`;
}

function getNowLabel() {
  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date());
}

function formatSourceTime(value: string) {
  if (!value) return getNowLabel();

  const date = new Date(value);
  if (!Number.isNaN(date.getTime())) {
    return new Intl.DateTimeFormat("ko-KR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }

  return value;
}

function formatMarketStatus(value: string) {
  const statusMap: Record<string, string> = {
    OPEN: "장중",
    CLOSE: "장 종료",
    PRE_OPEN: "장 시작 전",
    AFTER_MARKET: "시간외 거래",
  };

  return statusMap[value] ?? (value || "확인 필요");
}

function getTone(value: number) {
  if (value > 0) return "positive";
  if (value < 0) return "negative";
  return "neutral";
}

function getSeverityClass(level: string) {
  if (level === "높음") return "severityHigh";
  if (level === "중간") return "severityMedium";
  return "severityLow";
}

function getSeverity(priceChangeRate: number, volumeChangeRate: number) {
  const move = Math.abs(priceChangeRate);
  if (move >= 5 || volumeChangeRate >= 90) return "높음";
  if (move >= 2 || volumeChangeRate >= 35) return "중간";
  return "낮음";
}

function getEventType(priceChangeRate: number, volumeChangeRate: number) {
  if (volumeChangeRate >= 35 && Math.abs(priceChangeRate) < 2) return "거래량 급증";
  return priceChangeRate >= 0 ? "급등" : "급락";
}

function getPriceChange(current: number, previous: number) {
  if (!previous) return 0;
  return Number((((current - previous) / previous) * 100).toFixed(2));
}

function getVolumeChange(current: number, previous: number) {
  if (!previous) return 0;
  return Number((((current - previous) / previous) * 100).toFixed(0));
}

function createSnapshot(meta: StockMeta, quote: RealtimeQuote | undefined, chart: ChartRow[]): StockSnapshot {
  const last = chart[chart.length - 1];
  const previous = chart[chart.length - 2];
  const currentPrice = quote?.closePrice || last?.close || 0;
  const volume = quote?.volume || last?.volume || 0;
  const changeRate =
    typeof quote?.changeRate === "number" ? quote.changeRate : getPriceChange(last?.close ?? 0, previous?.close ?? 0);

  return {
    currentPrice,
    changeRate,
    volume,
    updatedAt: formatSourceTime(quote?.tradedAt ?? ""),
    source: sourceName,
    marketStatus: formatMarketStatus(quote?.marketStatus || ""),
    previousCloseChange: quote?.changePrice,
  };
}

function createPricePoints(chart: ChartRow[], events: PriceEvent[]): PricePoint[] {
  const eventIds = new Set(events.map((event) => event.id));

  return chart.map((row, index) => {
    const previous = chart[index - 1];
    const eventId = `event-${row.rawDate}`;

    return {
      date: row.date,
      price: row.close,
      changeRate: previous ? getPriceChange(row.close, previous.close) : 0,
      volume: row.volume,
      isEvent: eventIds.has(eventId),
      eventId: eventIds.has(eventId) ? eventId : undefined,
    };
  });
}

function createFactorCandidates(
  priceChangeRate: number,
  volumeChangeRate: number,
  marketIndex: MarketIndex,
  sectorChangeRate: number,
  competitors: CompetitorMovement[],
): FactorCandidate[] {
  const factors: FactorCandidate[] = [
    {
      title: "실제 가격 변동 확대",
      confidence: Math.abs(priceChangeRate) >= 7 ? "높음" : "중간",
      evidence: `해당 거래일의 종가 변화율이 ${formatPercent(priceChangeRate)}로 계산되었습니다.`,
    },
  ];

  if (Math.abs(volumeChangeRate) >= 30) {
    factors.push({
      title: "실제 거래량 변화 확대",
      confidence: volumeChangeRate >= 80 ? "높음" : "중간",
      evidence: `직전 거래일 대비 거래량 변화율이 ${formatVolumeChange(volumeChangeRate)}로 계산되었습니다.`,
    });
  }

  factors.push({
    title: "시장 지수와의 동시 관찰",
    confidence: "낮음",
    evidence: `${marketIndex.name} 등락률은 ${formatPercent(
      marketIndex.changeRate,
    )}입니다. 방향성 비교용 참고 신호로만 표시합니다.`,
  });

  if (competitors.length > 0) {
    factors.push({
      title: "동종 후보 종목 흐름 비교",
      confidence: "낮음",
      evidence: `동종 후보 평균 등락률은 ${formatPercent(
        sectorChangeRate,
      )}입니다. 선택 종목과의 상대 움직임을 보기 위한 비교값입니다.`,
    });
  }

  return factors;
}

function createEvents(
  chart: ChartRow[],
  marketIndex: MarketIndex,
  sectorName: string,
  competitors: CompetitorMovement[],
): PriceEvent[] {
  const sectorChangeRate =
    competitors.length > 0
      ? Number((competitors.reduce((sum, item) => sum + item.changeRate, 0) / competitors.length).toFixed(2))
      : 0;

  const candidates = chart
    .map((row, index) => {
      const previous = chart[index - 1];
      if (!previous) return null;

      const priceChangeRate = getPriceChange(row.close, previous.close);
      const volumeChangeRate = getVolumeChange(row.volume, previous.volume);

      return {
        row,
        priceChangeRate,
        volumeChangeRate,
        score: Math.abs(priceChangeRate) * 16 + Math.min(Math.max(0, volumeChangeRate), 180) * 0.7,
      };
    })
    .filter(Boolean) as Array<{
    row: ChartRow;
    priceChangeRate: number;
    volumeChangeRate: number;
    score: number;
  }>;

  const significant = candidates.filter(
    (candidate) => Math.abs(candidate.priceChangeRate) >= 1.5 || candidate.volumeChangeRate >= 25,
  );
  const selectedCandidates = (significant.length > 0 ? significant : [...candidates].sort((a, b) => b.score - a.score))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .sort((a, b) => a.row.rawDate.localeCompare(b.row.rawDate));

  return selectedCandidates.map((candidate) => ({
    id: `event-${candidate.row.rawDate}`,
    date: candidate.row.isoDate,
    eventType: getEventType(candidate.priceChangeRate, candidate.volumeChangeRate),
    priceChangeRate: candidate.priceChangeRate,
    volumeChangeRate: candidate.volumeChangeRate,
    severity: getSeverity(candidate.priceChangeRate, candidate.volumeChangeRate),
    relatedNews: [],
    relatedDisclosures: [],
    relatedSocialTrends: [],
    marketIndex,
    sector: {
      name: `${sectorName} 동종 후보 평균`,
      changeRate: sectorChangeRate,
    },
    competitors,
    factorCandidates: createFactorCandidates(
      candidate.priceChangeRate,
      candidate.volumeChangeRate,
      marketIndex,
      sectorChangeRate,
      competitors,
    ),
  }));
}

function createAlerts(events: PriceEvent[]): AlertItem[] {
  const alerts: AlertItem[] = [];
  const newsCount = events.reduce((sum, event) => sum + event.relatedNews.length, 0);

  const largestMove = [...events].sort((a, b) => Math.abs(b.priceChangeRate) - Math.abs(a.priceChangeRate))[0];
  if (largestMove) {
    alerts.push({
      title: "실제 시세 급등락 감지",
      body: `${largestMove.date}에 종가 기준 ${formatPercent(
        largestMove.priceChangeRate,
      )} 변동이 계산되었습니다.`,
      level: largestMove.severity,
    });
  }

  const volumeEvent = [...events].sort((a, b) => b.volumeChangeRate - a.volumeChangeRate)[0];
  if (volumeEvent && volumeEvent.volumeChangeRate > 0) {
    alerts.push({
      title: "실제 거래량 변화 감지",
      body: `${volumeEvent.date}에 직전 거래일 대비 거래량 변화율 ${formatVolumeChange(
        volumeEvent.volumeChangeRate,
      )}가 관찰되었습니다.`,
      level: volumeEvent.volumeChangeRate >= 80 ? "높음" : "중간",
    });
  }

  if (newsCount > 0) {
    alerts.push({
      title: "관련 뉴스 후보 연결",
      body: `선택 가능한 이벤트 주변에서 실제 뉴스 후보 ${newsCount}건이 연결되었습니다.`,
      level: "중간",
    });
  } else {
    alerts.push({
      title: "뉴스 후보 확인 필요",
      body: "선택 이벤트 주변의 뉴스 후보를 찾지 못했습니다. 시세와 시장 비교 정보는 계속 표시됩니다.",
      level: "낮음",
    });
  }

  return alerts;
}

function createReport(meta: StockMeta, snapshot: StockSnapshot, chart: ChartRow[], events: PriceEvent[]): DailyReport {
  const first = chart[0];
  const last = chart[chart.length - 1];
  const totalChange = first && last ? getPriceChange(last.close, first.close) : 0;
  const avgVolume =
    chart.length > 0 ? Math.round(chart.reduce((sum, row) => sum + row.volume, 0) / chart.length) : snapshot.volume;
  const latestEvent = events[events.length - 1];

  return {
    title: "오늘의 종목 리포트",
    priceMovement: `${meta.name}의 최근 차트 기준 누적 변동률은 ${formatPercent(
      totalChange,
    )}입니다. 현재가는 ${formatWon(snapshot.currentPrice)}으로 표시됩니다.`,
    volumeChange: `최근 차트 평균 거래량은 약 ${formatNumber(avgVolume)}주이며, 현재 표시 거래량은 ${formatNumber(
      snapshot.volume,
    )}주입니다.`,
    newsSummary: latestEvent?.relatedNews.length
      ? `가장 최근 선택 후보 이벤트 주변에 실제 뉴스 후보 ${latestEvent.relatedNews.length}건이 연결되었습니다. 기사 제목과 출처를 확인해 관련 가능성을 검토할 수 있습니다.`
      : "선택 후보 이벤트 주변에서 연결된 뉴스 후보가 아직 없습니다.",
    disclosureStatus: "공시 데이터는 현재 생성하지 않습니다. DART 등 공식 공시 API 연결 후 실제 공시만 표시할 수 있습니다.",
    marketSectorSummary: latestEvent
      ? `${latestEvent.marketIndex.name}는 ${formatPercent(
          latestEvent.marketIndex.changeRate,
        )}, 동종 후보 평균은 ${formatPercent(latestEvent.sector.changeRate)}로 비교됩니다.`
      : "시장·업종 비교값을 불러오는 중입니다.",
    possibleFactors: latestEvent
      ? latestEvent.factorCandidates.map((factor) => factor.title)
      : ["실제 시세 데이터 수집 중"],
  };
}

function getMarketIndexSymbol(meta: StockMeta) {
  return meta.sector.includes("코스닥") || meta.sector.includes("KOSDAQ") ? "KOSDAQ" : "KOSPI";
}

async function buildStockRecord(meta: StockMeta): Promise<StockRecord> {
  const symbols = Array.from(new Set([meta.ticker, ...meta.competitors]));
  const [quotes, chart, marketIndex] = await Promise.all([
    fetchRealtimeQuotes(symbols),
    fetchDailyChart(meta.ticker),
    fetchMarketIndex(getMarketIndexSymbol(meta)),
  ]);
  const mainQuote = quotes.find((quote) => quote.symbol === meta.ticker);
  const competitorMovements = meta.competitors
    .map((symbol) => quotes.find((quote) => quote.symbol === symbol))
    .filter(Boolean)
    .map((quote) => ({
      name: quote!.name || quote!.symbol,
      changeRate: quote!.changeRate,
    }));
  const snapshot = createSnapshot(meta, mainQuote, chart);
  const company = {
    ...meta,
    marketCap: mainQuote?.marketCap ? `${mainQuote.marketCap}원` : "시가총액 확인 필요",
  };
  const baseEvents = createEvents(chart, marketIndex, meta.sector, competitorMovements);
  const events = await Promise.all(
    baseEvents.map(async (event) => {
      try {
        const relatedNews = await fetchRelatedNews(meta.name, event.date, event.eventType);
        const relatedSocialTrends = extractNewsKeywords(relatedNews, meta.name);
        const newsFactor: FactorCandidate | null =
          relatedNews.length > 0
            ? {
                title: "이벤트 주변 실제 뉴스 후보",
                confidence: "중간",
                evidence: `선택 날짜 전후에 ${meta.name} 관련 뉴스 후보 ${relatedNews.length}건이 검색되었습니다.`,
              }
            : null;

        return {
          ...event,
          relatedNews,
          relatedSocialTrends,
          factorCandidates: newsFactor ? [newsFactor, ...event.factorCandidates] : event.factorCandidates,
        };
      } catch {
        return event;
      }
    }),
  );

  return {
    company,
    snapshot,
    pricePoints: createPricePoints(chart, events),
    events,
    alerts: createAlerts(events),
    report: createReport(meta, snapshot, chart, events),
    marketIndex,
    dataNotice:
      "현재 시세, 차트, 시장 지수, 동종 후보 흐름, 이벤트 주변 뉴스 후보를 실제 외부 응답으로 연결합니다. 단일 원인으로 단정하지 않고 역추적 단서로만 표시합니다.",
  };
}

function App() {
  const [selectedMeta, setSelectedMeta] = useState<StockMeta>(stockUniverse[0]);
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<StockMeta[]>([]);
  const [searchResultCount, setSearchResultCount] = useState(0);
  const [isSearchingStocks, setIsSearchingStocks] = useState(false);
  const [searchMessage, setSearchMessage] = useState("");
  const [stockRecord, setStockRecord] = useState<StockRecord | null>(null);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [activePanel, setActivePanel] = useState<"none" | "event" | "alerts" | "report" | "graph">("none");
  const [secondsLeft, setSecondsLeft] = useState(refreshSeconds);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [lastFetchedAt, setLastFetchedAt] = useState("");

  const selectedEvent = useMemo(() => {
    if (!stockRecord) return null;
    if (!selectedEventId) return null;
    return stockRecord.events.find((event) => event.id === selectedEventId) ?? null;
  }, [selectedEventId, stockRecord]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setIsLoading(true);
      setErrorMessage("");

      try {
        const nextRecord = await buildStockRecord(selectedMeta);
        if (cancelled) return;

        setStockRecord(nextRecord);
        setSelectedEventId("");
        setActivePanel("none");
        setLastFetchedAt(getNowLabel());
      } catch (error) {
        if (cancelled) return;
        setErrorMessage(`실제 시세 데이터를 불러오지 못했습니다. ${String(error)}`);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [refreshKey, selectedMeta]);

  useEffect(() => {
    const countdownId = window.setInterval(() => {
      setSecondsLeft((current) => (current <= 1 ? refreshSeconds : current - 1));
    }, 1000);

    const refreshId = window.setInterval(() => {
      setRefreshKey((current) => current + 1);
    }, refreshSeconds * 1000);

    return () => {
      window.clearInterval(countdownId);
      window.clearInterval(refreshId);
    };
  }, []);

  function selectStock(stock: StockMeta) {
    const isSameStock = stock.ticker === selectedMeta.ticker;

    setSelectedMeta(stock);
    setQuery(stock.name);
    setSearchResults([]);
    setSearchResultCount(0);
    setSearchMessage("");
    if (isSameStock) {
      setRefreshKey((current) => current + 1);
    } else {
      setStockRecord(null);
    }
    setSelectedEventId("");
    setSecondsLeft(refreshSeconds);
    setActivePanel("none");
  }

  async function handleSearch() {
    const keyword = query.trim();
    if (!keyword) return;

    setIsSearchingStocks(true);
    setSearchMessage("");
    setSearchResults([]);

    try {
      const result = await searchStocks(keyword);
      setSearchResults(result.items);
      setSearchResultCount(result.totalMatches);
      setSearchMessage(
        result.totalMatches > 0
          ? `${result.source}에서 ${result.totalMatches}개 종목을 찾았습니다.`
          : "실제 상장 종목 목록에서 검색 결과가 없습니다.",
      );
    } catch (error) {
      setSearchMessage(`종목 검색 데이터를 불러오지 못했습니다. ${String(error)}`);
    } finally {
      setIsSearchingStocks(false);
    }
  }

  function refreshRealData() {
    setSecondsLeft(refreshSeconds);
    setRefreshKey((current) => current + 1);
  }

  return (
    <main className="appShell">
      <section className="heroSection">
        <div className="heroText">
          <p className="eyebrow">실제 시세 모니터링</p>
          <h1>Stock Event Lens</h1>
          <p className="subtitle">
            주가 변동과 관련 가능성이 있는 사건을 연결해 보여주는 모니터링 도구
          </p>
          <details className="noticeDetails">
            <summary>투자 유의 안내</summary>
            <p>
              이 서비스는 투자 판단을 대신하지 않으며, 주가 변동과 관련 가능성이 있는 정보를
              요약해 보여주는 참고용 도구입니다.
            </p>
          </details>
        </div>
        <div className="heroStatus" aria-label="실제 데이터 갱신 상태">
          <span className="liveDot" aria-hidden="true" />
          <div>
            <strong>30초마다 실제 시세를 다시 조회합니다.</strong>
            <span>다음 조회까지 {secondsLeft}초</span>
          </div>
        </div>
      </section>

      <section className="selectorBand" aria-label="종목 검색">
        <div className="searchArea">
          <div className="searchBox">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleSearch();
              }}
              placeholder="종목명 또는 코드 검색. 예: 삼성, 005930"
              aria-label="종목명 또는 종목코드 검색"
            />
            <button type="button" onClick={() => void handleSearch()} disabled={isSearchingStocks}>
              {isSearchingStocks ? "검색중" : "조회"}
            </button>
          </div>

          {searchMessage || searchResults.length > 0 || isSearchingStocks ? (
            <div className="searchResults" aria-live="polite">
              <div className="searchResultMeta">
                <span>{isSearchingStocks ? "상장 종목 목록을 읽는 중입니다." : searchMessage}</span>
                {searchResultCount > searchResults.length ? (
                  <em>상위 {searchResults.length}개 표시</em>
                ) : null}
              </div>

              {searchResults.length > 0 ? (
                <div className="resultList">
                  {searchResults.map((stock) => (
                    <button
                      key={stock.ticker}
                      type="button"
                      className={stock.ticker === selectedMeta.ticker ? "active" : ""}
                      onClick={() => selectStock(stock)}
                    >
                      <strong>{stock.name}</strong>
                      <span>
                        {stock.ticker} · {stock.sector}
                      </span>
                      {stock.marketCap ? <em>{stock.marketCap}</em> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="quickButtons" aria-label="빠른 종목 선택">
          {stockUniverse.map((stock) => (
            <button
              key={stock.id}
              type="button"
              className={stock.ticker === selectedMeta.ticker ? "active" : ""}
              aria-pressed={stock.ticker === selectedMeta.ticker}
              onClick={() => {
                selectStock(stock);
              }}
            >
              {stock.name}
            </button>
          ))}
        </div>
      </section>

      {errorMessage ? <StatusBanner tone="error" message={errorMessage} /> : null}
      {isLoading && !stockRecord ? <StatusBanner tone="info" message="실제 시세 데이터를 불러오는 중입니다." /> : null}

      {stockRecord ? (
        <>
          <div className="dataSourceBar">
            <span>{sourceName}</span>
            <span>{lastFetchedAt || "조회 중"}</span>
            <span>급등락 후보 {stockRecord.events.length}개 표시</span>
            <span>이벤트 클릭 시 뉴스 후보 연결</span>
          </div>

          <section className="primaryGrid">
            <CompanyCard stock={stockRecord} onRefresh={refreshRealData} isLoading={isLoading} />
            <PriceChart
              points={stockRecord.pricePoints}
              events={stockRecord.events}
              selectedEventId={selectedEvent?.id ?? ""}
              updatedAt={stockRecord.snapshot.updatedAt}
              onSelectEvent={(eventId) => {
                setSelectedEventId(eventId);
                setActivePanel("event");
              }}
            />
          </section>

          <section className="actionDock" aria-label="추가 기능">
            <button
              type="button"
              className={activePanel === "alerts" ? "active" : ""}
              onClick={() => setActivePanel(activePanel === "alerts" ? "none" : "alerts")}
            >
              알림
            </button>
            <button
              type="button"
              className={activePanel === "report" ? "active" : ""}
              onClick={() => setActivePanel(activePanel === "report" ? "none" : "report")}
            >
              오늘 리포트
            </button>
            <button
              type="button"
              className={activePanel === "graph" ? "active" : ""}
              onClick={() => setActivePanel(activePanel === "graph" ? "none" : "graph")}
              disabled={!selectedEvent}
              title={!selectedEvent ? "차트의 이벤트 포인트를 먼저 선택하세요" : "관계 그래프 보기"}
            >
              관계 그래프
            </button>
          </section>

          <section className="detailStage" aria-live="polite">
            {activePanel === "none" ? (
              <MinimalHint />
            ) : null}
            {activePanel === "event" && selectedEvent ? (
              <EventAnalysisPanel event={selectedEvent} dataNotice={stockRecord.dataNotice} />
            ) : null}
            {activePanel === "alerts" ? <AlertPanel alerts={stockRecord.alerts} /> : null}
            {activePanel === "report" ? (
              <DailyReportCard report={stockRecord.report} companyName={stockRecord.company.name} />
            ) : null}
            {activePanel === "graph" && selectedEvent ? (
              <OntologyGraph event={selectedEvent} report={stockRecord.report} alerts={stockRecord.alerts} />
            ) : null}
          </section>
        </>
      ) : null}
    </main>
  );
}

function StatusBanner({ tone, message }: { tone: "info" | "error"; message: string }) {
  return <div className={`statusBanner ${tone}`}>{message}</div>;
}

function CompanyCard({
  stock,
  onRefresh,
  isLoading,
}: {
  stock: StockRecord;
  onRefresh: () => void;
  isLoading: boolean;
}) {
  const tone = getTone(stock.snapshot.changeRate);
  const [showDetails, setShowDetails] = useState(false);

  return (
    <section className="panel companyCard" aria-label="기업 정보">
      <div className="panelHeader">
        <div>
          <p className="eyebrow">기업 정보</p>
          <h2>{stock.company.name}</h2>
        </div>
        <button
          type="button"
          className="iconButton"
          onClick={onRefresh}
          title="실제 시세 다시 조회"
          aria-label="실제 시세 다시 조회"
          disabled={isLoading}
        >
          ↻
        </button>
      </div>

      <div className="priceRow">
        <div>
          <span className="label">현재가</span>
          <strong>{formatWon(stock.snapshot.currentPrice)}</strong>
        </div>
        <span className={`changeBadge ${tone}`}>{formatPercent(stock.snapshot.changeRate)}</span>
      </div>

      <dl className="compactInfo">
        <div>
          <dt>종목코드</dt>
          <dd>{stock.company.ticker}</dd>
        </div>
        <div>
          <dt>거래량</dt>
          <dd>{formatNumber(stock.snapshot.volume)}주</dd>
        </div>
        <div>
          <dt>거래 상태</dt>
          <dd>{stock.snapshot.marketStatus}</dd>
        </div>
      </dl>

      <button type="button" className="textAction" onClick={() => setShowDetails((current) => !current)}>
        {showDetails ? "기업 상세 접기" : "기업 상세 보기"}
      </button>

      {showDetails ? (
        <>
          <dl className="infoGrid">
        <div>
          <dt>기업명</dt>
          <dd>{stock.company.name}</dd>
        </div>
        <div>
          <dt>종목코드</dt>
          <dd>{stock.company.ticker}</dd>
        </div>
        <div>
          <dt>전일 대비</dt>
          <dd className={tone}>{formatPercent(stock.snapshot.changeRate)}</dd>
        </div>
        <div>
          <dt>시가총액</dt>
          <dd>{stock.company.marketCap}</dd>
        </div>
        <div>
          <dt>거래량</dt>
          <dd>{formatNumber(stock.snapshot.volume)}주</dd>
        </div>
        <div>
          <dt>업종</dt>
          <dd>{stock.company.sector}</dd>
        </div>
        <div>
          <dt>거래 상태</dt>
          <dd>{stock.snapshot.marketStatus}</dd>
        </div>
        <div>
          <dt>데이터 출처</dt>
          <dd>{stock.snapshot.source}</dd>
        </div>
          </dl>

          <div className="descriptionBox">
        <span>기업 설명</span>
        <p>{stock.company.description}</p>
          </div>
        </>
      ) : null}
    </section>
  );
}

function MinimalHint() {
  return (
    <div className="minimalHint">
      <strong>차트의 표시된 지점을 눌러보세요.</strong>
      <span>알림, 리포트, 관계 그래프는 필요할 때만 아래 버튼으로 열 수 있습니다.</span>
    </div>
  );
}

function AlertPanel({ alerts }: { alerts: AlertItem[] }) {
  return (
    <section className="panel alertPanel" aria-label="알림">
      <div className="panelHeader">
        <div>
          <p className="eyebrow">변화 감지</p>
          <h2>알림</h2>
        </div>
      </div>

      <div className="alertList">
        {alerts.map((alert) => (
          <article key={alert.title} className={`alertCard ${getSeverityClass(alert.level)}`}>
            <div>
              <strong>{alert.title}</strong>
              <span>심각도 {alert.level}</span>
            </div>
            <p>{alert.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function PriceChart({
  points,
  events,
  selectedEventId,
  updatedAt,
  onSelectEvent,
}: {
  points: PricePoint[];
  events: PriceEvent[];
  selectedEventId: string;
  updatedAt: string;
  onSelectEvent: (eventId: string) => void;
}) {
  const width = 760;
  const height = 340;
  const padding = { top: 32, right: 28, bottom: 48, left: 64 };
  const prices = points.map((point) => point.price);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const pricePadding = Math.max(100, (maxPrice - minPrice) * 0.14);
  const lower = minPrice - pricePadding;
  const upper = maxPrice + pricePadding;

  const xForIndex = (index: number) => {
    const available = width - padding.left - padding.right;
    return padding.left + (available * index) / Math.max(1, points.length - 1);
  };

  const yForPrice = (price: number) => {
    const available = height - padding.top - padding.bottom;
    return padding.top + ((upper - price) / Math.max(1, upper - lower)) * available;
  };

  const path = points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${xForIndex(index)} ${yForPrice(point.price)}`)
    .join(" ");
  const areaPath = `${path} L ${xForIndex(points.length - 1)} ${height - padding.bottom} L ${padding.left} ${
    height - padding.bottom
  } Z`;
  const eventById = Object.fromEntries(events.map((event) => [event.id, event]));
  const yTicks = [upper, (upper + lower) / 2, lower];

  return (
    <section className="panel chartPanel" aria-label="최근 30일 주가 흐름">
      <div className="panelHeader chartHeader">
        <div>
          <p className="eyebrow">실제 차트 기반 이벤트 표시</p>
          <h2>최근 30일 주가 흐름</h2>
        </div>
        <div className="updateTime">
          <span>최근 업데이트 시각</span>
          <strong>{updatedAt}</strong>
        </div>
      </div>

      <div className="chartFrame">
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="최근 30일 주가와 이벤트 포인트">
          <defs>
            <linearGradient id="chartArea" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#3182f6" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#3182f6" stopOpacity="0" />
            </linearGradient>
          </defs>

          {yTicks.map((tick) => {
            const y = yForPrice(tick);
            return (
              <g key={tick}>
                <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} className="gridLine" />
                <text x={padding.left - 10} y={y + 4} textAnchor="end" className="axisLabel">
                  {Math.round(tick).toLocaleString("ko-KR")}
                </text>
              </g>
            );
          })}

          <path d={areaPath} fill="url(#chartArea)" />
          <path d={path} className="priceLine" />

          {points.map((point, index) => {
            if (!point.isEvent || !point.eventId) return null;

            const event = eventById[point.eventId];
            const selected = selectedEventId === point.eventId;
            const x = xForIndex(index);
            const y = yForPrice(point.price);

            return (
              <g
                key={point.eventId}
                className="eventPointGroup"
                role="button"
                tabIndex={0}
                aria-label={`${point.date} ${event?.eventType ?? "이벤트"} 선택`}
                onClick={() => onSelectEvent(point.eventId!)}
                onKeyDown={(keyboardEvent) => {
                  if (keyboardEvent.key === "Enter" || keyboardEvent.key === " ") {
                    keyboardEvent.preventDefault();
                    onSelectEvent(point.eventId!);
                  }
                }}
              >
                <circle
                  cx={x}
                  cy={y}
                  r={selected ? 14 : 11}
                  className={`eventPoint ${selected ? "selected" : ""} ${
                    event?.eventType === "급락" ? "down" : "up"
                  }`}
                />
                <circle cx={x} cy={y} r={selected ? 5 : 4} className="eventPointCore" />
                <title>
                  {point.date} {event?.eventType ?? "이벤트"} · 가격 {formatPercent(point.changeRate)}
                </title>
                {selected ? (
                  <text x={x} y={y - 22} textAnchor="middle" className="eventLabel">
                    {event?.eventType}
                  </text>
                ) : null}
              </g>
            );
          })}

          {points
            .filter((_, index) => index % 5 === 0 || index === points.length - 1)
            .map((point, index) => {
              const realIndex = points.findIndex((candidate) => candidate.date === point.date);
              return (
                <text
                  key={`${point.date}-${index}`}
                  x={xForIndex(realIndex)}
                  y={height - 18}
                  textAnchor="middle"
                  className="axisLabel"
                >
                  {point.date}
                </text>
              );
          })}
        </svg>
      </div>

      <div className="eventButtonList" aria-label="뉴스 추적 이벤트 후보">
        {events.map((event) => (
          <button
            key={event.id}
            type="button"
            className={selectedEventId === event.id ? "active" : ""}
            onClick={() => onSelectEvent(event.id)}
          >
            <span>{event.date}</span>
            <strong>{event.eventType}</strong>
            <em>{formatPercent(event.priceChangeRate)}</em>
          </button>
        ))}
      </div>
    </section>
  );
}

function EventAnalysisPanel({ event, dataNotice }: { event: PriceEvent; dataNotice: string }) {
  return (
    <section className="panel analysisPanel" aria-label="이벤트 분석">
      <div className="panelHeader">
        <div>
          <p className="eyebrow">선택 이벤트</p>
          <h2>이벤트 분석 패널</h2>
        </div>
        <span className={`severityPill ${getSeverityClass(event.severity)}`}>강도 {event.severity}</span>
      </div>

      <p className="cautionText">
        단일 원인으로 단정할 수는 없지만, 선택한 실제 시세 구간에서 다음 신호들이 함께 관찰되었습니다.
      </p>
      <p className="dataNotice">{dataNotice}</p>

      <div className="metricStrip">
        <Metric label="이벤트 날짜" value={event.date} />
        <Metric label="이벤트 유형" value={event.eventType} />
        <Metric label="가격 변화율" value={formatPercent(event.priceChangeRate)} tone={getTone(event.priceChangeRate)} />
        <Metric label="거래량 변화율" value={formatVolumeChange(event.volumeChangeRate)} tone="neutral" />
      </div>

      <div className="comparisonGrid">
        <ComparisonCard title="시장 비교" name={event.marketIndex.name} value={event.marketIndex.changeRate} />
        <ComparisonCard title="업종 비교" name={event.sector.name} value={event.sector.changeRate} />
        <article>
          <span>경쟁사 비교</span>
          <ul className="plainList">
            {event.competitors.map((competitor) => (
              <li key={competitor.name}>
                <strong>{competitor.name}</strong>
                <em className={getTone(competitor.changeRate)}>{formatPercent(competitor.changeRate)}</em>
              </li>
            ))}
          </ul>
        </article>
      </div>

      <SignalSection event={event} />
    </section>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "positive" | "negative" | "neutral";
}) {
  return (
    <div>
      <span>{label}</span>
      <strong className={tone}>{value}</strong>
    </div>
  );
}

function ComparisonCard({ title, name, value }: { title: string; name: string; value: number }) {
  return (
    <article>
      <span>{title}</span>
      <strong>{name}</strong>
      <em className={getTone(value)}>{formatPercent(value)}</em>
    </article>
  );
}

function SignalSection({ event }: { event: PriceEvent }) {
  return (
    <div className="signalGrid">
      <article>
        <h3>관련 뉴스</h3>
        {event.relatedNews.length > 0 ? (
          event.relatedNews.map((news) => (
            <div key={`${news.title}-${news.publishedAt}`} className="signalItem">
              {news.url ? (
                <a href={news.url} target="_blank" rel="noreferrer" className="newsLink">
                  {news.title}
                </a>
              ) : (
                <strong>{news.title}</strong>
              )}
              <span>
                {news.source} · {news.publishedAt} · 관련도 {news.relevanceScore}
              </span>
              <p>{news.summary}</p>
              <small>제목 감성 {news.sentiment}</small>
            </div>
          ))
        ) : (
          <p className="mutedText">선택 날짜 전후로 연결된 뉴스 후보를 찾지 못했습니다.</p>
        )}
      </article>

      <article>
        <h3>관련 공시</h3>
        <p className="mutedText">
          임의 공시는 표시하지 않습니다. DART 등 공식 공시 API가 연결되면 실제 공시만 표시합니다.
        </p>
      </article>

      <article>
        <h3>여론 키워드</h3>
        {event.relatedSocialTrends.length > 0 ? (
          <div className="keywordList">
            {event.relatedSocialTrends.map((trend) => (
              <span key={trend.keyword}>
                {trend.keyword} {trend.frequencyChange}건
              </span>
            ))}
          </div>
        ) : (
          <p className="mutedText">뉴스 제목에서 반복 키워드가 아직 충분히 잡히지 않았습니다.</p>
        )}
      </article>

      <article>
        <h3>관련 가능성이 높은 요인 후보</h3>
        {event.factorCandidates.map((factor) => (
          <div key={factor.title} className="factorItem">
            <div>
              <strong>{factor.title}</strong>
              <span>신뢰도 {factor.confidence}</span>
            </div>
            <p>{factor.evidence}</p>
          </div>
        ))}
      </article>
    </div>
  );
}

function OntologyGraph({
  event,
  report,
  alerts,
}: {
  event: PriceEvent;
  report: DailyReport;
  alerts: AlertItem[];
}) {
  const [activeNode, setActiveNode] = useState("주가 변동 이벤트");
  const nodes = [
    {
      key: "주가 변동 이벤트",
      label: "주가 변동 이벤트",
      x: 50,
      y: 50,
      center: true,
      description: `${event.date}의 ${event.eventType} 이벤트입니다. 가격 변화율 ${formatPercent(
        event.priceChangeRate,
      )}, 거래량 변화율 ${formatVolumeChange(event.volumeChangeRate)}가 실제 차트 데이터에서 계산되었습니다.`,
    },
    {
      key: "관련 뉴스",
      label: "관련 뉴스",
      x: 18,
      y: 16,
      description:
        event.relatedNews.length > 0
          ? event.relatedNews.map((news) => `${news.title} (${news.source})`).join(", ")
          : "선택 이벤트 주변에서 연결된 뉴스 후보가 없습니다.",
    },
    {
      key: "공시",
      label: "공시",
      x: 50,
      y: 12,
      description: "현재 임의 공시는 생성하지 않습니다. 공식 공시 API가 연결되면 실제 공시와 연결됩니다.",
    },
    {
      key: "여론 키워드",
      label: "여론 키워드",
      x: 82,
      y: 16,
      description:
        event.relatedSocialTrends.length > 0
          ? event.relatedSocialTrends.map((trend) => `${trend.keyword} ${trend.frequencyChange}건`).join(", ")
          : "뉴스 제목 기반 반복 키워드가 아직 충분하지 않습니다.",
    },
    {
      key: "시장 지수",
      label: "시장 지수",
      x: 14,
      y: 52,
      description: `${event.marketIndex.name} 흐름은 ${formatPercent(event.marketIndex.changeRate)}로 표시됩니다.`,
    },
    {
      key: "업종 흐름",
      label: "업종 흐름",
      x: 86,
      y: 52,
      description: `${event.sector.name} 흐름은 ${formatPercent(event.sector.changeRate)}로 계산되었습니다.`,
    },
    {
      key: "경쟁사 흐름",
      label: "경쟁사 흐름",
      x: 22,
      y: 86,
      description: event.competitors
        .map((competitor) => `${competitor.name} ${formatPercent(competitor.changeRate)}`)
        .join(", "),
    },
    {
      key: "요약 리포트",
      label: "요약 리포트",
      x: 50,
      y: 90,
      description: report.possibleFactors.join(", "),
    },
    {
      key: "알림",
      label: "알림",
      x: 78,
      y: 86,
      description: alerts.map((alert) => alert.title).join(", "),
    },
  ];
  const center = nodes[0];
  const activeDescription =
    nodes.find((node) => node.key === activeNode)?.description ?? "선택한 노드의 설명이 표시됩니다.";

  return (
    <section className="panel graphPanel" aria-label="온톨로지형 관계 그래프">
      <div className="panelHeader">
        <div>
          <p className="eyebrow">이벤트 중심 관계</p>
          <h2>온톨로지형 그래프</h2>
        </div>
      </div>

      <div className="ontologyCanvas">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {nodes.slice(1).map((node) => (
            <line
              key={`${center.key}-${node.key}`}
              x1={center.x}
              y1={center.y}
              x2={node.x}
              y2={node.y}
              className="graphLine"
            />
          ))}
        </svg>
        {nodes.map((node) => (
          <button
            key={node.key}
            type="button"
            className={`graphNode ${node.center ? "centerNode" : ""} ${
              activeNode === node.key ? "activeNode" : ""
            }`}
            style={{ left: `${node.x}%`, top: `${node.y}%` }}
            onMouseEnter={() => setActiveNode(node.key)}
            onFocus={() => setActiveNode(node.key)}
            onClick={() => setActiveNode(node.key)}
          >
            {node.label}
          </button>
        ))}
      </div>

      <div className="nodeExplanation">
        <strong>{activeNode}</strong>
        <p>{activeDescription}</p>
      </div>
    </section>
  );
}

function DailyReportCard({
  report,
  companyName,
}: {
  report: DailyReport;
  companyName: string;
}) {
  return (
    <section className="panel reportPanel" aria-label="오늘의 종목 리포트">
      <div className="panelHeader">
        <div>
          <p className="eyebrow">{companyName}</p>
          <h2>{report.title}</h2>
        </div>
      </div>

      <div className="reportList">
        <ReportLine title="가격 흐름" body={report.priceMovement} />
        <ReportLine title="거래량 변화" body={report.volumeChange} />
        <ReportLine title="관련 뉴스" body={report.newsSummary} />
        <ReportLine title="공시 상태" body={report.disclosureStatus} />
        <ReportLine title="시장·업종 흐름" body={report.marketSectorSummary} />
      </div>

      <div className="reportFactors">
        <span>관련 가능성이 있는 요인 후보</span>
        <div>
          {report.possibleFactors.map((factor) => (
            <em key={factor}>{factor}</em>
          ))}
        </div>
      </div>
    </section>
  );
}

function ReportLine({ title, body }: { title: string; body: string }) {
  return (
    <article>
      <strong>{title}</strong>
      <p>{body}</p>
    </article>
  );
}

export default App;
