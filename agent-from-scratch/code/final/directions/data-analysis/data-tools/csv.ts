// directions/data-analysis/data-tools/csv.ts —— 手写 CSV 解析与 schema 推断（第 11 章 · 方向二新增）
//
// 这个文件只干一件纯粹的活：把一段 CSV 文本变成「表头 + 数据行 + 每列的类型画像」。
// 它不认识工具、不认识扩展 API，也不知道自己会被 load_csv 工具还是数据集画像 hook
// 调用——与 ch10 把 checks.ts 从 verify-loop/index.ts 里拆出来是同一种拆法：
// **纯逻辑与扩展接线分离**，同一份实现能被多个上层复用。
//
// 【为什么坚持手写而不是 npm install 一个 csv 库】
// 守 D21 叙事：全课程唯一的运行时依赖是 ch08 为对接 MCP 协议引入的 SDK。更重要的是，
// CSV 解析恰好是一个「看起来一行 split(',') 就够、实际全是坑」的绝佳教学样本——
// 下面 parseCsv 的状态机要处理的三件事，正是 split(',') 全都做错的三件事：
//   1. 引号包裹的字段里可以有逗号：`"耳机, 无线"` 是一个字段，不是两个；
//   2. 引号内的引号用两个双引号转义：`"他说""好"""` → `他说"好"`；
//   3. 引号包裹的字段里可以有换行，所以不能先按行 split 再按逗号 split。

/** 一列的类型画像。刻意只分三类——够用、好解释，不追求 pandas 那样的完整 dtype 体系 */
export type ColumnKind = "number" | "date" | "text";

export interface ColumnInfo {
  name: string;
  kind: ColumnKind;
  /** 空值（空字符串）个数——数据质量的第一指标，模型看到它才知道要不要先清洗 */
  missing: number;
  /** 去重后的取值个数 */
  distinct: number;
  /** number 列是数值最小/最大值；date 列是最早/最晚；text 列留空 */
  min?: string;
  max?: string;
  /** 低基数 text 列（distinct ≤ CATEGORY_MAX）的全部取值：这类列基本就是「分类维度」，
   *  把取值列出来，模型提问时才知道有哪些品类/地区可以筛 */
  categories?: string[];
}

export interface Dataset {
  /** 数据集名（默认取文件名去掉扩展名），query_data 用它指定要查哪张表 */
  name: string;
  /** 相对数据根的展示路径 */
  source: string;
  header: string[];
  /** 每行按表头长度对齐（多截少补空串），保证下游可以放心按下标取值 */
  rows: string[][];
  columns: ColumnInfo[];
  /** 解析时被截断/补齐过的行数：如实报出来，不悄悄吞掉数据质量问题 */
  raggedRows: number;
}

/** 低基数阈值：取值不超过这么多的文本列，视为「分类维度」并列出全部取值 */
const CATEGORY_MAX = 20;

/**
 * CSV 文本 → 二维字符串数组的状态机。遵循 RFC 4180 的常见子集：
 * 逗号分隔、双引号包裹、`""` 表示字段内的一个双引号、引号内允许逗号与换行。
 * 逐字符扫描而不是先按行切，正是因为第 3 条：引号内的换行不是行分隔符。
 */
export function parseCsv(text: string): string[][] {
  // 去掉 UTF-8 BOM：Excel 导出的 CSV 常带它，不去掉会让第一列列名前面多个不可见字符
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;

  while (i < src.length) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"'; // 转义的双引号：吃掉两个字符，写入一个
          i += 2;
          continue;
        }
        inQuotes = false; // 收尾引号
        i++;
        continue;
      }
      field += c; // 引号内：逗号、换行都只是普通字符
      i++;
      continue;
    }
    if (c === '"' && field === "") {
      inQuotes = true; // 只有在字段开头出现的引号才是「包裹引号」
      i++;
      continue;
    }
    if (c === ",") {
      row.push(field);
      field = "";
      i++;
      continue;
    }
    if (c === "\r") {
      i++; // 统一吃掉 CR，把 CRLF 与 LF 一视同仁
      continue;
    }
    if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
      continue;
    }
    field += c;
    i++;
  }
  // 收尾：文件末尾没有换行时，最后一行还留在缓冲里
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === "")); // 丢掉纯空行
}

