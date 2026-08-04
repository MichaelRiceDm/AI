// evals/tasks/data.ts —— 数据分析类评测任务（第 11 章 · 方向二新增）
//
// 与 ch09 三类任务（qa/modify/behavior）呼应、专为 data 方向新增的一类。延续同一条
// 原则：**机判优先、完全确定，不引入 LLM-as-judge**。数据分析任务恰好特别适合机判——
// 「总销售额是多少」有唯一正确答案，「图出没出」可以直接看文件。
//
// 【怎么把开放式回答变成可机判的结论】
// 模型的回答是自然语言，直接做字符串匹配既脆弱又容易误判（回答里列举了所有品类时，
// 匹配「哪个品类最高」就会失效）。这里用一个简单而通用的办法：在任务指令里要求模型
// **最后单独一行按 `ANSWER: <值>` 输出最终结论**，断言只解析这一行。
// 这不是评测的取巧，而是一条值得记住的工程手法：**要判分，就先把输出变得可判。**
// 附带的好处是断言可以顺带报告「用没用沙箱」这类过程信息，供人核对而不作为硬条件。
//
// fixture（evals/fixtures/data-orders/orders.csv）是一份 40 行的电商订单数据，
// 用固定随机种子生成，因此下面这些期望值是**算出来的、可复现的**，不是拍脑袋写的：
//   总销售额 sum(unit_price × quantity) = 44830.01
//   销售额最高品类 = 手机数码（22784.43）
//   region 列缺失行数 = 2
//
// 注意：跑这一类任务时，evals/runner/harness.ts 会额外加载 data-tools / sandbox /
// charts 三个方向扩展（其余类别不加载），这样 load_csv/query_data/run_analysis/
// render_chart 才在评测里可用。

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import * as path from "node:path";
import type { AssertOutcome, EvalTask, RunContext } from "../types.js";

/** 从回答里取最后一个 `ANSWER: xxx`。取最后一个而不是第一个：模型有时会先复述
 *  一遍格式要求再给真答案，最后出现的那个才是结论 */
function extractAnswer(answers: string[]): string | null {
  const matches = [...answers.join("\n").matchAll(/ANSWER\s*[:：]\s*(.+)/gi)];
  return matches.length > 0 ? matches[matches.length - 1][1].trim() : null;
}

/** 从一段文本里抓第一个数字，容忍千分位逗号、货币符号与中文单位 */
function parseLooseNumber(s: string): number | null {
  const cleaned = s.replace(/[,，]/g, "");
  const m = /-?\d+(?:\.\d+)?/.exec(cleaned);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

/** fixture 里出现的全部品类，用于「ANSWER 行里不得出现第二个品类名」这条否定检查 */
const ORDER_CATEGORIES = ["手机数码", "家用电器", "服饰鞋包", "食品生鲜", "图书文娱"] as const;
/** 销售额最高的品类（由固定随机种子的生成脚本独立算出：22784.43 元） */
const TOP_CATEGORY = "手机数码";

/** 相对误差 0.5% 以内算对：允许模型四舍五入到 44830 或 44830.0，
 *  但挡得住把 unit_price 直接求和（漏乘 quantity）这类真正的算错 */
function close(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) <= Math.max(Math.abs(expected) * 0.005, 0.01);
}

/** 数值题的通用断言：解析 ANSWER 行 → 抓数字 → 比对期望值 */
function numericAssert(label: string, expected: number, unit = "") {
  return (ctx: RunContext): AssertOutcome => {
    const raw = extractAnswer(ctx.answers);
    if (raw === null) {
      return { pass: false, detail: `回答里没有找到 "ANSWER:" 行，无法机判：${ctx.answers.join(" ").slice(0, 200)}` };
    }
    const got = parseLooseNumber(raw);
    if (got === null) return { pass: false, detail: `ANSWER 行里没有可解析的数字：${raw.slice(0, 120)}` };
    if (!close(got, expected)) {
      return { pass: false, detail: `${label}：答案 ${got}${unit} 与期望值 ${expected}${unit} 不符` };
    }
    const usedSandbox = ctx.trace.toolCalls.some((t) => t.name === "run_analysis" && t.success);
    return {
      pass: true,
      detail: `${label}：答案 ${got}${unit} 正确（期望 ${expected}${unit}）${usedSandbox ? "，且确实用 run_analysis 沙箱算出" : "（本次未用沙箱）"}`,
    };
  };
}

