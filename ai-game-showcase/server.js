// AI × 游戏 风格展示站 —— 本地实时资讯服务器
// 用法：node server.js  然后浏览器打开 http://localhost:8000
// 功能：抓取 RSS 资讯并解析为 JSON 提供 /api/feed?cat=...，同时托管静态页面
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const PORT = 8000;
const ROOT = __dirname;
const CACHE_TTL = 10 * 60 * 1000; // 缓存 10 分钟

// 分类 -> RSS 源列表（优先选直连可达的国内源）
const FEEDS = {
  ai: [
    { name: "36氪", url: "https://36kr.com/feed" },
    { name: "IT之家", url: "https://www.ithome.com/rss/" },
  ],
  game: [
    { name: "机核", url: "https://www.gcores.com/rss" },
  ],
  news: [
    { name: "IT之家", url: "https://www.ithome.com/rss/" },
    { name: "少数派", url: "https://sspai.com/feed" },
  ],
};

const cache = new Map(); // cat -> { time, items }

// 轻量 RSS/Atom 解析：提取 item 的标题/链接/时间/描述
function parseFeed(xml) {
  const items = [];
  const entryRe = /<(?:item|entry)>([\s\S]*?)<\/(?:item|entry)>/g;
  let m;
  while ((m = entryRe.exec(xml))) {
    const block = m[1];
    const get = (tag) => {
      const re = new RegExp(`<${tag}(?:[^>]*)>([\\s\\S]*?)</${tag}>`);
      const r = block.match(re);
      if (!r) return "";
      return r[1]
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    };
    const title = get("title");
    if (!title) continue;
    items.push({
      title,
      link: get("link").trim(),
      date: get("pubDate") || get("updated") || "",
      desc: get("description").slice(0, 160),
    });
    if (items.length >= 12) break;
  }
  return items;
}

function formatDate(s) {
  if (!s) return "";
  const d = new Date(s);
  if (isNaN(d)) return s.slice(0, 16);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function fetchFeed(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36",
        Accept: "application/rss+xml, application/xml, text/xml, */*",
      },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    return parseFeed(text);
  } finally {
    clearTimeout(timer);
  }
}

async function getItems(cat) {
  const now = Date.now();
  const hit = cache.get(cat);
  if (hit && now - hit.time < CACHE_TTL) return hit.items;

  const sources = FEEDS[cat] || [];
  const all = [];
  for (const s of sources) {
    try {
      const items = await fetchFeed(s.url);
      for (const it of items) all.push({ ...it, source: s.name, date: formatDate(it.date) });
    } catch {
      /* 单个源失败不影响整体 */
    }
  }
  // 简单去重
  const seen = new Set();
  const uniq = all.filter((it) => {
    const k = it.title;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  cache.set(cat, { time: now, items: uniq });
  return uniq;
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function serveStatic(req, res, pathname) {
  let filePath = path.join(ROOT, pathname);
  if (pathname === "/") filePath = path.join(ROOT, "index.html");
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404 Not Found: " + pathname);
      return;
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === "/api/feed") {
    const cat = url.searchParams.get("cat") || "ai";
    try {
      const items = await getItems(cat);
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
      });
      res.end(JSON.stringify({ ok: true, cat, count: items.length, updated: new Date().toISOString(), items }));
    } catch (e) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: String(e) }));
    }
    return;
  }

  if (pathname === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, feeds: Object.keys(FEEDS) }));
    return;
  }

  serveStatic(req, res, pathname);
});

server.listen(PORT, () => {
  console.log(`🚀 AI×游戏 风格展示站已启动`);
  console.log(`   打开 http://localhost:${PORT} 开始浏览 20 种风格`);
  console.log(`   实时资讯接口 /api/feed?cat=ai|game|news|creative`);
});
