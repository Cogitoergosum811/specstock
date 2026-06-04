export type Sentiment = "긍정" | "중립" | "부정";
export type EventType = "급등" | "급락" | "거래량 급증";
export type Severity = "낮음" | "중간" | "높음";
export type Confidence = "낮음" | "중간" | "높음";

export interface Company {
  id: string;
  name: string;
  ticker: string;
  description: string;
  sector: string;
  marketCap?: string;
  competitors: string[];
}

export interface StockSnapshot {
  currentPrice: number;
  changeRate: number;
  volume: number;
  updatedAt: string;
  source: string;
  marketStatus: string;
  previousCloseChange?: number;
}

export interface PricePoint {
  date: string;
  price: number;
  changeRate: number;
  volume: number;
  isEvent: boolean;
  eventId?: string;
}

export interface NewsArticle {
  title: string;
  source: string;
  publishedAt: string;
  summary: string;
  sentiment: Sentiment;
  relevanceScore: number;
  url?: string;
}

export interface Disclosure {
  title: string;
  publishedAt: string;
  type: string;
  summary: string;
}

export interface SocialTrend {
  keyword: string;
  frequencyChange: number;
  sentiment: Sentiment;
}

export interface MarketIndex {
  name: string;
  changeRate: number;
}

export interface SectorMovement {
  name: string;
  changeRate: number;
}

export interface CompetitorMovement {
  name: string;
  changeRate: number;
}

export interface FactorCandidate {
  title: string;
  confidence: Confidence;
  evidence: string;
}

export interface PriceEvent {
  id: string;
  date: string;
  eventType: EventType;
  priceChangeRate: number;
  volumeChangeRate: number;
  severity: Severity;
  relatedNews: NewsArticle[];
  relatedDisclosures: Disclosure[];
  relatedSocialTrends: SocialTrend[];
  marketIndex: MarketIndex;
  sector: SectorMovement;
  competitors: CompetitorMovement[];
  factorCandidates: FactorCandidate[];
}

export interface AlertItem {
  title: string;
  body: string;
  level: Severity;
}

export interface DailyReport {
  title: string;
  priceMovement: string;
  volumeChange: string;
  newsSummary: string;
  disclosureStatus: string;
  marketSectorSummary: string;
  possibleFactors: string[];
}

export interface StockRecord {
  company: Company;
  snapshot: StockSnapshot;
  pricePoints: PricePoint[];
  events: PriceEvent[];
  alerts: AlertItem[];
  report: DailyReport;
  marketIndex: MarketIndex;
  dataNotice: string;
}

export interface StockMeta extends Company {}

export interface RealtimeQuote {
  symbol: string;
  name: string;
  closePrice: number;
  changePrice: number;
  changeRate: number;
  volume: number;
  marketCap?: string;
  marketStatus: string;
  tradedAt: string;
}

export interface ChartRow {
  date: string;
  rawDate: string;
  isoDate: string;
  close: number;
  volume: number;
}
