// directions/data-analysis/data-tools/query.ts —— 极简查询引擎 + Markdown 表格渲染（第 11 章 · 方向二新增）
//
// 「筛选 / 分组聚合 / 排序 / 取前 N 行」——数据探查的九成问题都是这四件事的组合。
// 这个文件把它们实现成一个纯函数 runQuery，同样不认识工具与扩展 API。
//
// 【一个刻意的能力边界，也是本章的教学分工】
// 这个引擎**不支持表达式**：你可以 sum(quantity)，但不能 sum(unit_price * quantity)。
// 这不是偷懒，而是划清两件工具的分工：
//   · query_data 负责「已有列上的标准聚合」——快、确定、结果直接进上下文；
//   · run_analysis 负责「需要计算的一切」——派生列、多表关联、统计量、任意算法。
// 一旦给查询引擎加上表达式求值，它就会一路长成一个残缺的 SQL 引擎；而沙箱里本来
// 就有一整个 JavaScript 可用，何必再造一遍。**能力该长在哪，取决于哪边更擅长。**

import type { ColumnKind, Dataset } from "./csv.js";
import { parseDate, parseNumber } from "./csv.js";

export type FilterOp = "=" | "!=" | ">" | ">=" | "<" | "<=" | "contains";

export interface Filter {
  column: string;
  op: FilterOp;
  value: string | number;
}

export interface AggSpec {
  op: "count" | "sum" | "avg" | "min" | "max";
  /** count 可以不填；其余四个必须是数值列 */
  column?: string;
  /** 结果列名，不填则自动生成如 sum(quantity) */
  as?: string;
}

export interface QuerySpec {
  where?: Filter[];
  group_by?: string[];
  aggregate?: AggSpec[];
  select?: string[];
  order_by?: { column: string; desc?: boolean };
  limit?: number;
}

export interface QueryResult {
  header: string[];
  rows: string[][];
  /** 截断前的总行数：模型看到「共 3000 行，这里只给了 20 行」才不会误以为看到了全部 */
  totalRows: number;
  truncated: boolean;
}

/** 默认返回行数与硬上限：查询结果要直接进上下文，必须有天花板。
 *  这与 ch10 grep 的条数上限是同一条原则——任何要进上下文的内容都得有上限 */
export const DEFAULT_LIMIT = 20;
export const HARD_LIMIT = 200;

/** 按列类型把字符串变成可比较的值：数值列比数值，日期列比归一化后的字典序，其余比字符串 */
function comparable(raw: string, kind: ColumnKind): number | string {
  if (kind === "number") {
    const n = parseNumber(raw);
    return n === null ? Number.NaN : n;
  }
  if (kind === "date") return parseDate(raw) ?? raw.trim();
  return raw.trim();
}

function compareValues(a: number | string, b: number | string): number {
  if (typeof a === "number" && typeof b === "number") {
    if (Number.isNaN(a) && Number.isNaN(b)) return 0;
    if (Number.isNaN(a)) return 1; // 非法/缺失值一律排在后面
    if (Number.isNaN(b)) return -1;
    return a - b;
  }
  return String(a).localeCompare(String(b), "zh-CN");
}

/** 找列下标；找不到抛错，错误信息里带上可用列名——这条信息最终会回给模型，
 *  它读到「可用列名有哪些」通常一次就能改对参数（沿用全课程的「错误即操作指引」惯例） */
function columnIndex(ds: Dataset, name: string): number {
  const idx = ds.header.indexOf(name);
  if (idx === -1) throw new Error(`列 "${name}" 不存在。可用列：${ds.header.join("、")}`);
  return idx;
}

function applyFilter(ds: Dataset, rows: string[][], f: Filter): string[][] {
  const idx = columnIndex(ds, f.column);
  const kind = ds.columns[idx].kind;
  if (f.op === "contains") {
    const needle = String(f.value);
    return rows.filter((r) => r[idx].includes(needle));
  }
  const target = comparable(String(f.value), kind);
  return rows.filter((r) => {
    const cmp = compareValues(comparable(r[idx], kind), target);
    switch (f.op) {
      case "=":
        return cmp === 0;
      case "!=":
        return cmp !== 0;
      case ">":
        return cmp > 0;
      case ">=":
        return cmp >= 0;
      case "<":
        return cmp < 0;
      case "<=":
        return cmp <= 0;
    }
  });
}

/** 数值格式化：整数不带小数点，小数最多保留 4 位并去掉末尾多余的 0 */
function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(4)));
}

function aggLabel(a: AggSpec): string {
  if (a.as) return a.as;
  return a.op === "count" ? "count" : `${a.op}(${a.column ?? ""})`;
}

