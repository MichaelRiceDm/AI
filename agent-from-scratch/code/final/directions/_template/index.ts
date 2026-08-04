// directions/_template/index.ts —— 毕业项目脚手架：一个空方向包（第 12 章新增）
//
// 这是一个**能真的被装载、但什么方向能力都没有**的方向包。现在就可以跑：
//
//     npm start -- --direction _template
//
// 你会看到它出现在「已加载方向」里、`/template` 命令可用，而工具表与基座裸跑时一模一样。
// 装载链路是通的，只是还没有任何东西挂上去——**接下来该你填空了**。
//
// 填空顺序见同目录 README.md。三个注册口（工具 / 钩子 / 命令）在下面 register 里各留了位置，
// 每一处都写清了「填什么、去哪抄」。

import type { Extension } from "../../kernel/extensions.js";
import type { DirectionPack } from "../types.js";
import { TEMPLATE_PROMPT_SECTIONS } from "./prompt.js";
import { templateTools } from "./tools/index.js";

const templateExtension: Extension = {
  // TODO：改成你自己的方向名，它会出现在启动横幅的「已加载扩展」里
  name: "_template",
  register(api) {
    // ---------- 注册口 1：工具（给模型新的「手」）----------
    // 工具定义与实现写在 tools/index.ts 的 templateTools 数组里，这里只负责逐个注册。
    // 抄哪里：directions/coding/code-search/index.ts（两个纯逻辑工具，最好抄）
    //         directions/data-analysis/charts/index.ts（产出文件的工具）
    for (const tool of templateTools) api.registerTool(tool.def, tool.run);

    // ---------- 注册口 2：钩子（在 agent loop 的五个切点观察或干预）----------
    // TODO：需要「会话开始注入背景知识」就打开下面这行，改成你自己的注入内容。
    // 抄哪里：directions/coding/project-context/index.ts（注入项目画像）
    //         directions/data-analysis/dataset-profile/index.ts（注入数据集画像）
    // 想在「模型改完东西后自动做点什么」，看 directions/coding/verify-loop/index.ts——
    // 它顺带讲清了一条硬约束：after_tool 是纯观测切点，注入内容只能走 before_request。
    // api.registerHook("session_start", () => "## 我的方向背景\n（这里的文本会追加进 system prompt）");

    // ---------- 注册口 3：命令（给用户新的 REPL 命令，不经过模型、不产生 API 费用）----------
    // 下面这条是脚手架自带的，用来证明「装载链路是通的」。填完空之后可以删掉它，
    // 换成你自己的命令（比如 coding 方向的 /init、data 方向的 /data）
    api.registerCommand(
      "template",
      () =>
        [
          "方向包脚手架已装载，但还没有实现任何能力。",
          "下一步：读 directions/_template/README.md，从 tools/index.ts 填第一个工具开始。",
        ].join("\n"),
      "毕业项目脚手架的状态说明（填完空后请删掉它）",
    );
  },
};

const templatePack: DirectionPack = {
  // TODO：改成你的方向名。它同时是 `--direction <name>` 用的名字，必须与目录名一致，
  // 并且要在 main.ts 的 DIRECTIONS 表里登记一行（那是唯一需要改动方向包之外代码的地方）
  name: "_template",
  description: "毕业项目脚手架：一个能装载、但还没有任何能力的空方向包",
  extensions: [templateExtension],
  promptSections: TEMPLATE_PROMPT_SECTIONS,
  // TODO：方向工具若是纯只读、或已有别的硬隔离兜底，可以在这里补放行规则，
  // 免得每次调用都打断用户确认。不填则一律走 defaultPolicy（未知工具默认转人工确认）。
  // 抄哪里：directions/coding/index.ts 与 directions/data-analysis/index.ts 的 policy 字段
  // policy: [{ verdict: "allow", tools: ["my_tool"], reason: "纯只读，直接放行" }],
  banner: () => ["方向包脚手架：尚未实现任何能力，/template 查看下一步"],
};

export default templatePack;
