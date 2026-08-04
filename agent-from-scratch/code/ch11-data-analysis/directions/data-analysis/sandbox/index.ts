// directions/data-analysis/sandbox/index.ts —— run_analysis 工具（第 11 章 · 方向二新增）
//
// 把 runner.ts 的沙箱能力包装成一件模型能用的「手」。这里只做三件事：校验入参、
// 调 runSandboxed、把结果**结构化**回传——搜索/执行的实现细节全部收敛在 runner.ts 内部，
// 工具契约（input_schema + 返回文本格式）对模型保持稳定。这是 ch10 立下的「契约稳定、
// 引擎可换」原则（D22 ⑦）在本章的第二次实证：日后想把执行引擎从「Node 权限模型子进程」
// 换成「Docker 容器」或「WASM 运行时」，只需重写 runner.ts，工具契约、内核、其余扩展、
// system prompt 全部零改动。
//
// 【回传格式为什么要结构化】
// 退出码、stdout、stderr、产物文件四样分开写清楚，模型才能准确判断「是脚本逻辑错了、
// 还是被沙箱拦了、还是超时了」，并据此决定下一步。尤其是 ERR_ACCESS_DENIED：原样把它
// 交还给模型，它通常一眼就懂「我越界了」，改成读 DATA_DIR 下的路径再试一次。
// 这正是全课程反复出现的那条原则——**错误信息是写给模型看的操作指引**。

import type { Extension } from "../../../kernel/extensions.js";
import type { ToolDef } from "../../../kernel/llm.js";
import { dataRoot, runsRoot, toDisplayPath } from "../workspace.js";
import { looksDenied, MAX_TIMEOUT_MS, permissionModelSupported, runSandboxed, SCRIPT_NAME } from "./runner.js";

const runAnalysisDef: ToolDef = {
  name: "run_analysis",
  description:
    "在一个受限沙箱里执行你写的 JavaScript 分析脚本，返回退出码、stdout、stderr 与产物文件列表。" +
    "适合任何 query_data 做不了的计算：派生列（如 单价 × 数量）、多文件关联、分位数/相关性等统计量。" +
    "脚本用 CommonJS 写（用 require，不要用 import），把结论 console.log 出来。" +
    "环境变量 DATA_DIR 指向数据目录（**只读**），OUTPUT_DIR 指向本次运行的产物目录（**唯一可写**）。" +
    "沙箱限制：不能读写这两个目录以外的任何路径，不能启动子进程，有执行超时；" +
    "越界会抛 ERR_ACCESS_DENIED——看到它说明路径写错了，请改用 DATA_DIR / OUTPUT_DIR 拼路径。",
  input_schema: {
    type: "object",
    properties: {
      code: { type: "string", description: "要执行的 JavaScript 源码（CommonJS）" },
      timeout_ms: { type: "number", description: `执行超时（毫秒），默认 15000，上限 ${MAX_TIMEOUT_MS}` },
    },
    required: ["code"],
  },
};

/** Node 太老、不支持 --permission 时的中文引导。不硬跑、也不裸抛异常——
 *  与「未配置 API key 时给配置引导」是同一种对使用者的交代 */
const UNSUPPORTED_HINT = [
  "错误：当前 Node 运行时不支持 --permission 标志，无法启用沙箱，已拒绝执行分析脚本。",
  `当前版本：Node ${process.versions.node}。`,
  "请升级到 Node 22.13 或更高版本（--permission 自该版本起为稳定标志）后重试。",
  "本章的沙箱刻意不提供「关掉权限模型照跑」的降级开关：没有隔离就执行模型写的代码，风险不可控。",
].join("\n");

async function runRunAnalysis(input: Record<string, unknown>): Promise<string> {
  const code = input.code;
  if (typeof code !== "string" || code.trim() === "") return "错误：code 参数必须是非空字符串";

  if (!(await permissionModelSupported())) return UNSUPPORTED_HINT;

  const timeoutMs = typeof input.timeout_ms === "number" ? input.timeout_ms : undefined;
  const outcome = await runSandboxed({ code, dataDir: dataRoot(), runsDir: runsRoot(), timeoutMs });

  const runDisplay = toDisplayPath(outcome.runDir);
  const ok = outcome.exitCode === 0 && !outcome.timedOut;
  // 两个流都要看：脚本自己 try/catch 住越界错误时，拒绝信息会出现在 stdout 而不是 stderr。
  // 也正因如此，「退出码为 0」并不等于「没被拦」——终端提示要如实区分这三种状态
  const denied = looksDenied(outcome.stdout, outcome.stderr);
  console.log(
    `\x1b[90m  ⚗ 已在沙箱中执行分析脚本（${denied ? "有越界访问被拦截" : ok ? "成功" : "失败"}，产物目录 ${runDisplay}）\x1b[0m`,
  );

  // 结论放在**第一行**：模型（以及评测断言）不该为了弄清「到底成没成」去翻 stderr 尾部。
  // 尤其是越界被拒这一种——把 ERR_ACCESS_DENIED 提到最显眼处，模型一眼就知道该改路径重试
  const verdict = outcome.timedOut
    ? `执行超时，进程已被强制结束（信号 ${outcome.signal ?? "SIGKILL"}）。请缩小计算量或调大 timeout_ms。`
    : denied
      ? // 明确写出「Node 权限模型」：Node 抛出的原始报错里只提到 --allow-fs-read 这类标志名，
        // 模型看了容易误判成 Deno（真实采集中就出现过这个误判）。工具回传里点明运行时，
        // 是最省事的纠偏——与其指望模型猜对，不如把事实直接告诉它
        "脚本访问了沙箱允许范围之外的路径或能力，已被 Node 权限模型（--permission）拒绝（ERR_ACCESS_DENIED）。请只用 DATA_DIR（只读）与 OUTPUT_DIR（可写）拼路径。"
      : ok
        ? "执行成功。"
        : `执行失败（退出码 ${outcome.exitCode ?? "未知"}），详见下面的 stderr。`;

  const parts: string[] = [`结果：${verdict}`];
  if (!outcome.timedOut) parts.push(`退出码：${outcome.exitCode ?? "（无，进程被信号终止）"}`);
  parts.push(`运行目录：${runDisplay}（脚本已存为 ${SCRIPT_NAME}）`);

  parts.push("", "--- stdout ---", outcome.stdout.trim() === "" ? "（空）" : outcome.stdout.trimEnd());
  if (outcome.stderr.trim() !== "") parts.push("", "--- stderr ---", outcome.stderr.trimEnd());
  parts.push(
    "",
    outcome.produced.length > 0
      ? `产物文件（在 ${runDisplay} 下）：${outcome.produced.join("、")}`
      : "本次运行没有产生新文件。",
  );
  return parts.join("\n");
}

// ---------- 扩展入口 ----------

const sandbox: Extension = {
  name: "sandbox",
  register(api) {
    api.registerTool(runAnalysisDef, runRunAnalysis);
  },
};

export default sandbox;
