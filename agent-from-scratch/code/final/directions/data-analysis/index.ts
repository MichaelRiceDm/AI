// directions/data-analysis/index.ts —— 方向二（数据分析）的方向包清单（第 12 章新增）
//
// 与 directions/coding/index.ts 完全对称：把 ch11 那个方向专用 main.ts 里属于「方向」的
// 部分（四个扩展、三节 prompt、四条权限规则、启动横幅要打印的沙箱边界）搬进一个
// DirectionPack，入口的部分留给唯一的 main.ts。
//
// 这里有一处**不能省**的东西：banner。ch11 的方向入口会在启动横幅里把沙箱的读写范围
// 原样打印出来，那不是装饰，是安全能力的一部分——「一个看不见边界的沙箱，使用者无从
// 判断自己交出去的是什么」。方向包契约里之所以有 banner 这一项，正是因为这条信息不能
// 在装配化的过程中丢掉。

import type { PolicyRule } from "../../extensions/permissions/index.js";
import type { DirectionPack } from "../types.js";
import charts from "./charts/index.js";
import dataTools from "./data-tools/index.js";
import datasetProfile from "./dataset-profile/index.js";
import sandbox from "./sandbox/index.js";
import { permissionModelSupported } from "./sandbox/runner.js";
import { DATA_PROMPT_SECTIONS } from "./prompt.js";
import { chartsRoot, dataRoot, runsRoot, toDisplayPath } from "./workspace.js";

/** 方向专用的权限规则（与 ch11 逐字一致），会前置到通用 defaultPolicy 之前。
 *
 *  这里有一条值得停下来想清楚的规则：**run_analysis 直接放行**。它执行的是模型现写的
 *  代码，听起来比 ch06 里要人工确认的 run_command 危险得多，为什么反而不用确认？
 *  因为两者的防护层次不同：run_command 是「裸执行 + 靠规则表事后拦」，而 run_analysis
 *  跑在 Node 权限模型的沙箱里——读只给数据目录、写只给本次运行目录、禁子进程、带超时，
 *  越界由**运行时**在 fs 调用入口直接拒绝，不依赖我们把规则写得多全。
 *  换句话说：**有了真隔离，才谈得上免确认**。
 *  仍需记住沙箱的边界：它不拦网络（见 sandbox/runner.ts 顶部说明）。 */
const dataPolicy: PolicyRule[] = [
  { verdict: "allow", tools: ["load_csv", "query_data"], reason: "只读数据工具，不改变任何状态，直接放行" },
  { verdict: "allow", tools: ["render_chart"], reason: "只向产物目录写 SVG 图表文件，直接放行" },
  {
    verdict: "allow",
    tools: ["run_analysis"],
    reason: "在 Node 权限模型沙箱内执行：只能读数据目录、只能写本次运行目录、禁止子进程、带超时，直接放行",
  },
];

/** 启动横幅：把沙箱实际生效的读写边界原样打印出来（与 ch11 方向入口逐字一致的四行） */
async function banner(): Promise<string[]> {
  const sandboxOk = await permissionModelSupported();
  return [
    `数据目录（沙箱只读）：${dataRoot()}`,
    `产物目录（沙箱可写）：${toDisplayPath(runsRoot())}/…，图表输出：${toDisplayPath(chartsRoot())}/`,
    sandboxOk
      ? `沙箱：已启用 Node 权限模型（node ${process.versions.node}）。`
      : `沙箱：\x1b[31m当前 Node ${process.versions.node} 不支持 --permission，run_analysis 将拒绝执行\x1b[0m（请升级到 22.13+）。`,
  ];
}

const dataAnalysisPack: DirectionPack = {
  name: "data-analysis",
  description: "数据分析：load_csv/query_data 数据工具、run_analysis 沙箱、render_chart 出图、数据集画像",
  extensions: [dataTools, sandbox, charts, datasetProfile],
  promptSections: DATA_PROMPT_SECTIONS,
  policy: dataPolicy,
  banner,
};

export default dataAnalysisPack;