/** 对一组行算一个聚合值 */
function aggregate(ds: Dataset, rows: string[][], a: AggSpec): string {
  if (a.op === "count") return String(rows.length);
  if (!a.column) throw new Error(`聚合 ${a.op} 必须指定 column`);
  const idx = columnIndex(ds, a.column);
  const nums: number[] = [];
  for (const r of rows) {
    const n = parseNumber(r[idx]);
    if (n !== null) nums.push(n); // 缺失/非数值直接跳过，与常见 SQL 聚合的行为一致
  }
  if (nums.length === 0) return "";
  switch (a.op) {
    case "sum":
      return formatNumber(nums.reduce((s, n) => s + n, 0));
    case "avg":
      return formatNumber(nums.reduce((s, n) => s + n, 0) / nums.length);
    case "min":
      return formatNumber(Math.min(...nums));
    case "max":
      return formatNumber(Math.max(...nums));
  }
}

export function runQuery(ds: Dataset, spec: QuerySpec): QueryResult {
  let rows = ds.rows;
  for (const f of spec.where ?? []) rows = applyFilter(ds, rows, f);

  const groupBy = spec.group_by ?? [];
  const aggs = spec.aggregate ?? [];

  let header: string[];
  let out: string[][];

  if (groupBy.length > 0 || aggs.length > 0) {
    // 分组聚合。没写 aggregate 时默认补一个 count，否则「只 group_by」什么也看不出来
    const effective = aggs.length > 0 ? aggs : [{ op: "count" } as AggSpec];
    const keyIdx = groupBy.map((g) => columnIndex(ds, g));
    // 用 Map 保序：先出现的分组排在前，输出稳定、可复现
    const groups = new Map<string, string[][]>();
    for (const r of rows) {
      const key = JSON.stringify(keyIdx.map((i) => r[i]));
      const bucket = groups.get(key);
      if (bucket) bucket.push(r);
      else groups.set(key, [r]);
    }
    header = [...groupBy, ...effective.map(aggLabel)];
    out = [...groups.entries()].map(([key, bucket]) => [
      ...(JSON.parse(key) as string[]),
      ...effective.map((a) => aggregate(ds, bucket, a)),
    ]);
  } else {
    const cols = spec.select && spec.select.length > 0 ? spec.select : ds.header;
    const idxs = cols.map((c) => columnIndex(ds, c));
    header = cols;
    out = rows.map((r) => idxs.map((i) => r[i]));
  }

  if (spec.order_by) {
    const oi = header.indexOf(spec.order_by.column);
    if (oi === -1) throw new Error(`order_by 的列 "${spec.order_by.column}" 不在结果列中。结果列：${header.join("、")}`);
    // 聚合结果列没有原始列类型，统一按「能转数字就按数字比」处理
    const desc = spec.order_by.desc === true;
    out = out.slice().sort((a, b) => {
      const na = parseNumber(a[oi]);
      const nb = parseNumber(b[oi]);
      const cmp = na !== null && nb !== null ? na - nb : compareValues(a[oi], b[oi]);
      return desc ? -cmp : cmp;
    });
  }

  const total = out.length;
  const limit = Math.min(HARD_LIMIT, Math.max(1, Math.floor(spec.limit ?? DEFAULT_LIMIT)));
  const truncated = total > limit;
  return { header, rows: out.slice(0, limit), totalRows: total, truncated };
}

// ---------- Markdown 表格渲染 ----------

/** 终端显示宽度：CJK 字符占两格。不处理这一点，中文表格在终端里会歪得没法看 */
function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    const wide =
      (code >= 0x1100 && code <= 0x115f) || // 韩文字母
      (code >= 0x2e80 && code <= 0xa4cf) || // CJK 部首 ~ 注音
      (code >= 0xac00 && code <= 0xd7a3) || // 韩文音节
      (code >= 0xf900 && code <= 0xfaff) || // CJK 兼容表意文字
      (code >= 0xfe30 && code <= 0xfe6f) || // CJK 兼容形式
      (code >= 0xff00 && code <= 0xff60) || // 全角 ASCII
      (code >= 0xffe0 && code <= 0xffe6);
    w += wide ? 2 : 1;
  }
  return w;
}

function pad(s: string, width: number): string {
  return s + " ".repeat(Math.max(0, width - displayWidth(s)));
}

/** 渲染成对齐的 Markdown 表格。对齐不是 Markdown 语法的要求，而是为了让模型和人
 *  在终端里读到的都是一张整齐的表——可读性本身就会影响模型的理解质量 */
export function renderMarkdownTable(header: string[], rows: string[][]): string {
  if (header.length === 0) return "（空结果）";
  const widths = header.map((h, i) =>
    Math.max(displayWidth(h), ...rows.map((r) => displayWidth(r[i] ?? "")), 3),
  );
  const line = (cells: string[]): string => `| ${cells.map((c, i) => pad(c, widths[i])).join(" | ")} |`;
  const sep = `| ${widths.map((w) => "-".repeat(w)).join(" | ")} |`;
  return [line(header), sep, ...rows.map((r) => line(header.map((_, i) => r[i] ?? "")))].join("\n");
}
