const NAVER_CHART_BASE = "https://api.finance.naver.com/siseJson.naver";
const NAVER_REALTIME_BASE = "https://polling.finance.naver.com/api/realtime";

export default async function handler(request, response) {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const kind = url.searchParams.get("kind") ?? "";

  try {
    let targetUrl;

    if (kind === "chart") {
      const params = new URLSearchParams({
        symbol: url.searchParams.get("symbol") ?? "",
        requestType: url.searchParams.get("requestType") ?? "1",
        startTime: url.searchParams.get("startTime") ?? "",
        endTime: url.searchParams.get("endTime") ?? "",
        timeframe: url.searchParams.get("timeframe") ?? "day",
      });
      targetUrl = `${NAVER_CHART_BASE}?${params.toString()}`;
    } else if (kind.startsWith("realtime/")) {
      targetUrl = `${NAVER_REALTIME_BASE}/domestic/stock/${kind.replace("realtime/", "")}`;
    } else if (kind.startsWith("index/")) {
      targetUrl = `${NAVER_REALTIME_BASE}/domestic/index/${kind.replace("index/", "")}`;
    } else {
      response.status(400).json({ error: "지원하지 않는 요청입니다." });
      return;
    }

    const upstream = await fetch(targetUrl, {
      headers: {
        "User-Agent": "Stock Event Lens educational app",
      },
    });
    const body = await upstream.text();

    response
      .status(upstream.status)
      .setHeader("Content-Type", upstream.headers.get("content-type") ?? "text/plain; charset=utf-8")
      .send(body);
  } catch (error) {
    response.status(500).json({ error: String(error) });
  }
}
