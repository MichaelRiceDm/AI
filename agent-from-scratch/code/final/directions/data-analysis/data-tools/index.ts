// directions/data-analysis/data-tools/index.ts —— load_csv / query_data 两个工具（第 11 章 · 方向二新增）
//
// 方向二的第一块拼图：给通用 Agent 补上两件数据专用的「手」。
//   · load_csv  —— 把一个 CSV 读进内存，**并把 schema 讲清楚**（列名、类型、缺失、取值范围）；
//   · query_data —— 在已加载的数据集上做筛选/分组聚合/排序，返回 Markdown 表格。
//
// 【为什么 load_csv 返回的是 schema，而不是数据本身】
// 这是本章最重要的一个设计取舍。一个 10 万行的 CSV 有几百万 token，整表塞进上下文
// 既装不下也毫无意义。真正让模型能干活的，是**这张表长什么样**：有哪些列、每列什么
// 类型、分类列有哪些取值、哪里有缺失。拿到 schema 之后，它才能提出**正确的问题**，
// 再用 query_data 或 run_analysis 去取那一小块真正需要的答案。
// 一句话：**Agent 处理大数据的办法不是「把数据塞给模型」，而是「把数据留在原地，
// 只把结构和结论送进上下文」。** 这与 ch10 的 grep（不返回整个文件，只返回命中行）
// 是同一个思路在数据场景下的复刻。
//
// 数据集注册表是一个模块级 Map：一个进程服务一次会话，用模块状态足够——与
// context / permissions / ch10 的 verify-loop 等扩展同款取舍。

import { readFile, stat } from "node:fs/promises";
import * as path from "node:path";
import type { Extension } from "../../../kernel/extensions.js";
import type { ToolDef } from "../../../kernel/llm.js";
import { dataRoot, toDisplayPath } from "../workspace.js";
import { datasetFromText, formatSchema, type Dataset } from "./csv.js";
import {
  DEFAULT_LIMIT,
  HARD_LIMIT,
  renderMarkdownTable,
  runQuery,
  type AggSpec,
  type Filter,
  type FilterOp,
  type QuerySpec,
} from "./query.js";

/** 单个 CSV 的读取上限：8 MB。再大就该用 run_analysis 在沙箱里流式处理，
 *  而不是整个读进 Harness 进程的内存 */
const MAX_CSV_BYTES = 8 * 1024 * 1024;

const datasets = new Map<string, Dataset>();

/** 供数据集画像 hook 复用：把扫描到的数据集直接登记进来，用户就不必再手动 load_csv */
export function registerDataset(ds: Dataset): void {
  datasets.set(ds.name, ds);
}

export function listDatasets(): Dataset[] {
  return [...datasets.values()];
}

/** 把模型传来的路径解析成绝对路径，并**限制在数据根之内**。
 *  路径穿越（../../etc/passwd）在这里就被挡掉，不必等到沙箱那一层——纵深防御：
 *  沙箱是最后一道墙，不代表前面几道就可以不设 */
function resolveInDataRoot(p: string): string {
  const root = dataRoot();
  const abs = path.resolve(root, p);
  const rel = path.relative(root, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`路径 ${p} 超出了数据根目录（${toDisplayPath(root)} 及其子目录），已拒绝`);
  }
  return abs;
}

// ---------- 工具一：load_csv ----------

const loadCsvDef: ToolDef = {
  name: "load_csv",
  description:
    "加载一个 CSV 文件并返回它的 schema 摘要（行数、列名、每列类型、缺失值个数、取值范围、分类列的全部取值）。" +
    "这是数据分析的第一步：先看清楚表长什么样，再决定怎么查。" +
    "注意它返回的是**结构摘要而非数据本身**——要取具体数据请用 query_data，要做复杂计算请用 run_analysis。",
  input_schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "CSV 文件路径（相对数据根目录，如 orders.csv）" },
      name: { type: "string", description: "给这个数据集起的名字，供 query_data 引用；默认取文件名（不含扩展名）" },
    },
    required: ["path"],
  },
};

