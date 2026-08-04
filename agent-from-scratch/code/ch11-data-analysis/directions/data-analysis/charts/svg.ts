// directions/data-analysis/charts/svg.ts —— 手写 SVG 图表渲染（第 11 章 · 方向二新增）
//
// 零依赖手写 SVG。SVG 是纯文本，一张图表说到底就是**一串按坐标算出来的标签字符串**，
// 完全没有必要为它引入一个绘图库——这也是本方向包守住「dependencies 只有 MCP SDK」
// 这条 D21 叙事的最后一块拼图。
//
// 这个文件同样是纯逻辑：不认识工具、不写文件，只负责 spec → SVG 字符串。
//
// 【视觉规范不是随手挑的】
// 配色取自一套经过校验的可视化色板：主序列蓝 #2a78d6 在浅色画布 #fcfcfb 上对比度
// 达标；网格线、坐标轴、刻度文字依次退到更弱的墨色，保证「数据是主角、坐标系是配角」。
// 刻意只用**单序列**：多序列要处理色盲可分辨性（相邻色对的 CVD 色差）与图例，
// 那是另一个话题；单序列图表用一个达标的主色 + 直接数值标签，信息传达最干净。

/** 一个数据点。x 可以是分类标签（柱状/折线）或数值（散点） */
export interface ChartPoint {
  x: string | number;
  y: number;
}

export type ChartType = "bar" | "line" | "scatter";

export interface ChartSpec {
  type: ChartType;
  title: string;
  points: ChartPoint[];
  x_label?: string;
  y_label?: string;
}

// ---------- 画布与配色（浅色画布，单一确定外观） ----------
const W = 760;
const H = 440;
const M = { top: 64, right: 28, bottom: 82, left: 78 };
const PLOT_W = W - M.left - M.right;
const PLOT_H = H - M.top - M.bottom;

const SURFACE = "#fcfcfb";
const INK_PRIMARY = "#0b0b0b";
const INK_SECONDARY = "#52514e";
const INK_MUTED = "#898781";
const GRID = "#e1e0d9";
const AXIS = "#c3c2b7";
const SERIES = "#2a78d6";
const FONT = 'system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif';

/** XML 转义：数据里的 & < > " 必须转义，否则一个商品名里的 & 就能让整张图变成非法 XML */
export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 坐标保留一位小数：SVG 里没必要输出 17 位浮点尾巴，文件更小也更好读 */
function n(v: number): string {
  return String(Math.round(v * 10) / 10);
}

/** 「漂亮刻度」：把任意数据区间对齐到 1/2/5 × 10^k 的步长上，
 *  这样刻度值是 0、50、100 而不是 0、37.4、74.8——人读起来才有意义 */
function niceScale(min: number, max: number, maxTicks = 5): { lo: number; hi: number; step: number } {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) {
    const base = Number.isFinite(min) ? min : 0;
    const span = Math.abs(base) > 0 ? Math.abs(base) : 1;
    min = base - span;
    max = base + span;
  }
  const rawStep = (max - min) / maxTicks;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  return { lo: Math.floor(min / step) * step, hi: Math.ceil(max / step) * step, step };
}

function ticksOf(scale: { lo: number; hi: number; step: number }): number[] {
  const out: number[] = [];
  // 用乘法而不是累加，避免浮点误差一步步累积出 0.30000000000000004 这样的刻度
  const count = Math.round((scale.hi - scale.lo) / scale.step);
  for (let i = 0; i <= count; i++) out.push(scale.lo + i * scale.step);
  return out;
}

/** 刻度文字：大数用 k/M 缩写，避免 Y 轴被 12000000 这样的长数字挤爆 */
function tickLabel(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e6) return `${Number((v / 1e6).toFixed(2))}M`;
  if (abs >= 1e4) return `${Number((v / 1e3).toFixed(1))}k`;
  return String(Number(v.toFixed(4)));
}

/** 柱子路径：只在**数据端**做 4px 圆角，另一端锚在基线上保持方正——
 *  圆角两端都做会让柱子看起来是「浮着的」，破坏「从基线长出来」的量感 */
function barPath(x: number, w: number, yData: number, yBase: number): string {
  const up = yData <= yBase;
  const h = Math.abs(yBase - yData);
  const r = Math.min(4, w / 2, h);
  const top = Math.min(yData, yBase);
  const bot = Math.max(yData, yBase);
  if (up) {
    return `M${n(x)} ${n(bot)}L${n(x)} ${n(top + r)}Q${n(x)} ${n(top)} ${n(x + r)} ${n(top)}L${n(x + w - r)} ${n(top)}Q${n(x + w)} ${n(top)} ${n(x + w)} ${n(top + r)}L${n(x + w)} ${n(bot)}Z`;
  }
  return `M${n(x)} ${n(top)}L${n(x)} ${n(bot - r)}Q${n(x)} ${n(bot)} ${n(x + r)} ${n(bot)}L${n(x + w - r)} ${n(bot)}Q${n(x + w)} ${n(bot)} ${n(x + w)} ${n(bot - r)}L${n(x + w)} ${n(top)}Z`;
}

function text(content: string, x: number, y: number, opts: { size?: number; fill?: string; anchor?: string; weight?: number; rotate?: number } = {}): string {
  const { size = 12, fill = INK_MUTED, anchor = "middle", weight = 400, rotate } = opts;
  const transform = rotate ? ` transform="rotate(${rotate} ${n(x)} ${n(y)})"` : "";
  return `<text x="${n(x)}" y="${n(y)}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" font-weight="${weight}"${transform}>${escapeXml(content)}</text>`;
}

