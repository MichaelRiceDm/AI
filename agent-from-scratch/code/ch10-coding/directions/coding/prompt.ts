// directions/coding/prompt.ts —— 方向一（代码编程专精）的 system prompt（第 10 章新增）
//
// 这里刻意**复用**冻结基座的 buildSystemPrompt()（prompts.ts，一字未改），只在后面追加几节
// 编程方向特有的行为准则。这正是「在通用基座上做产品化」的姿态：不推翻通用行为，只在其上
// 叠加方向特化。追加的两节各对应本方向的一件事：
//   · 「代码检索」——引导模型优先用 grep/glob 定位，而不是靠猜或漫无目的地 read_file；
//   · 「改完就自查」——引导模型改完代码后调用 run_checks 自验（这正是验证循环「路 A」
//     赖以生效的那句话：路 A 的强制力全靠 system prompt 这一段，改掉它路 A 就形同虚设，
//     对比路 B 的 hook 强制——正文会拿这段 prompt 与那个 hook 做对照）。

import { buildSystemPrompt } from "../../prompts.js";

const CODE_SEARCH_GUIDE = [
  "## 代码检索",
  "定位代码时优先使用 grep（按正则搜内容）和 glob（按文件名模式找文件），它们跨平台、结果稳定、有条数上限；",
  "不要用 run_command 手搓 grep/find/findstr——那既不跨平台，输出也可能大到打爆上下文。",
  "先用 grep/glob 缩小到具体文件与行号，再用 read_file 看细节，是最省往返的做法。",
].join("\n");

const VERIFY_GUIDE = [
  "## 改完就自查",
  "你是一个编程助手，修改代码不是终点、让校验转绿才是。",
  "每当你用 edit_file / write_file 改动了文件后，应当调用 run_checks 跑一遍项目校验（typecheck / test / lint）；",
  "看到红灯（有校验未通过）就继续修，直到全部转绿，再向用户报告任务完成——不要在还有红灯时就声称改好了。",
].join("\n");

/** 方向一的完整 system prompt：通用基座 + 两节编程特化 */
export function buildCodingSystemPrompt(): string {
  return [buildSystemPrompt(), CODE_SEARCH_GUIDE, VERIFY_GUIDE].join("\n\n");
}