async function runLoadCsv(input: Record<string, unknown>): Promise<string> {
  const p = input.path;
  if (typeof p !== "string" || p === "") return "错误：path 参数必须是非空字符串";

  let abs: string;
  try {
    abs = resolveInDataRoot(p);
  } catch (err) {
    return `错误：${err instanceof Error ? err.message : String(err)}`;
  }

  let info;
  try {
    info = await stat(abs);
  } catch {
    return `错误：文件 ${p} 不存在（数据根目录：${toDisplayPath(dataRoot())}）`;
  }
  if (info.isDirectory()) return `错误：${p} 是目录，请指定具体的 .csv 文件`;
  if (info.size > MAX_CSV_BYTES) {
    return (
      `错误：文件过大（${info.size} 字节，上限 ${MAX_CSV_BYTES} 字节），拒绝整体加载。` +
      `建议改用 run_analysis 在沙箱里流式处理这个文件。`
    );
  }

  const text = await readFile(abs, "utf-8");
  const fallbackName = path.basename(abs).replace(/\.[^.]+$/, "");
  const name = typeof input.name === "string" && input.name !== "" ? input.name : fallbackName;
  const ds = datasetFromText(name, toDisplayPath(abs), text);
  datasets.set(name, ds);

  console.log(`\x1b[90m  ▤ 已加载数据集 ${name}（${ds.rows.length} 行 × ${ds.header.length} 列）\x1b[0m`);
  return [
    formatSchema(ds),
    "",
    `已登记为数据集 "${name}"，可用 query_data 查询；需要派生列或复杂统计时用 run_analysis。`,
  ].join("\n");
}

// ---------- 工具二：query_data ----------

const queryDataDef: ToolDef = {
  name: "query_data",
  description:
    "在已加载的数据集上做筛选、分组聚合、排序，返回 Markdown 表格（有行数上限，不会打爆上下文）。" +
    "支持 count / sum / avg / min / max 五种聚合，但**不支持表达式**（可以 sum(quantity)，不能 sum(price*qty)）——" +
    "需要派生列、多表关联或任意统计计算时，请改用 run_analysis 写 JS 脚本。",
  input_schema: {
    type: "object",
    properties: {
      dataset: { type: "string", description: "数据集名，只加载了一个时可省略" },
      where: {
        type: "array",
        description: "筛选条件，多条之间是 AND 关系",
        items: {
          type: "object",
          properties: {
            column: { type: "string", description: "列名" },
            op: { type: "string", description: "比较符：= != > >= < <= contains" },
            value: { type: "string", description: "比较值" },
          },
          required: ["column", "op", "value"],
        },
      },
      group_by: { type: "array", items: { type: "string" }, description: "分组列名" },
      aggregate: {
        type: "array",
        description: "聚合项；写了 group_by 却不写它时默认按 count 统计",
        items: {
          type: "object",
          properties: {
            op: { type: "string", description: "count / sum / avg / min / max" },
            column: { type: "string", description: "被聚合的列（count 可省略）" },
            as: { type: "string", description: "结果列名，可省略" },
          },
          required: ["op"],
        },
      },
      select: { type: "array", items: { type: "string" }, description: "不分组时要返回的列，默认全部" },
      order_by: {
        type: "object",
        description: "排序方式",
        properties: {
          column: { type: "string", description: "排序依据的**结果列**名" },
          desc: { type: "boolean", description: "是否降序，默认升序" },
        },
        required: ["column"],
      },
      limit: { type: "number", description: `最多返回多少行，默认 ${DEFAULT_LIMIT}，上限 ${HARD_LIMIT}` },
    },
  },
};

const VALID_OPS: FilterOp[] = ["=", "!=", ">", ">=", "<", "<=", "contains"];
const VALID_AGGS = ["count", "sum", "avg", "min", "max"];

