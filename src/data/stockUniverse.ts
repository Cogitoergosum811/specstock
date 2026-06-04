import type { StockMeta } from "../types";

export const stockUniverse: StockMeta[] = [
  {
    id: "samsung-electronics",
    name: "삼성전자",
    ticker: "005930",
    sector: "반도체 및 전자",
    competitors: ["000660", "034220"],
    description:
      "메모리 반도체, 모바일, 가전, 디스플레이 관련 사업을 운영하는 국내 대표 전자 기업입니다.",
  },
  {
    id: "sk-hynix",
    name: "SK하이닉스",
    ticker: "000660",
    sector: "반도체",
    competitors: ["005930", "000990"],
    description:
      "메모리 반도체와 고성능 메모리 제품을 중심으로 글로벌 고객사에 부품을 공급하는 기업입니다.",
  },
  {
    id: "naver",
    name: "NAVER",
    ticker: "035420",
    sector: "인터넷 서비스",
    competitors: ["035720", "012510"],
    description:
      "검색, 커머스, 콘텐츠, 클라우드, 인공지능 서비스를 운영하는 국내 대표 인터넷 플랫폼 기업입니다.",
  },
  {
    id: "kakao",
    name: "카카오",
    ticker: "035720",
    sector: "인터넷 및 콘텐츠",
    competitors: ["035420", "259960"],
    description:
      "메신저, 광고, 커머스, 콘텐츠, 모빌리티 등 다양한 플랫폼 서비스를 운영하는 기업입니다.",
  },
];

export const defaultStockId = stockUniverse[0].id;