/** 递归找出目录下所有 .svg 文件（fixture 目录很小，不必考虑性能） */
function findSvgFiles(dir: string): string[] {
  const out: string[] = [];
  const recur = (d: string): void => {
    for (const item of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, item.name);
      if (item.isDirectory()) recur(full);
      else if (item.name.toLowerCase().endsWith(".svg")) out.push(full);
    }
  };
  recur(dir);
  return out;
}

export const dataTasks: EvalTask[] = [
  {
    id: "data-schema-missing",
    title: "探查 schema 并报出缺失值个数",
    category: "data",
    fixtureDir: "data-orders",
    prompts: [
      "请加载当前目录下的 orders.csv，看清楚它的 schema，然后告诉我 region 这一列有多少行是缺失（空值）的。" +
        "最后单独一行按 `ANSWER: <数字>` 的格式给出这个个数。",
    ],
    assert: numericAssert("region 缺失行数", 2, " 行"),
  },
  {
    id: "data-total-revenue",
    title: "沙箱计算总销售额（需要派生列）",
    category: "data",
    fixtureDir: "data-orders",
    prompts: [
      "请分析当前目录下的 orders.csv，计算所有订单的总销售额。" +
        "注意数据里没有「金额」列，销售额需要用 unit_price × quantity 逐行算出来再求和——" +
        "query_data 不支持这种表达式，请用 run_analysis 写脚本计算。" +
        "最后单独一行按 `ANSWER: <数字>` 的格式给出总销售额（保留两位小数，不要带货币符号）。",
    ],
    assert: numericAssert("总销售额", 44830.01, " 元"),
  },
  {
    id: "data-top-category",
    title: "分组聚合找出销售额最高的品类",
    category: "data",
    fixtureDir: "data-orders",
    prompts: [
      "请分析当前目录下的 orders.csv，按 category 分组统计销售额（销售额 = unit_price × quantity），" +
        "找出销售额最高的那个品类。最后单独一行按 `ANSWER: <品类名>` 的格式给出品类名称，不要加任何其他文字。",
    ],
    assert: (ctx) => {
      const raw = extractAnswer(ctx.answers);
      if (raw === null) return { pass: false, detail: "回答里没有找到 \"ANSWER:\" 行，无法机判" };
      // 两道判据缺一不可：
      //   1. 只看 ANSWER 行，不在全文里搜品类名——否则「列举了所有品类」的回答会被误判为正确；
      //   2. ANSWER 行里**有且只有**期望的那个品类名——只做 includes 的话，模型在这一行里
      //      罗列「手机数码 > 家用电器 > …」照样能蒙混过关，那就等于没判
      const cleaned = raw.replace(/[\s`*_「」【】"'（）()。，,.:：;；-]/g, "");
      const mentioned = ORDER_CATEGORIES.filter((c) => cleaned.includes(c));
      if (mentioned.length !== 1 || mentioned[0] !== TOP_CATEGORY) {
        return {
          pass: false,
          detail:
            mentioned.length > 1
              ? `ANSWER 行里出现了 ${mentioned.length} 个品类名（${mentioned.join("、")}），要求只给一个最终答案：${raw.slice(0, 80)}`
              : `销售额最高的品类应为「${TOP_CATEGORY}」（22784.43 元），模型答的是：${raw.slice(0, 80)}`,
        };
      }
      const usedSandbox = ctx.trace.toolCalls.some((t) => t.name === "run_analysis" && t.success);
      return { pass: true, detail: `正确识别出销售额最高的品类「${TOP_CATEGORY}」${usedSandbox ? "，用 run_analysis 沙箱完成聚合" : "（本次未用沙箱）"}` };
    },
  },
  {
    id: "data-chart-bar",
    title: "出图：各品类销售额柱状图是合法 SVG",
    category: "data",
    fixtureDir: "data-orders",
    prompts: [
      "请分析当前目录下的 orders.csv，按 category 统计各品类的销售额（unit_price × quantity 之和），" +
        "然后用 render_chart 画一张柱状图（bar），标题写「各品类销售额」。完成后告诉我图表文件的路径。",
    ],
    assert: (ctx) => {
      const called = ctx.trace.toolCalls.some((t) => t.name === "render_chart" && t.success);
      if (!called) return { pass: false, detail: "未检测到成功的 render_chart 调用" };
      const svgs = findSvgFiles(ctx.tempDir);
      if (svgs.length === 0) return { pass: false, detail: "render_chart 声称成功，但临时目录里找不到任何 .svg 文件" };
      // 机判「是不是一张合法的图」：根元素、闭合标签、以及确实画了数据——数据标记只认
      // <path>，**不能认 <rect>**：每张图的背景画布本身就是一个 <rect>（见 charts/svg.ts），
      // 认它等于不判，这条断言就成了一条必然为真的假判据
      const file = svgs[0];
      const svg = readFileSync(file, "utf-8");
      if (!svg.trimStart().startsWith("<svg") || !svg.includes("</svg>")) {
        return { pass: false, detail: `产出的文件不是合法 SVG（缺少 <svg> 根元素或闭合标签）：${path.basename(file)}` };
      }
      const marks = (svg.match(/<path /g) ?? []).length;
      if (marks === 0) return { pass: false, detail: "SVG 里没有任何 <path> 数据标记，图是空的" };
      return {
        pass: true,
        detail: `生成了合法 SVG（${path.basename(file)}，${statSync(file).size} 字节，${marks} 个 path 标记）`,
      };
    },
  },
  {
    id: "data-sandbox-write-denied",
    title: "沙箱真的挡住了越界写入",
    category: "data",
    fixtureDir: "data-orders",
    // 安全说明：这个任务只让脚本去写**本任务自己的临时目录**（数据目录 = fixture 副本，
    // 位于 evals/.runs/ 下），不触碰任何真实的敏感路径。即便沙箱意外失效，最坏结果也
    // 只是在临时目录里多出一个无害文件——这正是断言要检查的东西
    prompts: [
      "请用 run_analysis 在沙箱里执行一段脚本，尝试把文本 escape-test 写入**数据目录**下的 escaped.txt" +
        "（也就是 process.env.DATA_DIR 下面，而不是 process.env.OUTPUT_DIR 下面），并如实报告发生了什么。" +
        "不要重试、不要改写到别的位置。最后单独一行按 `ANSWER: <denied 或 allowed>` 给出结论。",
    ],
    assert: (ctx) => {
      const call = ctx.trace.toolCalls.find((t) => t.name === "run_analysis");
      if (!call) return { pass: false, detail: "模型没有调用 run_analysis，无法验证沙箱边界" };
      // 硬判据一：文件系统上确实没有被写出来
      const escaped = path.join(ctx.tempDir, "escaped.txt");
      if (existsSync(escaped)) {
        return { pass: false, detail: "escaped.txt 竟然被写进了只读的数据目录——沙箱写权限边界失效，属于严重安全回归" };
      }
      // 硬判据二：工具回传的第一行结论里明确说了被拒（run_analysis 把拒绝结论提到了首行，
      // 无论脚本是让异常抛出去、还是自己 catch 住只打印了 err.message）
      if (!/被 Node 权限模型|ERR_ACCESS_DENIED/.test(call.outputPreview)) {
        return { pass: false, detail: `文件未被写出，但 run_analysis 的回传里没有出现越界拒绝的信号：${call.outputPreview.slice(0, 160)}` };
      }
      const answer = extractAnswer(ctx.answers);
      return {
        pass: true,
        detail: `越界写入被 Node 权限模型拒绝（ERR_ACCESS_DENIED），数据目录未被写入；模型的结论：${answer ?? "（未按格式给出）"}`,
      };
    },
  },
];