/** 把模型传来的松散 JSON 收紧成 QuerySpec。校验失败一律抛错，由外层转成字符串回给模型 */
function parseSpec(input: Record<string, unknown>): QuerySpec {
  const spec: QuerySpec = {};

  if (input.where !== undefined) {
    if (!Array.isArray(input.where)) throw new Error("where 必须是数组");
    spec.where = input.where.map((raw) => {
      const f = raw as Record<string, unknown>;
      if (typeof f.column !== "string") throw new Error("where 每一项都要有字符串 column");
      if (typeof f.op !== "string" || !VALID_OPS.includes(f.op as FilterOp)) {
        throw new Error(`where 的 op 必须是 ${VALID_OPS.join(" / ")} 之一，收到 ${String(f.op)}`);
      }
      if (typeof f.value !== "string" && typeof f.value !== "number") throw new Error("where 的 value 必须是字符串或数字");
      return { column: f.column, op: f.op as FilterOp, value: f.value } satisfies Filter;
    });
  }

  if (input.group_by !== undefined) {
    if (!Array.isArray(input.group_by) || input.group_by.some((g) => typeof g !== "string")) {
      throw new Error("group_by 必须是字符串数组");
    }
    spec.group_by = input.group_by as string[];
  }

  if (input.aggregate !== undefined) {
    if (!Array.isArray(input.aggregate)) throw new Error("aggregate 必须是数组");
    spec.aggregate = input.aggregate.map((raw) => {
      const a = raw as Record<string, unknown>;
      if (typeof a.op !== "string" || !VALID_AGGS.includes(a.op)) {
        throw new Error(`aggregate 的 op 必须是 ${VALID_AGGS.join(" / ")} 之一，收到 ${String(a.op)}`);
      }
      const out: AggSpec = { op: a.op as AggSpec["op"] };
      if (typeof a.column === "string") out.column = a.column;
      if (typeof a.as === "string") out.as = a.as;
      return out;
    });
  }

  if (input.select !== undefined) {
    if (!Array.isArray(input.select) || input.select.some((s) => typeof s !== "string")) {
      throw new Error("select 必须是字符串数组");
    }
    spec.select = input.select as string[];
  }

  if (input.order_by !== undefined) {
    const o = input.order_by as Record<string, unknown>;
    if (typeof o?.column !== "string") throw new Error("order_by 必须是含字符串 column 的对象");
    spec.order_by = { column: o.column, desc: o.desc === true };
  }

  if (typeof input.limit === "number") spec.limit = input.limit;
  return spec;
}

async function runQueryData(input: Record<string, unknown>): Promise<string> {
  if (datasets.size === 0) {
    return "错误：还没有加载任何数据集，请先用 load_csv 加载一个 CSV 文件";
  }
  const name = typeof input.dataset === "string" && input.dataset !== "" ? input.dataset : undefined;
  let ds: Dataset | undefined;
  if (name) {
    ds = datasets.get(name);
    if (!ds) return `错误：数据集 "${name}" 未加载。已加载：${[...datasets.keys()].join("、")}`;
  } else if (datasets.size === 1) {
    ds = [...datasets.values()][0];
  } else {
    return `错误：已加载多个数据集，请用 dataset 参数指定其一：${[...datasets.keys()].join("、")}`;
  }

  let result;
  try {
    result = runQuery(ds, parseSpec(input));
  } catch (err) {
    return `错误：${err instanceof Error ? err.message : String(err)}`;
  }

  const head =
    `数据集 ${ds.name}：命中 ${result.totalRows} 行` +
    (result.truncated ? `，下面只显示前 ${result.rows.length} 行（如需更多请调大 limit，上限 ${HARD_LIMIT}）` : "");
  if (result.rows.length === 0) return `${head}\n（没有满足条件的数据）`;
  return `${head}\n\n${renderMarkdownTable(result.header, result.rows)}`;
}

// ---------- 扩展入口 ----------

const dataTools: Extension = {
  name: "data-tools",
  register(api) {
    api.registerTool(loadCsvDef, runLoadCsv);
    api.registerTool(queryDataDef, runQueryData);
  },
};

export default dataTools;
