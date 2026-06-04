import type { EventType, NewsArticle, SocialTrend } from "../types";

function addDays(dateValue: string, amount: number) {
  const date = new Date(`${dateValue}T00:00:00+09:00`);
  date.setDate(date.getDate() + amount);
  return date.toISOString().slice(0, 10);
}

function createNewsEndpoint(query: string) {
  const params = new URLSearchParams({
    q: query,
    hl: "ko",
    gl: "KR",
    ceid: "KR:ko",
  });

  if (import.meta.env.DEV) {
    return `/google-news/rss/search?${params.toString()}`;
  }

  return `/api/google-news?${params.toString()}`;
}

function decodeHtml(value: string) {
  const parser = new DOMParser();
  return parser.parseFromString(value, "text/html").documentElement.textContent ?? value;
}

function getSentimentFromTitle(title: string) {
  const positiveWords = ["급등", "상승", "최고", "호실적", "강세", "수혜", "기대", "확대"];
  const negativeWords = ["급락", "하락", "약세", "부진", "우려", "손실", "파업", "리스크"];

  if (positiveWords.some((word) => title.includes(word))) return "긍정";
  if (negativeWords.some((word) => title.includes(word))) return "부정";
  return "중립";
}

function getRelevanceScore(title: string, companyName: string, eventType: EventType) {
  let score = 55;
  if (title.includes(companyName)) score += 20;
  if (title.includes("주가") || title.includes("특징주") || title.includes("증시")) score += 10;
  if (title.includes(eventType) || title.includes("급등") || title.includes("급락")) score += 10;
  return Math.min(95, score);
}

export async function fetchRelatedNews(
  companyName: string,
  eventDate: string,
  eventType: EventType,
): Promise<NewsArticle[]> {
  const startDate = addDays(eventDate, -2);
  const endDate = addDays(eventDate, 3);
  const query = `${companyName} 주가 ${eventType} after:${startDate} before:${endDate}`;
  const response = await fetch(createNewsEndpoint(query));

  if (!response.ok) {
    throw new Error(`뉴스 응답 오류: ${response.status}`);
  }

  const xml = await response.text();
  const document = new DOMParser().parseFromString(xml, "application/xml");
  const items = Array.from(document.querySelectorAll("item")).slice(0, 5);

  return items.map((item) => {
    const title = decodeHtml(item.querySelector("title")?.textContent ?? "제목 없음");
    const source = decodeHtml(item.querySelector("source")?.textContent ?? "출처 확인 필요");
    const publishedAt = item.querySelector("pubDate")?.textContent ?? "";
    const url = item.querySelector("link")?.textContent ?? "";

    return {
      title,
      source,
      publishedAt: publishedAt ? new Date(publishedAt).toLocaleString("ko-KR") : "시각 확인 필요",
      summary: "선택 이벤트 날짜 전후에 검색된 실제 뉴스 후보입니다. 가격 변동의 원인으로 단정하지 않습니다.",
      sentiment: getSentimentFromTitle(title),
      relevanceScore: getRelevanceScore(title, companyName, eventType),
      url,
    };
  });
}

export function extractNewsKeywords(news: NewsArticle[], companyName: string): SocialTrend[] {
  const stopWords = new Set([
    companyName,
    "주가",
    "관련",
    "뉴스",
    "증시",
    "오늘",
    "전망",
    "기자",
    "특징주",
  ]);
  const counts = new Map<string, number>();

  news.forEach((item) => {
    const words = item.title
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .map((word) => word.trim())
      .filter((word) => word.length >= 2 && !stopWords.has(word));

    words.forEach((word) => counts.set(word, (counts.get(word) ?? 0) + 1));
  });

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([keyword, count]) => ({
      keyword,
      frequencyChange: count,
      sentiment: "중립",
    }));
}
