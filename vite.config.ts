import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react],
  server: {
    proxy: {
      "/naver-chart": {
        target: "https://api.finance.naver.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/naver-chart/, ""),
      },
      "/naver-realtime": {
        target: "https://polling.finance.naver.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/naver-realtime/, "/api/realtime"),
      },
      "/google-news": {
        target: "https://news.google.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/google-news/, ""),
      },
      "/naver-market": {
        target: "https://m.stock.naver.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/naver-market/, ""),
      },
    },
  },
});
