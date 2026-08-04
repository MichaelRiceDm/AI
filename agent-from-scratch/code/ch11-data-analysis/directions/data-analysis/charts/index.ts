// directions/data-analysis/charts/index.ts —— render_chart 工具（第 11 章 · 方向二新增）
//
// 数据分析的产出往往不是一句话，而是一张图。这个工具把「图表规格」变成一个 .svg 文件，
// 返回路径给模型（而不是把图塞回上下文——模型看不了图，人才看图）。
//
// 【契约稳定、引擎可换（D22 ⑦）的第三次实证】
// 工具契约就是下面这份 input_schema：图表类型、标题、数据点、轴标题。**渲染引擎是谁**
// 完全是实现细节，收敛在 run 函数调用的 renderChartSvg 内部。本章交付的是手写 SVG
// 字符串拼装；日后想换成 Vega-Lite 规格、matplotlib 子进程或任何图表库，只需替换
// svg.ts 一个文件——工具契约、内核、其余扩展、system prompt 全部零改动，模型完全无感。
//
// 为什么输出 SVG 而不是 PNG：SVG 是纯文本，手写即可、无需任何依赖，还能无损缩放；
// 生成 PNG 就必须引入位图编码库，直接违背本方向包「零新增运行时依赖」的硬约束。

import { mkdir, writeFile } from "node:fs/promises";
import * as path from "node:path";
import type { Extension } from "../../../kernel/extensions.js";
import type { ToolDef } from "../../../kernel/llm.js";
import { chartsRoot, toDisplayPath } from "../workspace.js";
import { renderChartSvg, type ChartPoint, type ChartSpec, type ChartType } from "./svg.js";

const VALID_TYPES: ChartType[] = ["bar", "line", "scatter"];
/** 数据点上限：一张 760px 宽的图上画不下更多点，再多只是把 SVG 撑大 */
const MAX_POINTS = 500;

const renderChartDef: ToolDef = {
  name: "render_chart",
  description:
    "把一组数据点渲染成 SVG 图表文件，返回文件路径。支持三种类型：" +
    "bar（柱状图，比较各分类的大小）、line（折线图，看随时间/顺序的变化）、scatter（散点图，看两个数值的关系）。" +
    "得出结论后配一张图，比只给一段文字有用得多。" +
    "注意：bar 与 line 的 x 是分类标签（字符串），scatter 的 x 必须是数值。",
  input_schema: {
    type: "object",
    properties: {
      type: { type: "string", description: "图表类型：bar / line / scatter" },
      title: { type: "string", description: "图表标题，写清楚这张图在说什么" },
      points: {
        type: "array",
        description: `数据点数组，最多 ${MAX_POINTS} 个；顺序即绘制顺序（折线图请自行按时间排好序）`,
        items: {
          type: "object",
          properties: {
            x: { type: "string", description: "分类标签（bar/line）或数值（scatter）" },
            y: { type: "number", description: "数值" },
          },
          required: ["x", "y"],
        },
      },
      x_label: { type: "string", description: "X 轴标题，可选" },
      y_label: { type: "string", description: "Y 轴标题，可选" },
      filename: { type: "string", description: "输出文件名（可省略扩展名），默认按标题与时间戳生成" },
    },
    required: ["type", "title", "points"],
  },
};

/** 文件名消毒：只保留中英文、数字、连字符与下划线。
 *  模型给的标题可能带 / : * 等在文件名里非法（或能造成路径穿越）的字符 */
function safeFilename(raw: string): string {
  const base = raw.replace(/\.svg$/i, "");
  const cleaned = base.replace(/[^\w一-龥-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned === "" ? "chart" : cleaned.slice(0, 60);
}

/** 把模型传来的 points 收紧成 ChartPoint[]，顺带做类型校验 */
function parsePoints(raw: unknown, type: ChartType): ChartPoint[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("points 必须是非空数组");
  if (raw.length > MAX_POINTS) throw new Error(`points 最多 ${MAX_POINTS} 个，收到 ${raw.length} 个，请先聚合再出图`);
  return raw.map((item, i) => {
    const p = item as Record<string, unknown>;
    const y = typeof p.y === "number" ? p.y : Number(p.y);
    if (!Number.isFinite(y)) throw new Error(`第 ${i + 1} 个点的 y 不是有效数值：${String(p.y)}`);
    if (type === "scatter") {
      const x = typeof p.x === "number" ? p.x : Number(p.x);
      if (!Number.isFinite(x)) throw new Error(`散点图第 ${i + 1} 个点的 x 必须是数值，收到：${String(p.x)}`);
      return { x, y };
    }
    return { x: String(p.x ?? ""), y };
  });
}

async function runRenderChart(input: Record<string, unknown>): Promise<string> {
  const type = input.type;
  if (typeof type !== "string" || !VALID_TYPES.includes(type as ChartType)) {
    return `错误：type 必须是 ${VALID_TYPES.join(" / ")} 之一，收到 ${String(type)}`;
  }
  const title = typeof input.title === "string" && input.title !== "" ? input.title : "未命名图表";

  let points: ChartPoint[];
  try {
    points = parsePoints(input.points, type as ChartType);
  } catch (err) {
    return `错误：${err instanceof Error ? err.message : String(err)}`;
  }

  const spec: ChartSpec = { type: type as ChartType, title, points };
  if (typeof input.x_label === "string") spec.x_label = input.x_label;
  if (typeof input.y_label === "string") spec.y_label = input.y_label;

  const svg = renderChartSvg(spec);
  const stem = safeFilename(typeof input.filename === "string" && input.filename !== "" ? input.filename : title);
  const dir = chartsRoot();
  await mkdir(dir, { recursive: true });
  const abs = path.join(dir, `${stem}-${Date.now()}.svg`);
  await writeFile(abs, svg, "utf-8");

  const display = toDisplayPath(abs);
  console.log(`\x1b[90m  ▦ 已生成图表 ${display}（${type}，${points.length} 个数据点）\x1b[0m`);
  return `已生成 ${type} 图表：${display}（${points.length} 个数据点，${svg.length} 字节）。用浏览器或支持 SVG 的编辑器打开即可查看。`;
}

// ---------- 扩展入口 ----------

const charts: Extension = {
  name: "charts",
  register(api) {
    api.registerTool(renderChartDef, runRenderChart);
  },
};

export default charts;