/** Y 轴：网格线 + 刻度文字。网格线用最弱的墨色，只提供读数参考，不与数据争视觉 */
function yAxis(scale: { lo: number; hi: number; step: number }, toY: (v: number) => number): string[] {
  const parts: string[] = [];
  for (const t of ticksOf(scale)) {
    const y = toY(t);
    parts.push(`<line x1="${n(M.left)}" y1="${n(y)}" x2="${n(M.left + PLOT_W)}" y2="${n(y)}" stroke="${GRID}" stroke-width="1"/>`);
    parts.push(text(tickLabel(t), M.left - 10, y + 4, { anchor: "end", size: 11 }));
  }
  return parts;
}

/** X 轴分类标签：标签多或长的时候整体旋转 -35°，避免互相重叠糊成一片 */
function xCategoryLabels(labels: string[], centers: number[], baseY: number): string[] {
  const longest = labels.reduce((m, l) => Math.max(m, l.length), 0);
  const rotate = labels.length > 8 || longest > 6;
  return labels.map((l, i) =>
    rotate
      ? text(l, centers[i], baseY + 16, { size: 11, anchor: "end", rotate: -35 })
      : text(l, centers[i], baseY + 18, { size: 11 }),
  );
}

/** 渲染一张图表为完整的 SVG 文档字符串 */
export function renderChartSvg(spec: ChartSpec): string {
  const pts = spec.points;
  const body: string[] = [];

  const baseY = M.top + PLOT_H;
  const ys = pts.map((p) => p.y);
  // 柱状图的 Y 轴必须含 0：柱子的长度就代表量，基线不在 0 会直接骗人
  // （折线/散点看的是趋势与分布，可以只框住数据范围）
  const includeZero = spec.type === "bar";
  const dataMin = Math.min(...ys);
  const dataMax = Math.max(...ys);
  const yScale = niceScale(includeZero ? Math.min(0, dataMin) : dataMin, includeZero ? Math.max(0, dataMax) : dataMax);
  const toY = (v: number): number => baseY - ((v - yScale.lo) / (yScale.hi - yScale.lo)) * PLOT_H;

  body.push(...yAxis(yScale, toY));

  if (spec.type === "scatter") {
    const xs = pts.map((p) => Number(p.x));
    const xScale = niceScale(Math.min(...xs), Math.max(...xs));
    const toX = (v: number): number => M.left + ((v - xScale.lo) / (xScale.hi - xScale.lo)) * PLOT_W;
    for (const t of ticksOf(xScale)) body.push(text(tickLabel(t), toX(t), baseY + 18, { size: 11 }));
    // 2px 画布色描边：点重叠时仍能看出是「两个点」而不是一坨
    for (const p of pts) {
      body.push(`<circle cx="${n(toX(Number(p.x)))}" cy="${n(toY(p.y))}" r="5" fill="${SERIES}" stroke="${SURFACE}" stroke-width="2"/>`);
    }
  } else {
    // 柱状与折线共用「按序号均分」的分类横轴
    const band = PLOT_W / Math.max(1, pts.length);
    const centers = pts.map((_, i) => M.left + band * (i + 0.5));
    body.push(...xCategoryLabels(pts.map((p) => String(p.x)), centers, baseY));

    if (spec.type === "bar") {
      const barW = Math.max(2, Math.min(56, band - 8)); // 柱间留出画布色间隙，边界才分得清
      const yBase = toY(Math.max(yScale.lo, Math.min(0, yScale.hi)));
      pts.forEach((p, i) => {
        body.push(`<path d="${barPath(centers[i] - barW / 2, barW, toY(p.y), yBase)}" fill="${SERIES}"/>`);
      });
      // 柱子不多时直接标数值：省掉「对着网格线估读」这一步
      if (pts.length <= 12) {
        pts.forEach((p, i) => {
          const y = toY(p.y);
          body.push(text(tickLabel(p.y), centers[i], p.y >= 0 ? y - 8 : y + 16, { size: 11, fill: INK_SECONDARY }));
        });
      }
    } else {
      const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${n(centers[i])} ${n(toY(p.y))}`).join("");
      body.push(`<path d="${d}" fill="none" stroke="${SERIES}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
      if (pts.length <= 40) {
        for (let i = 0; i < pts.length; i++) {
          body.push(`<circle cx="${n(centers[i])}" cy="${n(toY(pts[i].y))}" r="4" fill="${SERIES}" stroke="${SURFACE}" stroke-width="2"/>`);
        }
      }
    }
  }

  // 基线画在数据之上：柱子的底边压着它，视觉上「站在」轴上
  body.push(`<line x1="${n(M.left)}" y1="${n(baseY)}" x2="${n(M.left + PLOT_W)}" y2="${n(baseY)}" stroke="${AXIS}" stroke-width="1"/>`);

  const head: string[] = [
    `<rect width="${W}" height="${H}" fill="${SURFACE}"/>`,
    text(spec.title, M.left, 34, { size: 17, fill: INK_PRIMARY, anchor: "start", weight: 600 }),
  ];
  if (spec.x_label) head.push(text(spec.x_label, M.left + PLOT_W / 2, H - 12, { size: 12, fill: INK_SECONDARY }));
  if (spec.y_label) head.push(text(spec.y_label, 16, M.top - 22, { size: 12, fill: INK_SECONDARY, anchor: "start" }));

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family='${FONT}'>`,
    ...head,
    ...body,
    "</svg>",
    "",
  ].join("\n");
}
