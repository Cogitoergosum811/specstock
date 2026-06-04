const GOOGLE_NEWS_RSS_BASE = "https://news.google.com/rss/search";

export default async function handler(request, response) {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const params = new URLSearchParams({
    q: url.searchParams.get("q") ?? "",
    hl: url.searchParams.get("hl") ?? "ko",
    gl: url.searchParams.get("gl") ?? "KR",
    ceid: url.searchParams.get("ceid") ?? "KR:ko",
  });

  try {
    const upstream = await fetch(`${GOOGLE_NEWS_RSS_BASE}?${params.toString()}`, {
      headers: {
        "User-Agent": "Stock Event Lens educational app",
      },
    });
    const body = await upstream.text();

    response
      .status(upstream.status)
      .setHeader("Content-Type", upstream.headers.get("content-type") ?? "application/rss+xml; charset=utf-8")
      .send(body);
  } catch (error) {
    response.status(500).json({ error: String(error) });
  }
}