/** 严格一点的数值解析：只接受纯数字字面量（允许正负号、小数、千分位逗号已在 CSV 层被引号处理）。
 *  不用 Number() 直接判，是因为 Number("") === 0、Number(" ") === 0 会把空值误判成数字 */
export function parseNumber(v: string): number | null {
  const s = v.trim();
  if (s === "") return null;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** 日期识别：只认 YYYY-MM-DD 与 YYYY/MM/DD（可带时间部分）。
 *  刻意收窄——宽松的日期猜测会把 "2024" 这种年份数字误判成日期，反而误导模型 */
export function parseDate(v: string): string | null {
  const s = v.trim();
  const m = /^(\d{4})[-/](\d{2})[-/](\d{2})(?:[ T].*)?$/.exec(s);
  if (!m) return null;
  const [, y, mo, d] = m;
  const month = Number(mo);
  const day = Number(d);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${y}-${mo}-${d}`; // 归一成 YYYY-MM-DD，排序时字典序即时间序
}

/** 推断一列的画像。规则：非空值全是数字 → number；全是日期 → date；否则 text */
function inferColumn(name: string, values: string[]): ColumnInfo {
  const nonEmpty = values.filter((v) => v.trim() !== "");
  const missing = values.length - nonEmpty.length;
  const distinct = new Set(nonEmpty).size;

  const nums = nonEmpty.map(parseNumber);
  if (nonEmpty.length > 0 && nums.every((n) => n !== null)) {
    const list = nums as number[];
    return {
      name,
      kind: "number",
      missing,
      distinct,
      min: String(Math.min(...list)),
      max: String(Math.max(...list)),
    };
  }

  const dates = nonEmpty.map(parseDate);
  if (nonEmpty.length > 0 && dates.every((d) => d !== null)) {
    const list = (dates as string[]).slice().sort();
    return { name, kind: "date", missing, distinct, min: list[0], max: list[list.length - 1] };
  }

  const info: ColumnInfo = { name, kind: "text", missing, distinct };
  if (distinct > 0 && distinct <= CATEGORY_MAX) {
    info.categories = [...new Set(nonEmpty)].sort();
  }
  return info;
}

/** 把解析好的二维数组组装成 Dataset：对齐行长度 + 逐列推断类型 */
export function buildDataset(name: string, source: string, table: string[][]): Dataset {
  if (table.length === 0) {
    return { name, source, header: [], rows: [], columns: [], raggedRows: 0 };
  }
  const header = table[0].map((h, i) => (h.trim() === "" ? `列${i + 1}` : h.trim()));
  let ragged = 0;
  const rows = table.slice(1).map((r) => {
    if (r.length !== header.length) ragged++;
    // 多截少补：下游可以放心按下标取值，不必处处判越界
    const fixed = r.slice(0, header.length);
    while (fixed.length < header.length) fixed.push("");
    return fixed;
  });
  const columns = header.map((h, i) => inferColumn(h, rows.map((r) => r[i])));
  return { name, source, header, rows, columns, raggedRows: ragged };
}

/** 一步到位：CSV 文本 → Dataset */
export function datasetFromText(name: string, source: string, text: string): Dataset {
  return buildDataset(name, source, parseCsv(text));
}

/** 把 schema 渲染成给模型看的文本。列出类型、缺失、取值范围与分类取值——
 *  模型据此决定「该筛哪一列、该按哪一列分组」，这是数据分析的第一步 */
export function formatSchema(ds: Dataset): string {
  if (ds.header.length === 0) return `数据集 ${ds.name} 是空文件，没有可用的表头。`;
  const lines: string[] = [
    `数据集 ${ds.name}（来源 ${ds.source}）：${ds.rows.length} 行 × ${ds.header.length} 列`,
    "",
    "| 列名 | 类型 | 缺失 | 去重值数 | 取值范围 / 分类取值 |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const c of ds.columns) {
    let detail = "";
    if (c.kind === "number" || c.kind === "date") detail = `${c.min} ~ ${c.max}`;
    else if (c.categories) detail = c.categories.join("、");
    else detail = "（自由文本）";
    lines.push(`| ${c.name} | ${c.kind} | ${c.missing} | ${c.distinct} | ${detail} |`);
  }
  if (ds.raggedRows > 0) {
    lines.push("", `注意：有 ${ds.raggedRows} 行的字段数与表头不一致，已按表头长度截断/补空处理。`);
  }
  return lines.join("\n");
}
